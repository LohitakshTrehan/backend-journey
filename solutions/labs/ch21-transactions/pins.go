package transactions

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Pin pins a note for a user, or returns ErrTooManyPins if the user has already pinned as many notes
// as their plan allows (users.max_pins). It materializes the conflict: it reads the limit with
// SELECT ... FOR UPDATE, which locks the user's row, a row that stands for "this user's pins", so two
// Pins for one user take turns. Locking the pins themselves can't work: with none pinned there is
// nothing to lock, and the row the other transaction inserts doesn't exist yet.
func Pin(ctx context.Context, db *pgxpool.Pool, userID, noteID string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var limit int
		if err := tx.QueryRow(ctx, `SELECT max_pins FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&limit); err != nil {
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
