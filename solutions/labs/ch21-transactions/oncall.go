package transactions

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// GoOffCallSerializable takes an engineer off call for a shift, unless fewer than two engineers are on
// call for it, when it returns ErrLastOnCall. It runs at SERIALIZABLE, through InTx: if two engineers
// go off call at once, Postgres aborts one of them, and InTx runs it again, when it sees one on call.
// Postgres tracks only SERIALIZABLE transactions against each other, so beside GoOffCallLocked, both
// engineers could still go.
func GoOffCallSerializable(ctx context.Context, db *pgxpool.Pool, shift, engineer string) error {
	return InTx(ctx, db, pgx.Serializable, func(tx pgx.Tx) error {
		var onCall int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM on_call WHERE shift = $1 AND on_call`, shift).Scan(&onCall); err != nil {
			return err
		}
		testHook("read")
		if onCall < 2 {
			return ErrLastOnCall
		}
		_, err := tx.Exec(ctx, `UPDATE on_call SET on_call = false WHERE shift = $1 AND engineer = $2`, shift, engineer)
		return err
	})
}

// GoOffCallLocked does the same at READ COMMITTED, by locking every on-call row of the shift, in a
// fixed order, before counting them. A second engineer's transaction waits on those locks; then
// Postgres checks the locked rows again, so it no longer counts the engineer who went off call.
func GoOffCallLocked(ctx context.Context, db *pgxpool.Pool, shift, engineer string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		rows, _ := tx.Query(ctx, `SELECT engineer FROM on_call WHERE shift = $1 AND on_call ORDER BY engineer FOR UPDATE`, shift)
		onCall, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		testHook("read")
		if len(onCall) < 2 {
			return ErrLastOnCall
		}
		_, err = tx.Exec(ctx, `UPDATE on_call SET on_call = false WHERE shift = $1 AND engineer = $2`, shift, engineer)
		return err
	})
}
