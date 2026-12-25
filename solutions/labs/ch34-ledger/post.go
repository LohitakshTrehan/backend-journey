package ledger

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Post writes a transfer: its postings, and each account's new balance, in one transaction. The
// postings must sum to zero, and no account may end up overdrawn if it can't be. Posting a key
// again with the same postings, in any order, returns the first transfer with Replayed set and
// writes nothing; with different postings, it returns ErrKeyReused. A transfer that fails leaves
// no trace, so its key can be used again.
func Post(ctx context.Context, db Beginner, key string, postings []Posting) (Transfer, error) {
	if key == "" || len(postings) < 2 {
		return Transfer{}, ErrInvalidPosting
	}
	var debits, credits int64
	for _, p := range postings {
		if p.Amount > 0 {
			debits += p.Amount
		} else {
			credits -= p.Amount
		}
		// Go's integers wrap around: a sum too big for an int64 comes out negative.
		if p.Amount == 0 || debits < 0 || credits < 0 {
			return Transfer{}, ErrInvalidPosting
		}
	}
	if debits != credits {
		return Transfer{}, ErrUnbalanced
	}
	hash := requestHash(postings)
	t := Transfer{Key: key}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		// Claim the key. A second Post with this key waits here until the first commits or
		// rolls back.
		err := tx.QueryRow(ctx, `
			INSERT INTO transfers (key, request_hash) VALUES ($1, $2)
			ON CONFLICT (key) DO NOTHING RETURNING id`, key, hash).Scan(&t.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			var stored string
			if err := tx.QueryRow(ctx, `SELECT id, request_hash FROM transfers WHERE key = $1`, key).Scan(&t.ID, &stored); err != nil {
				return err
			}
			if stored != hash {
				return ErrKeyReused
			}
			t.Replayed = true
			t.Postings, err = postingsOf(ctx, tx, t.ID)
			return err
		}
		if err != nil {
			return err
		}

		// Net each account's change, and check the accounts exist and share a currency.
		totals := map[string]int64{}
		for _, p := range postings {
			totals[p.Account] += p.Amount
		}
		ids := make([]string, 0, len(totals))
		for id := range totals {
			ids = append(ids, id)
		}
		slices.Sort(ids)
		rows, err := tx.Query(ctx, `SELECT DISTINCT currency FROM accounts WHERE id = ANY($1)`, ids)
		if err != nil {
			return err
		}
		currencies, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		var found int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM accounts WHERE id = ANY($1)`, ids).Scan(&found); err != nil {
			return err
		}
		if found != len(ids) {
			return ErrUnknownAccount
		}
		if len(currencies) > 1 {
			return ErrCurrencyMismatch
		}

		// Change the balances in one order, by account id, so two transfers that touch the same
		// accounts can't each hold one lock and wait for the other's.
		for _, id := range ids {
			if totals[id] == 0 {
				continue
			}
			_, err := tx.Exec(ctx, `UPDATE accounts SET balance = balance + $2 WHERE id = $1`, id, totals[id])
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.ConstraintName == "no_overdraft" {
				return fmt.Errorf("%w: %s", ErrInsufficientFunds, id)
			}
			if err != nil {
				return err
			}
			testHook("updated")
		}
		for _, p := range postings {
			if _, err := tx.Exec(ctx, `INSERT INTO postings (transfer_id, account_id, amount) VALUES ($1, $2, $3)`,
				t.ID, p.Account, p.Amount); err != nil {
				return err
			}
		}
		t.Postings = slices.Clone(postings)
		return nil
	})
	if err != nil {
		return Transfer{}, err
	}
	return t, nil
}
