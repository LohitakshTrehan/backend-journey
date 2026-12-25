package ledger

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Report says what reconciling one settlement found.
type Report struct {
	Batch      string
	Matched    int      // lines that agreed with the ledger
	Recovered  []string // charge ids whose webhook we'd missed: the line proved what happened
	Mismatched []string // charge ids whose line disagrees with the payment: amount, state, or a repeat
	Unknown    []string // charge ids with no payment at all
	Blocked    []string // charge ids whose missed refund the wallet can't cover: for a person to settle
	Unsettled  []string // our succeeded or refunded charges that no settlement has paid yet, in payment id order
}

// Reconcile checks a settlement against the ledger, in one transaction. It locks the payments the
// file names first, in id order, as HandleWebhook locks a payment before any account, so the two
// can't deadlock. Then it locks every account the file may change, in id order, as Post does, so a
// transfer, or a webhook for another payment, can't deadlock with it either. A line that agrees
// with its payment is matched; a line for a charge whose webhook never came first applies it,
// finding the payment by our key (the line's reference) if we never learned its charge id. A line
// repeated in the file, or settled in an earlier batch, is mismatched. A missed refund the wallet
// can no longer cover is blocked: its line is recorded as settled, as the provider settled it, and
// as blocked, and the rest of the file still posts. Then it posts the payout under the key "settlement:" and the
// batch: the bank gets every line's net, the fees account every fee, the provider account is
// cleared of the matched and recovered lines' gross, and the gross of every other line goes to the
// suspense account to be looked into. Running it again for the same batch changes nothing: a line
// that was blocked stays blocked, even if the wallet could cover it now.
func Reconcile(ctx context.Context, db *pgxpool.Pool, s Settlement) (Report, error) {
	r := Report{Batch: s.Batch}
	if s.Batch == "" {
		return r, errors.New("settlement has no batch")
	}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		charges := make([]string, len(s.Lines))
		refs := make([]string, len(s.Lines))
		for i, l := range s.Lines {
			charges[i], refs[i] = l.ChargeID, l.Reference
		}
		if _, err := tx.Exec(ctx, `
			SELECT id FROM payments
			WHERE charge_id = ANY($1) OR (charge_id IS NULL AND key = ANY($2))
			ORDER BY id FOR UPDATE`, charges, refs); err != nil {
			return err
		}
		// Then every account the file may change: the house accounts, and the wallets of the
		// payments just locked. Each Post below then asks only for locks this transaction holds.
		// COLLATE "C" sorts by bytes, as Post's slices.Sort does, whatever the database's locale. FOR
		// NO KEY UPDATE is the lock an UPDATE of a balance takes. FOR UPDATE would also stop every new
		// payment of these wallets, because the foreign key check of its INSERT locks the wallet's row.
		if _, err := tx.Exec(ctx, `
			SELECT id FROM accounts
			WHERE id = ANY($3) OR id IN (SELECT wallet FROM payments
			  WHERE charge_id = ANY($1) OR (charge_id IS NULL AND key = ANY($2)))
			ORDER BY id COLLATE "C" FOR NO KEY UPDATE`, charges, refs,
			[]string{BankAccount, FeesAccount, ProviderAccount, SuspenseAccount}); err != nil {
			return err
		}
		var net, fees, cleared, suspense int64
		seen := map[[2]string]bool{}
		for _, l := range s.Lines {
			net += l.Net
			fees += l.Fee
			ok := false
			if k := [2]string{l.ChargeID, l.Type}; seen[k] {
				r.Mismatched = append(r.Mismatched, l.ChargeID) // the same line twice in one file
			} else {
				seen[k] = true
				var err error
				ok, err = reconcileLine(ctx, tx, s.Batch, l, &r)
				if errors.Is(err, ErrInsufficientFunds) {
					// Post ran in a savepoint of tx and undid only its own transfer. The line stays
					// recorded: the provider did settle it in this batch.
					if _, err := tx.Exec(ctx, `UPDATE settlement_lines SET blocked = true WHERE charge_id = $1 AND type = $2`,
						l.ChargeID, l.Type); err != nil {
						return err
					}
					r.Blocked = append(r.Blocked, l.ChargeID)
					ok = false
				} else if err != nil {
					return err
				}
			}
			if ok {
				cleared += l.Gross
			} else {
				suspense += l.Gross
			}
		}
		var postings []Posting
		for _, p := range []Posting{
			{BankAccount, net}, {FeesAccount, fees}, {ProviderAccount, -cleared}, {SuspenseAccount, -suspense},
		} {
			if p.Amount != 0 {
				postings = append(postings, p)
			}
		}
		if len(postings) > 0 {
			if _, err := Post(ctx, tx, "settlement:"+s.Batch, postings); err != nil {
				return err
			}
		}
		rows, err := tx.Query(ctx, `
			SELECT charge_id FROM payments p
			WHERE status IN ('succeeded', 'refunded') AND charge_id IS NOT NULL
			  AND NOT EXISTS (SELECT 1 FROM settlement_lines l WHERE l.charge_id = p.charge_id AND l.type = 'charge')
			ORDER BY id`)
		if err != nil {
			return err
		}
		r.Unsettled, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err
	})
	return r, err
}

