package replication

import (
	"context"
	"errors"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestLagListsReplicas(t *testing.T) {
	ctx := testContext(t)
	lags, err := Lag(ctx, primary)
	must(t, "Lag", err)
	if len(lags) != 2 || lags[0].Name != "replica1" || lags[1].Name != "replica2" {
		t.Fatalf("Lag: got %+v; want replica1 and replica2, in that order", lags)
	}
	for _, l := range lags {
		if l.State != "streaming" {
			t.Errorf("%s is %q, want streaming", l.Name, l.State)
		}
	}

	// Three more connect, late, so the view lists them last. "backup" replays nothing, as pg_basebackup
	// does: its replay_lsn is NULL. "behind" says it has replayed up to 20 MB ago, and reads none of the
	// WAL it is sent, so the primary can't send it all. "idle" is up to date, and has had nothing to
	// replay: its replay_lag is NULL.
	at, err := walPosition(ctx, primary, `SELECT pg_current_wal_flush_lsn()::text`)
	must(t, "pg_current_wal_flush_lsn", err)
	id := newID(t)
	_, err = primary.Exec(ctx, `INSERT INTO heartbeats (id) SELECT $1 || '-' || n FROM generate_series(1, 120000) n`, id)
	must(t, "INSERT", err)
	end, err := walPosition(ctx, primary, `SELECT pg_current_wal_flush_lsn()::text`)
	must(t, "pg_current_wal_flush_lsn", err)
	fakeStandby(t, primary, "idle", end, true)
	fakeStandby(t, primary, "behind", at, true)
	fakeStandby(t, primary, "backup", at, false)
	waitFor(t, "the primary to hear from both", 5*time.Second, func() bool {
		var n int
		return primary.QueryRow(ctx, `SELECT count(*) FROM pg_stat_replication WHERE application_name IN ('idle', 'behind') AND replay_lsn IS NOT NULL`).Scan(&n) == nil && n == 2
	})
	behind := func() int64 {
		var n int64
		must(t, "pg_wal_lsn_diff", primary.QueryRow(ctx, `SELECT pg_wal_lsn_diff(pg_current_wal_lsn(), $1::text::pg_lsn)::bigint`, at.String()).Scan(&n))
		return n
	}
	atLeast := behind()
	lags, err = Lag(ctx, primary)
	must(t, "Lag, with a connection whose replay_lsn is NULL and a replica whose replay_lag is NULL", err)
	atMost := behind()
	var names []string
	for _, l := range lags {
		names = append(names, l.Name)
	}
	if want := []string{"behind", "idle", "replica1", "replica2"}; !slices.Equal(names, want) {
		t.Fatalf("Lag with two more replicas and a backup: got %+v; want %v", lags, want)
	}
	if l := lags[0]; l.State != "catchup" || l.BytesBehind < atLeast || l.BytesBehind > atMost {
		t.Errorf("a replica in state catchup that replayed up to %v, %d to %d bytes ago: got %+v. Count from pg_current_wal_lsn(), not from what was sent", at, atLeast, atMost, l)
	}
	if l := lags[1]; l.ReplayLag != 0 {
		t.Errorf("a replica with a NULL replay_lag: got %+v, want a replay lag of 0", l)
	}

	ended, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := Lag(ended, primary); !errors.Is(err, context.Canceled) {
		t.Errorf("Lag with a context that has ended: got %v, want an error matching context.Canceled", err)
	}
	// An error that comes with the rows, not before them. replica1 can have replicas too, and there
	// pg_current_wal_lsn() fails: recovery is in progress.
	at, err = walPosition(ctx, replica1, `SELECT pg_last_wal_replay_lsn()::text`)
	must(t, "pg_last_wal_replay_lsn", err)
	fakeStandby(t, replica1, "cascaded", at, true)
	waitFor(t, "replica1 to hear from its replica", 5*time.Second, func() bool {
		var n int
		return replica1.QueryRow(ctx, `SELECT count(*) FROM pg_stat_replication WHERE replay_lsn IS NOT NULL`).Scan(&n) == nil && n == 1
	})
	if lags, err := Lag(ctx, replica1); err == nil {
		t.Errorf("Lag of a server where its query fails: got %+v and no error. Rows can end in an error: check rows.Err()", lags)
	}
	waitFor(t, "the replicas to replay the 20 MB", 10*time.Second, func() bool {
		var n int
		return replica2.QueryRow(ctx, `SELECT count(*) FROM heartbeats WHERE id = $1 || '-120000'`, id).Scan(&n) == nil && n == 1
	})
}

func TestLagSeesTheDelayedReplica(t *testing.T) {
	ctx := testContext(t)
	var replica1MaxLag, replica2MaxLag time.Duration
	// The primary forgets a replica's replay_lag as soon as two of its reports in a row say it has caught
	// up, which can be before anyone looks. So write until one shows.
	for i := 0; i < 200 && replica1MaxLag == 0; i++ {
		_, err := primary.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'lag')`, newID(t))
		must(t, "INSERT", err)
		for range 5 {
			lags, err := Lag(ctx, primary)
			must(t, "Lag", err)
			if len(lags) != 2 {
				t.Fatalf("Lag: got %+v, want 2 replicas", lags)
			}
			replica1MaxLag = max(replica1MaxLag, lags[0].ReplayLag)
		}
	}
	waitFor(t, "replica2 to catch up", 6*time.Second, func() bool {
		lags, err := Lag(ctx, primary)
		return err == nil && len(lags) == 2 && lags[1].BytesBehind == 0
	})
	_, err := primary.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'lag')`, newID(t))
	must(t, "INSERT", err)
	start := time.Now()
	var replica1CaughtUp, replica2Behind, replica2CaughtUp time.Duration
	// Poll until half a second after replica2 catches up: replay_lag comes from samples, and can update
	// after the bytes do.
	for time.Since(start) < 6*time.Second && (replica2CaughtUp == 0 || time.Since(start) < replica2CaughtUp+500*time.Millisecond) {
		lags, err := Lag(ctx, primary)
		must(t, "Lag", err)
		if len(lags) != 2 {
			t.Fatalf("Lag: got %+v, want 2 replicas", lags)
		}
		at := time.Since(start)
		if lags[0].BytesBehind == 0 && replica1CaughtUp == 0 {
			replica1CaughtUp = at
		}
		if lags[1].BytesBehind > 0 && replica2Behind == 0 {
			replica2Behind = at
		}
		if lags[1].BytesBehind == 0 && replica2Behind > 0 && replica2CaughtUp == 0 {
			replica2CaughtUp = at
		}
		replica1MaxLag = max(replica1MaxLag, lags[0].ReplayLag)
		replica2MaxLag = max(replica2MaxLag, lags[1].ReplayLag)
		time.Sleep(20 * time.Millisecond)
	}
	if replica1CaughtUp == 0 || replica1CaughtUp > time.Second {
		t.Errorf("replica1 never showed 0 bytes behind within a second of the write")
	}
	if replica2Behind == 0 {
		t.Fatalf("replica2 never showed any bytes behind, though it applies the write 2 seconds late")
	}
	if replica2CaughtUp == 0 {
		t.Errorf("replica2 still showed bytes behind 6 seconds after the write")
	} else if replica2CaughtUp < 1500*time.Millisecond {
		t.Errorf("replica2 showed 0 bytes behind %v after the write, though it replays it 2 seconds late: measure to replay_lsn", replica2CaughtUp)
	}
	if replica1MaxLag <= 0 || replica1MaxLag >= time.Second {
		t.Errorf("replica1's replay lag peaked at %v; want a fraction of a second: keep replay_lag's fractions of a second", replica1MaxLag)
	}
	if replica2MaxLag < time.Second || replica2MaxLag > 5*time.Second {
		t.Errorf("replica2's replay lag peaked at %v; want about 2s, its apply delay: read replay_lag, in seconds", replica2MaxLag)
	}
}

