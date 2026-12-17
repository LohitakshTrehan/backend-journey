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

// ShiftReport reads how many engineers are on call for a shift, then their names.
//
// TODO: the two queries run outside a transaction, so a change committed between them makes Count
// and Names disagree: read skew. Run both in one transaction that reads one snapshot: REPEATABLE READ
// (pgx.TxOptions, with AccessMode pgx.ReadOnly, since it only reads). Keep testHook("counted") between them.
func ShiftReport(ctx context.Context, db *pgxpool.Pool, shift string) (Report, error) {
	var r Report
	if err := db.QueryRow(ctx, `SELECT count(*) FROM on_call WHERE shift = $1 AND on_call`, shift).Scan(&r.Count); err != nil {
		return r, err
	}
	testHook("counted")
	rows, _ := db.Query(ctx, `SELECT engineer FROM on_call WHERE shift = $1 AND on_call ORDER BY engineer`, shift)
	var err error
	r.Names, err = pgx.CollectRows(rows, pgx.RowTo[string])
	return r, err
}
