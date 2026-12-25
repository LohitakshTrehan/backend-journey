package replication

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// askTimeout is how long Read waits for one replica to say how far it has got. Without it, a replica
// that hangs instead of failing would hold every read until its context ends.
const askTimeout = 100 * time.Millisecond

// Router sends writes to the primary and reads to replicas, so that each user still reads their own
// writes and never sees time go backwards.
type Router struct {
	primary  *pgxpool.Pool
	replicas []*pgxpool.Pool
	maxWait  time.Duration
}

// NewRouter makes a router. A read waits at most maxWait for a replica to catch up, and then goes to
// the primary.
func NewRouter(primary *pgxpool.Pool, replicas []*pgxpool.Pool, maxWait time.Duration) *Router {
	return &Router{primary: primary, replicas: replicas, maxWait: maxWait}
}

// Querier is what a read gets to query: a connection to whichever server the router chose.
type Querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Session is one user's view of the database. It remembers the WAL position of the user's last write
// and of the newest data they have read. Use one Session per user, from one goroutine at a time.
type Session struct {
	r         *Router
	lastWrite LSN
	lastSeen  LSN
}

func (r *Router) Session() *Session { return &Session{r: r} }

// Exec runs a write on the primary. Once it has committed, it records the primary's WAL position,
// which is at or past the write's commit record as long as synchronous_commit is on, its default.
// With it off, a commit can return while its record is still in memory, and the position can fall
// short of it.
//
// TODO: run the write, then read pg_current_wal_lsn() with walPosition, and keep the larger of it and
// s.lastWrite.
func (s *Session) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, errNotWritten
}

// Read runs f on a replica that has replayed this session's last write and everything it has read
// before. If no replica has, it checks again every few milliseconds, and after maxWait it uses the
// primary. Afterwards it records how far the chosen server had got.
//
// TODO: write it.
//  1. The position the replica must have reached is the larger of s.lastWrite and s.lastSeen.
//  2. Ask each replica, in order, for pg_last_wal_replay_lsn(), and use the first that has reached it.
//     A replica that fails, or doesn't answer within askTimeout, hasn't.
//  3. If none has, wait 5ms and ask again, until maxWait has passed; then use the primary. Stop at
//     once with ctx.Err() if ctx ends.
//  4. Acquire a connection from the chosen pool, run f on it, and release it, whatever happens.
//  5. After f, ask that connection for its position again, and keep the larger of it and s.lastSeen.
//     Why after, not before? Hint 3 explains. On the primary, ask for pg_current_wal_insert_lsn():
//     with synchronous_commit off, a commit is visible there before its WAL is written.
//  6. Do step 5 even when f returned an error, then return f's error. It may be pgx.ErrNoRows, and a
//     user who has seen that a note is gone must not see it come back.
func (s *Session) Read(ctx context.Context, f func(q Querier) error) error {
	return errNotWritten
}

func walPosition(ctx context.Context, q Querier, sql string) (LSN, error) {
	var text string
	if err := q.QueryRow(ctx, sql).Scan(&text); err != nil {
		return 0, err
	}
	return ParseLSN(text)
}
