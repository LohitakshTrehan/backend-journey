package transactions

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Pin pins a note for a user, or returns ErrTooManyPins if the user has already pinned as many notes
// as their plan allows (users.max_pins: 1 on the free plan, 3 on the paid one).
//
// TODO: two Pins at once both count, both find room, and both insert: a phantom, which takes a free
// user to 2 pins. Locking the pins you counted can't stop it: with none pinned there is nothing to
// lock, and the row the other transaction inserts doesn't exist yet. Materialize the conflict: lock a
// row that stands for "this user's pins", before counting. Hint 3.
func Pin(ctx context.Context, db *pgxpool.Pool, userID, noteID string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var limit int
		if err := tx.QueryRow(ctx, `SELECT max_pins FROM users WHERE id = $1`, userID).Scan(&limit); err != nil {
			return err
		}
		var pinned int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM pins WHERE user_id = $1`, userID).Scan(&pinned); err != nil {
			return err
		}
		testHook("read")
		if pinned >= limit {
			return ErrTooManyPins
		}
		_, err := tx.Exec(ctx, `INSERT INTO pins (user_id, note_id) VALUES ($1, $2)`, userID, noteID)
		return err
	})
}
