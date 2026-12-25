package transactions

import (
	"context"
	"errors"
	"fmt"
	"slices"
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
	wants := []error{errors.New("not a database error: note 40001 is locked")}
	// 40003, statement_completion_unknown, is in the same class as 40001, but the transaction may have
	// committed. The others: a broken constraint (23...), a division by zero, a statement after a failed one,
	// a statement_timeout and a lock that NOWAIT didn't get.
	for _, code := range []string{"40000", "40002", "40003", "23503", "23505", "23514", "22012", "25P02", "57014", "55P03"} {
		wants = append(wants, pgError(code))
	}
	for _, want := range wants {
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

	// fn ignores a failed statement: Postgres turns the COMMIT into a rollback, and InTx must say so.
	if err := InTx(ctx, db, pgx.ReadCommitted, func(tx pgx.Tx) error {
		tx.Exec(ctx, `SELECT 1 / 0`)
		return nil
	}); err == nil {
		t.Fatal("fn ignored a failed statement, so Postgres rolled back at COMMIT, but InTx returned nil: return Commit's error")
	}

	// The connection dies during fn, so ROLLBACK fails too: fn's own error must survive.
	want := errors.New("fn's own error")
	if err := InTx(ctx, db, pgx.ReadCommitted, func(tx pgx.Tx) error {
		tx.Exec(ctx, `SELECT pg_terminate_backend(pg_backend_pid())`)
		return want
	}); !errors.Is(err, want) {
		t.Fatalf("fn failed on a connection that died, so ROLLBACK failed too; InTx returned %v, want fn's error", err)
	}

	// A context that has already ended: fn must not run.
	calls := 0
	if err := InTx(canceled(ctx), db, pgx.ReadCommitted, func(pgx.Tx) error { calls++; return nil }); !errors.Is(err, context.Canceled) || calls != 0 {
		t.Fatalf("with a canceled context, InTx ran fn %d times and returned %v; it should begin the transaction with ctx, and return its error", calls, err)
	}

	// A panic in fn: the transaction must still roll back, and its connection go back (reset checks that).
	func() {
		defer func() { recover() }()
		InTx(ctx, db, pgx.ReadCommitted, func(pgx.Tx) error { panic("a bug in fn") })
	}()
}

func TestInTxGivesUp(t *testing.T) {
	ctx := reset(t)
	old := backoff
	defer func() { backoff = old }()
	var waits, want []int // which backoffs InTx waited, and should
	for n := 1; n < maxAttempts; n++ {
		want = append(want, n)
	}
	held := false
	backoff = func(attempt int) time.Duration {
		waits = append(waits, attempt)
		held = held || db.Stat().AcquiredConns() > lost
		return time.Microsecond
	}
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
	if !slices.Equal(waits, want) {
		t.Fatalf("InTx waited backoff(n) for n = %v; want one wait before each retry, %v, and none after the last try", waits, want)
	}
	if held {
		t.Fatal("InTx kept a connection while it waited to retry: roll back first, so another request can use it")
	}
	for n := 1; n < maxAttempts; n++ {
		limit, longest, shortest := min(5*time.Millisecond<<(n-1), 200*time.Millisecond), time.Duration(0), time.Hour
		for range 1000 {
			d := old(n)
			longest, shortest = max(longest, d), min(shortest, d)
		}
		if shortest <= 0 || shortest > limit/2 || longest < limit/2 || longest > limit+time.Millisecond {
			t.Fatalf("1,000 calls of backoff(%d) gave %v to %v; want random times up to about %v", n, shortest, longest, limit)
		}
	}

	// While InTx waits to retry, the context ends: it must stop waiting at once.
	backoff = func(int) time.Duration { return 2 * time.Second }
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
