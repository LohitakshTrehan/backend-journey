package transactions

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Swap exchanges the positions of notes a and b, in one transaction. It locks both rows first, always
// in the same order, by ID, so two swaps of the same notes can never each hold one lock and wait for
// the other's: one waits for the other to finish.
func Swap(ctx context.Context, db *pgxpool.Pool, a, b string) error {
	if a == b {
		return nil // nothing to exchange, and one row where the code below expects two
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		rows, _ := tx.Query(ctx, `SELECT id, position FROM notes WHERE id = ANY($1) ORDER BY id FOR UPDATE`, []string{a, b})
		pos := map[string]int{}
		var id string
		var p int
		if _, err := pgx.ForEachRow(rows, []any{&id, &p}, func() error { pos[id] = p; return nil }); err != nil {
			return err
		}
		if len(pos) != 2 {
			return fmt.Errorf("swap %s and %s: found %d of the two notes", a, b, len(pos))
		}
		if _, err := tx.Exec(ctx, `UPDATE notes SET position = $1 WHERE id = $2`, pos[b], a); err != nil {
			return err
		}
		testHook("first")
		_, err := tx.Exec(ctx, `UPDATE notes SET position = $1 WHERE id = $2`, pos[a], b)
		return err
	})
}
