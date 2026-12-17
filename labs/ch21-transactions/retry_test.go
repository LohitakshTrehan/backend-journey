package transactions

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// pgError makes the error Postgres sends with this code.
func pgError(code string) error {
	return fmt.Errorf("in the test's fn: %w", &pgconn.PgError{Severity: "ERROR", Code: code, Message: "made by the test"})
}

func TestInTxRetries(t *testing.T) {
	ctx := reset(t)
	for level, want := range map[pgx.TxIsoLevel]string{pgx.ReadCommitted: "read committed", pgx.RepeatableRead: "repeatable read", pgx.Serializable: "serializable"} {
		var got string
		err := InTx(ctx, db, level, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `SHOW transaction_isolation`).Scan(&got)
		})
		if err != nil || got != want {
			t.Fatalf("InTx(%s) ran fn at %q (error %v): it should begin the transaction at the level it was given", level, got, err)
		}
	}
	for _, code := range []string{"40001", "40P01"} {
		calls := 0
		err := InTx(ctx, db, pgx.Serializable, func(tx pgx.Tx) error {
			calls++
			if _, err := tx.Exec(ctx, `UPDATE notes SET likes = likes + 1 WHERE id = 'n1'`); err != nil {
				return err
			}
			if calls < 3 {
				return pgError(code)
			}
			return nil
		})
		if err != nil {
			t.Fatalf("fn failed twice with %s, then succeeded, but InTx returned %v", code, err)
		}
		if calls != 3 {
			t.Fatalf("fn failed twice with %s, then succeeded: InTx should run it 3 times, but ran it %d", code, calls)
		}
	}
	if likes := queryInt(t, ctx, `SELECT likes FROM notes WHERE id = 'n1'`); likes != 2 {
		t.Fatalf("n1's like count is %d, want 2: one from each successful attempt, none from the attempts that failed and rolled back", likes)
	}

	// A serialization failure at COMMIT. In the first attempt, while fn's transaction is open, another
	// serializable transaction takes bob off call and commits first: fn's own COMMIT then fails with
	// 40001. The second attempt sees bob off call.
	calls := 0
	err := InTx(ctx, db, pgx.Serializable, func(tx pgx.Tx) error {
		calls++
		var onCall int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM on_call WHERE shift = $1 AND on_call`, shift).Scan(&onCall); err != nil {
			return err
		}
		if onCall < 2 {
			return ErrLastOnCall
		}
		if _, err := tx.Exec(ctx, `UPDATE on_call SET on_call = false WHERE shift = $1 AND engineer = 'alice'`, shift); err != nil {
			return err
		}
		if calls == 1 {
			other, err := db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
			if err != nil {
				return err
			}
			defer other.Rollback(ctx)
			if _, err := other.Exec(ctx, `SELECT count(*) FROM on_call WHERE shift = $1 AND on_call`, shift); err != nil {
				return err
			}
			if _, err := other.Exec(ctx, `UPDATE on_call SET on_call = false WHERE shift = $1 AND engineer = 'bob'`, shift); err != nil {
				return err
			}
			if err := other.Commit(ctx); err != nil {
				return fmt.Errorf("the test's other transaction: %w", err)
			}
		}
		return nil
	})
	if !errors.Is(err, ErrLastOnCall) || calls != 2 {
		t.Fatalf("the first COMMIT failed with 40001; InTx should run fn again, which then returns ErrLastOnCall. It ran fn %d times and returned %v", calls, err)
	}
}

func TestInTxNotRetryable(t *testing.T) {
	ctx := reset(t)
	for _, want := range []error{errors.New("not a database error"), pgError("23505")} {
		calls := 0
		err := InTx(ctx, db, pgx.ReadCommitted, func(tx pgx.Tx) error {
			calls++
			if _, err := tx.Exec(ctx, `UPDATE notes SET likes = 100 WHERE id = 'n1'`); err != nil {
				return err
			}
			return want
		})
		if !errors.Is(err, want) {
			t.Fatalf("fn returned %v; InTx should return that error, but returned %v", want, err)
		}
		if calls != 1 {
			t.Fatalf("fn returned %v, which isn't worth a retry, but InTx ran fn %d times", want, calls)
		}
	}
	if likes := queryInt(t, ctx, `SELECT likes FROM notes WHERE id = 'n1'`); likes != 0 {
		t.Fatalf("n1 has %d likes, want 0: a transaction whose fn fails must roll back", likes)
	}
}

func TestInTxGivesUp(t *testing.T) {
	ctx := reset(t)
	calls := 0
	err := InTx(ctx, db, pgx.Serializable, func(pgx.Tx) error {
		calls++
		return pgError("40001")
	})
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "40001" {
		t.Fatalf("fn always failed with 40001; InTx should give up and return an error that wraps it, but returned %v", err)
	}
	if calls != maxAttempts {
		t.Fatalf("fn always failed with 40001; InTx should run it maxAttempts (%d) times, but ran it %d", maxAttempts, calls)
	}

	// While InTx waits to retry, the context ends: it must stop waiting at once.
	old := backoff
	backoff = func(int) time.Duration { return 2 * time.Second }
	defer func() { backoff = old }()
	short, cancel := context.WithTimeout(ctx, 50*time.Millisecond)
	defer cancel()
	start := time.Now()
	err = InTx(short, db, pgx.Serializable, func(pgx.Tx) error { return pgError("40001") })
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("with a context that ended, InTx returned %v; it should return an error that wraps context.DeadlineExceeded", err)
	}
	if took := time.Since(start); took > 500*time.Millisecond {
		t.Fatalf("the context ended after 50 ms, during a 2 s backoff, and InTx took %v to return: wait in a select on ctx.Done(), not with time.Sleep", took.Round(time.Millisecond))
	}
}
