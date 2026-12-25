package transactions

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// InTx runs fn in a transaction at the given isolation level, and commits it. When Postgres aborts the
// transaction because it can't make it look serial (error code 40001, serialization_failure) or because
// it was in a deadlock (40P01, deadlock_detected), InTx waits a little and runs fn again in a new
// transaction, up to maxAttempts times in all. Any other error, from fn or from the commit, is returned
// at once, and so is ctx's error if ctx ends. fn may run more than once, so it must only work through tx.
func InTx(ctx context.Context, db *pgxpool.Pool, level pgx.TxIsoLevel, fn func(tx pgx.Tx) error) error {
	var err error
	for attempt := range maxAttempts {
		if attempt > 0 {
			if err := sleep(ctx, backoff(attempt)); err != nil {
				return err
			}
		}
		err = pgx.BeginTxFunc(ctx, db, pgx.TxOptions{IsoLevel: level}, fn)
		if !retryable(err) {
			return err
		}
	}
	return fmt.Errorf("gave up after %d attempts: %w", maxAttempts, err)
}

// retryable reports whether err means "run the transaction again": a serialization failure or a
// deadlock, anywhere in err's chain.
func retryable(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && (pgErr.Code == "40001" || pgErr.Code == "40P01")
}

// backoff returns how long to wait before attempt n, counting the first try as 0: 1 ms, plus a random
// time up to 5 ms × 2^(n-1) or 200 ms, whichever is less. The randomness, jitter, keeps two transactions that just collided
// from retrying in step. It's a variable so the tests can make it longer.
var backoff = func(attempt int) time.Duration {
	limit := min(5*time.Millisecond<<(attempt-1), 200*time.Millisecond)
	return rand.N(limit) + time.Millisecond
}

// sleep waits for d, or until ctx ends.
func sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
