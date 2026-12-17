package transactions

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Report says who is on call for a shift.
type Report struct {
	Count int      // how many engineers are on call
	Names []string // their names, sorted
}

// ShiftReport reads how many engineers are on call for a shift, then their names. Both queries run in
// one REPEATABLE READ transaction, so both see the same snapshot and Count always equals len(Names).
func ShiftReport(ctx context.Context, db *pgxpool.Pool, shift string) (Report, error) {
	var r Report
	opts := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	err := pgx.BeginTxFunc(ctx, db, opts, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM on_call WHERE shift = $1 AND on_call`, shift).Scan(&r.Count); err != nil {
			return err
		}
		testHook("counted")
		rows, _ := tx.Query(ctx, `SELECT engineer FROM on_call WHERE shift = $1 AND on_call ORDER BY engineer`, shift)
		var err error
		r.Names, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err
	})
	return r, err
}