func TestMeasureLag(t *testing.T) {
	ctx := testContext(t)
	var fast []time.Duration
	for range 3 {
		d, err := MeasureLag(ctx, primary, replica1)
		must(t, "MeasureLag of replica1", err)
		fast = append(fast, d)
	}
	slow, err := MeasureLag(ctx, primary, replica2)
	must(t, "MeasureLag of replica2", err)
	if quickest := slices.Min(fast); quickest <= 0 || quickest > 25*time.Millisecond {
		t.Errorf("MeasureLag(replica1) three times: %v; want the quickest under 25ms. replica1 replays within a few milliseconds, so look for the heartbeat every millisecond", fast)
	}
	if slow < 1900*time.Millisecond || slow > 5*time.Second {
		t.Errorf("MeasureLag(replica2) = %v; want about 2s, its apply delay", slow)
	}
}

func TestMeasureLagStopsWithItsContext(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
	defer cancel()
	var asked atomic.Int32
	traced := tracedPool(t, replica2, onQueryEnd(func(string) { asked.Add(1) }))
	must(t, "Ping", traced.Ping(t.Context()))
	start := time.Now()
	var err error
	within(t, 5*time.Second, "MeasureLag must stop when its context ends", func() { _, err = MeasureLag(ctx, primary, traced) })
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("MeasureLag of replica2 with a 300ms deadline: got %v, want an error matching context.DeadlineExceeded", err)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("MeasureLag took %v to give up after its 300ms deadline", took)
	}
	if n := asked.Load(); n < 20 || n > 330 {
		t.Errorf("MeasureLag looked for its heartbeat %d times in 300ms; look once, wait a millisecond, and look again", n)
	}

	// The context ends between two looks, not during one.
	ctx, cancel = context.WithCancel(t.Context())
	defer cancel()
	traced = tracedPool(t, replica2, onQueryEnd(func(string) { cancel() }))
	within(t, 5*time.Second, "MeasureLag must stop when its context ends", func() { _, err = MeasureLag(ctx, primary, traced) })
	if !errors.Is(err, context.Canceled) {
		t.Errorf("MeasureLag, when its context ends between two looks: got %v, want an error matching context.Canceled", err)
	}

	// An error that isn't "no rows" ends it at once: waiting can't help.
	ctx, cancel = context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	within(t, 5*time.Second, "MeasureLag must return the INSERT's error", func() { _, err = MeasureLag(ctx, replica1, replica1) })
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		t.Errorf("MeasureLag whose INSERT fails, on a read-only server: got %v, want the INSERT's error", err)
	}
	down := downPool(t)
	within(t, 5*time.Second, "MeasureLag must return a dead replica's error", func() { _, err = MeasureLag(ctx, primary, down) })
	if err == nil || errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("MeasureLag of a replica that is down: got %v, want its connection error at once", err)
	}
}
