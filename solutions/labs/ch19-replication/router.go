package replication

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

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
func (s *Session) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	tag, err := s.r.primary.Exec(ctx, sql, args...)
	if err != nil {
		return tag, err
	}
	lsn, err := walPosition(ctx, s.r.primary, `SELECT pg_current_wal_lsn()::text`)
	if err != nil {
		return tag, err
	}
	s.lastWrite = max(s.lastWrite, lsn)
	return tag, nil
}

// Read runs f on a replica that has replayed this session's last write and everything it has read
// before. If no replica has, it checks again every few milliseconds, and after maxWait it uses the
// primary. Afterwards it records how far the chosen server had got.
func (s *Session) Read(ctx context.Context, f func(q Querier) error) error {
	need := max(s.lastWrite, s.lastSeen)
	deadline := time.Now().Add(s.r.maxWait)
	pool, lsnSQL := s.r.primary, `SELECT pg_current_wal_lsn()::text`
choose:
	for {
		for _, replica := range s.r.replicas {
			lsn, err := walPosition(ctx, replica, `SELECT pg_last_wal_replay_lsn()::text`)
			if err == nil && lsn >= need {
				pool, lsnSQL = replica, `SELECT pg_last_wal_replay_lsn()::text`
				break choose
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
		}
		if time.Now().After(deadline) {
			break
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(5 * time.Millisecond):
		}
	}
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	if err := f(conn); err != nil {
		return err
	}
	// Read the position after the query: the data f saw is no newer than this, so a later read that
	// insists on it can't go back in time.
	lsn, err := walPosition(ctx, conn, lsnSQL)
	if err != nil {
		return err
	}
	s.lastSeen = max(s.lastSeen, lsn)
	return nil
}

func walPosition(ctx context.Context, q Querier, sql string) (LSN, error) {
	var text string
	if err := q.QueryRow(ctx, sql).Scan(&text); err != nil {
		return 0, err
	}
	return ParseLSN(text)
}
