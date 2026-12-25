package transactions

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// LikeAtomic adds one like to a note with one statement, which reads and writes the row under its lock.
func LikeAtomic(ctx context.Context, db *pgxpool.Pool, noteID string) error {
	tag, err := db.Exec(ctx, `UPDATE notes SET likes = likes + 1 WHERE id = $1`, noteID)
	if err == nil && tag.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}

// LikeLocked adds one like to a note, computing the new count in Go: it reads the count with
// SELECT ... FOR UPDATE, which locks the row until the transaction ends, so a second LikeLocked waits
// for the first instead of reading the same old count.
func LikeLocked(ctx context.Context, db *pgxpool.Pool, noteID string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var likes int
		if err := tx.QueryRow(ctx, `SELECT likes FROM notes WHERE id = $1 FOR UPDATE`, noteID).Scan(&likes); err != nil {
			return err
		}
		testHook("read")
		_, err := tx.Exec(ctx, `UPDATE notes SET likes = $1 WHERE id = $2`, likes+1, noteID)
		return err
	})
}
