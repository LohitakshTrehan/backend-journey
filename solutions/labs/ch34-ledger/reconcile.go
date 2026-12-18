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
	Mismatched []string // charge ids whose line disagrees with the payment: amount or state
	Unknown    []string // charge ids with no payment at all
	Unsettled  []string // our succeeded charges that no settlement has paid yet, in id order
}

// Reconcile checks a settlement against the ledger, in one transaction. A line that agrees with
// its payment is matched; a line for a charge whose webhook never came first applies it. Then it
// posts the payout under the key "settlement:" and the batch: the bank gets every line's net, the
// fees account every fee, the provider account is cleared of the matched lines' gross, and the
// gross of every line that didn't match goes to the suspense account to be looked into. Running
// it again for the same batch changes nothing.
func Reconcile(ctx context.Context, db *pgxpool.Pool, s Settlement) (Report, error) {
	r := Report{Batch: s.Batch}
	if s.Batch == "" {
		return r, errors.New("settlement has no batch")
	}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var net, fees, cleared, suspense int64
		for _, l := range s.Lines {
			net += l.Net
			fees += l.Fee
			ok, err := reconcileLine(ctx, tx, s.Batch, l, &r)
			if err != nil {
				return err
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
			ORDER BY charge_id`)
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
	var seenIn string
	err = tx.QueryRow(ctx, `
		INSERT INTO settlement_lines (batch, charge_id, type, gross, fee, net) VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (charge_id, type) DO UPDATE SET batch = settlement_lines.batch
		RETURNING batch`, batch, l.ChargeID, l.Type, l.Gross, l.Fee, l.Net).Scan(&seenIn)
	if err != nil {
		return false, err
	}
	if seenIn != batch {
		// Settled already, in another batch: paying it again is the provider's mistake.
		r.Mismatched = append(r.Mismatched, l.ChargeID)
		return false, nil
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
