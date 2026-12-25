package transactions

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// LikeAtomic adds one like to a note.
//
// TODO: this reads the count, adds one in Go, and writes it back. Two likes at once can both read 10
// and both write 11: a lost update. Fix it with one UPDATE that does the arithmetic in the database.
// An UPDATE that finds no row isn't an error, so check the command tag's RowsAffected, and return
// pgx.ErrNoRows for a missing note, as the read does now.
func LikeAtomic(ctx context.Context, db *pgxpool.Pool, noteID string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var likes int
		if err := tx.QueryRow(ctx, `SELECT likes FROM notes WHERE id = $1`, noteID).Scan(&likes); err != nil {
			return err
		}
		testHook("read")
		_, err := tx.Exec(ctx, `UPDATE notes SET likes = $1 WHERE id = $2`, likes+1, noteID)
		return err
	})
}

// LikeLocked adds one like to a note, computing the new count in Go, as code must when the new value
// needs more than SQL arithmetic.
//
// TODO: it has the same lost update. Keep the read, the testHook call and the write in Go, and make
// a second LikeLocked wait for the first instead of reading the same old count. The lock must be in
// the database: a second copy of the app, in another process, never sees a Go mutex.
func LikeLocked(ctx context.Context, db *pgxpool.Pool, noteID string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var likes int
		if err := tx.QueryRow(ctx, `SELECT likes FROM notes WHERE id = $1`, noteID).Scan(&likes); err != nil {
			return err
		}
		testHook("read")
		_, err := tx.Exec(ctx, `UPDATE notes SET likes = $1 WHERE id = $2`, likes+1, noteID)
		return err
	})
}
