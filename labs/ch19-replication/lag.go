package replication

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// ReplicaLag is how far one replica is behind, as the primary sees it.
type ReplicaLag struct {
	Name        string        // the replica's application_name, which is its cluster_name here
	State       string        // "streaming" once it has caught up with the backlog
	BytesBehind int64         // WAL the primary has written and the replica hasn't replayed yet
	ReplayLag   time.Duration // how long recent WAL took to be replayed there; 0 when there's none to time
}

// errNotWritten is what the starters return, here and in router.go. Delete it when nothing uses it.
var errNotWritten = errors.New("not written yet")

// Lag returns every connected replica's lag, from the primary's pg_stat_replication view, sorted by
// name. A connection that replays nothing, such as pg_basebackup's, has no replay_lsn, and isn't listed.
//
// TODO: one query. pg_stat_replication has a row per replica: application_name, state, replay_lsn and
// replay_lag, an interval that is NULL when there's nothing recent to time. pg_wal_lsn_diff(a, b)
// subtracts two LSNs, and pg_current_wal_lsn() is how far the primary has written. Leave out a row
// whose replay_lsn is NULL.
func Lag(ctx context.Context, primary *pgxpool.Pool) ([]ReplicaLag, error) {
	return nil, errNotWritten
}

// MeasureLag writes a heartbeat row to the primary, and returns how long it took to appear on the
// replica: the delay a user would see. It gives up when ctx ends.
//
// TODO: insert a row with an id nobody else uses (crypto/rand's Text makes one) into heartbeats, then
// look for it on the replica every millisecond. Stop with an error that wraps ctx.Err() when ctx ends.
func MeasureLag(ctx context.Context, primary, replica *pgxpool.Pool) (time.Duration, error) {
	return 0, errNotWritten
}
