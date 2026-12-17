package transactions

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Swap exchanges the positions of notes a and b, in one transaction.
//
// TODO: Swap(n1, n2) and Swap(n2, n1) at once each lock one row with their first UPDATE, then wait
// for the other's: a deadlock, which Postgres breaks after a second by aborting one with 40P01. And
// the positions are read without a lock, so they can be stale. Lock both rows before reading them,
// always in the same order (ORDER BY id), with SELECT ... FOR UPDATE. Keep testHook("first") between
// the two updates.
func Swap(ctx context.Context, db *pgxpool.Pool, a, b string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var posA, posB int
		if err := tx.QueryRow(ctx, `SELECT position FROM notes WHERE id = $1`, a).Scan(&posA); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT position FROM notes WHERE id = $1`, b).Scan(&posB); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE notes SET position = $1 WHERE id = $2`, posB, a); err != nil {
			return err
		}
		testHook("first")
		_, err := tx.Exec(ctx, `UPDATE notes SET position = $1 WHERE id = $2`, posA, b)
		return err
	})
}
