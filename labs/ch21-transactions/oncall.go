package transactions

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// goOffCall is the starter for both functions below. It takes an engineer off call for a shift,
// unless fewer than two engineers are on call for it, when it returns ErrLastOnCall. If two engineers
// run it at once, both count two, and both go off call: write skew.
func goOffCall(ctx context.Context, db *pgxpool.Pool, shift, engineer string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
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

// GoOffCallSerializable takes an engineer off call, keeping at least one on call.
//
// TODO: run goOffCall's queries at SERIALIZABLE, through InTx, so Postgres aborts one of two engineers
// who go off call at once, and InTx runs it again. Postgres tracks only SERIALIZABLE transactions
// against each other, so beside GoOffCallLocked, both engineers could still go.
func GoOffCallSerializable(ctx context.Context, db *pgxpool.Pool, shift, engineer string) error {
	return goOffCall(ctx, db, shift, engineer)
}

// GoOffCallLocked takes an engineer off call, keeping at least one on call.
//
// TODO: stay at READ COMMITTED, and lock the rows the decision depends on: every on-call row of the
// shift, in a fixed order (ORDER BY engineer), before counting them. Hint 2.
func GoOffCallLocked(ctx context.Context, db *pgxpool.Pool, shift, engineer string) error {
	return goOffCall(ctx, db, shift, engineer)
}
