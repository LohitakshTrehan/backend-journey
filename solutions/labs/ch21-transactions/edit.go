package transactions

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Edit changes a note's body with compare-and-set. It reads the body and its version, computes the new
// body with change, outside any transaction, as a user would edit a form, then writes it only if the
// version is still the one it read. If another edit got there first, it reads again and tries again,
// up to maxAttempts times in all, then returns ErrConflict.
func Edit(ctx context.Context, db *pgxpool.Pool, noteID string, change func(body string) string) error {
	for range maxAttempts {
		var body string
		var version int
		if err := db.QueryRow(ctx, `SELECT body, version FROM notes WHERE id = $1`, noteID).Scan(&body, &version); err != nil {
			return err
		}
		testHook("read")
		tag, err := db.Exec(ctx, `UPDATE notes SET body = $1, version = version + 1 WHERE id = $2 AND version = $3`,
			change(body), noteID, version)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 1 {
			return nil
		}
	}
	return ErrConflict
}
