package transactions

import (
	"context"
	"errors"
	"math/rand/v2"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// errNotWritten is what the starter returns. Delete it when nothing uses it.
var errNotWritten = errors.New("not written yet")

// InTx runs fn in a transaction at the given isolation level, and commits it. When Postgres aborts the
// transaction because it can't make it look serial (error code 40001, serialization_failure) or because
// it was in a deadlock (40P01, deadlock_detected), InTx waits a little and runs fn again in a new
// transaction, up to maxAttempts times in all. Any other error, from fn or from the commit, is returned
// at once, and so is ctx's error if ctx ends. fn may run more than once, so it must only work through tx.
//
// TODO:
//  1. pgx.BeginTxFunc(ctx, db, pgx.TxOptions{IsoLevel: level}, fn) begins, runs fn, and commits, or
//     rolls back if fn fails. It returns fn's error or the commit's.
//  2. An error is worth a retry if, anywhere in its chain, it's a *pgconn.PgError (errors.As) whose
//     Code is "40001" or "40P01". Postgres can report a serialization failure at COMMIT, not only
//     during fn: retry either.
//  3. Before retry n, wait backoff(n), in a select on a timer and ctx.Done(), so a cancelled ctx
//     stops InTx at once, returning ctx.Err(). time.Sleep would wait out the whole backoff.
//  4. After maxAttempts, return the last error, wrapped with %w so callers can still see its code.
func InTx(ctx context.Context, db *pgxpool.Pool, level pgx.TxIsoLevel, fn func(tx pgx.Tx) error) error {
	return errNotWritten
}

// backoff returns how long to wait before attempt n, counting the first try as 0: 1 ms, plus a random
// time up to 5 ms × 2^(n-1) or 200 ms, whichever is less. The randomness, jitter, keeps two transactions that just collided
// from retrying in step. It's a variable so the tests can make it longer.
var backoff = func(attempt int) time.Duration {
	limit := min(5*time.Millisecond<<(attempt-1), 200*time.Millisecond)
	return rand.N(limit) + time.Millisecond
}
