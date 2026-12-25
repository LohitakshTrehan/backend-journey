package replication

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ReplicaLag is how far one replica is behind, as the primary sees it.
type ReplicaLag struct {
	Name        string        // the replica's application_name, which is its cluster_name here
	State       string        // "streaming" once it has caught up with the backlog
	BytesBehind int64         // WAL the primary has written and the replica hasn't replayed yet
	ReplayLag   time.Duration // how long recent WAL took to be replayed there; 0 when there's none to time
}

// Lag returns every connected replica's lag, from the primary's pg_stat_replication view, sorted by
// name. A connection that replays nothing, such as pg_basebackup's, has no replay_lsn, and isn't listed.
func Lag(ctx context.Context, primary *pgxpool.Pool) ([]ReplicaLag, error) {
	rows, err := primary.Query(ctx, `
		SELECT application_name, state,
		       pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)::bigint,
		       coalesce(extract(epoch FROM replay_lag), 0)::float8
		FROM pg_stat_replication
		WHERE replay_lsn IS NOT NULL
		ORDER BY application_name`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (ReplicaLag, error) {
		var l ReplicaLag
		var seconds float64
		err := row.Scan(&l.Name, &l.State, &l.BytesBehind, &seconds)
		l.ReplayLag = time.Duration(seconds * float64(time.Second))
		return l, err
	})
}

// MeasureLag writes a heartbeat row to the primary, and returns how long it took to appear on the
// replica: the delay a user would see. It gives up when ctx ends.
func MeasureLag(ctx context.Context, primary, replica *pgxpool.Pool) (time.Duration, error) {
	id := rand.Text()
	start := time.Now()
	if _, err := primary.Exec(ctx, `INSERT INTO heartbeats (id) VALUES ($1)`, id); err != nil {
		return 0, err
	}
	for {
		var found bool
		err := replica.QueryRow(ctx, `SELECT true FROM heartbeats WHERE id = $1`, id).Scan(&found)
		if err == nil {
			return time.Since(start), nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return 0, err
		}
		select {
		case <-ctx.Done():
			return 0, fmt.Errorf("heartbeat %s not on the replica after %v: %w", id, time.Since(start).Round(time.Millisecond), ctx.Err())
		case <-time.After(time.Millisecond):
		}
	}
}
