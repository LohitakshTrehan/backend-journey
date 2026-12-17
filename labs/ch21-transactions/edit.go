package transactions

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Edit changes a note's body: it reads the body, computes the new one with change, outside any
// transaction, as a user would edit a form, then writes it.
//
// TODO: two edits at once both read the same body, and the second write erases the first. Make it a
// compare-and-set: read the version with the body, and write only if the version is still the one you
// read, adding one to it. If another edit got there first (no row updated: the command tag's
// RowsAffected), read again and try again, up to maxAttempts times in all, then return ErrConflict.
// Call testHook("read") after every read.
func Edit(ctx context.Context, db *pgxpool.Pool, noteID string, change func(body string) string) error {
	var body string
	if err := db.QueryRow(ctx, `SELECT body FROM notes WHERE id = $1`, noteID).Scan(&body); err != nil {
		return err
	}
	testHook("read")
	_, err := db.Exec(ctx, `UPDATE notes SET body = $1, version = version + 1 WHERE id = $2`, change(body), noteID)
	return err
}