// reconcileLine checks one line against its payment, applies a missed webhook, records the line,
// and reports whether the line matched.
func reconcileLine(ctx context.Context, tx pgx.Tx, batch string, l Line, r *Report) (bool, error) {
	var p Payment
	err := tx.QueryRow(ctx, `SELECT id, key, wallet, amount, status FROM payments WHERE charge_id = $1 FOR UPDATE`, l.ChargeID).
		Scan(&p.ID, &p.Key, &p.Wallet, &p.Amount, &p.Status)
	byKey := errors.Is(err, pgx.ErrNoRows)
	if byKey {
		// We may never have learned the charge id: find the payment by our key.
		err = tx.QueryRow(ctx, `
			SELECT id, key, wallet, amount, status FROM payments WHERE key = $1 AND charge_id IS NULL FOR UPDATE`, l.Reference).
			Scan(&p.ID, &p.Key, &p.Wallet, &p.Amount, &p.Status)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		r.Unknown = append(r.Unknown, l.ChargeID)
		return false, nil
	}
	if err != nil {
		return false, err
	}
	wantGross := p.Amount
	if l.Type == "refund" {
		wantGross = -p.Amount
	}
	if l.Gross != wantGross || p.Status == "failed" {
		r.Mismatched = append(r.Mismatched, l.ChargeID)
		return false, nil
	}
	if byKey {
		// The amount agrees too, so the line's charge is this payment's: now we know its id.
		if _, err := tx.Exec(ctx, `UPDATE payments SET charge_id = $2 WHERE id = $1`, p.ID, l.ChargeID); err != nil {
			return false, err
		}
	}
	var seenIn string
	var blocked bool
	err = tx.QueryRow(ctx, `
		INSERT INTO settlement_lines (batch, charge_id, type, gross, fee, net) VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (charge_id, type) DO UPDATE SET batch = settlement_lines.batch
		RETURNING batch, blocked`, batch, l.ChargeID, l.Type, l.Gross, l.Fee, l.Net).Scan(&seenIn, &blocked)
	if err != nil {
		return false, err
	}
	if seenIn != batch {
		// Settled already, in another batch: paying it again is the provider's mistake.
		r.Mismatched = append(r.Mismatched, l.ChargeID)
		return false, nil
	}
	if blocked {
		// This file ran before, and this line's money is in suspense. Taking it from the wallet now
		// would change the payout already posted.
		return false, ErrInsufficientFunds
	}
	open := p.Status == "created" || p.Status == "pending"
	status := p.Status
	recovered := false
	if open {
		if err := creditTopUp(ctx, tx, p); err != nil {
			return false, err
		}
		status, recovered = "succeeded", true
	}
	if l.Type == "refund" && status == "succeeded" {
		if err := debitRefund(ctx, tx, p); err != nil {
			return false, err
		}
		status, recovered = "refunded", true
	}
	if recovered {
		if _, err := tx.Exec(ctx, `UPDATE payments SET status = $2 WHERE id = $1`, p.ID, status); err != nil {
			return false, err
		}
		r.Recovered = append(r.Recovered, l.ChargeID)
	} else {
		r.Matched++
	}
	return true, nil
}
