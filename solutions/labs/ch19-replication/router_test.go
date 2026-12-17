package replication

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// readNote reads one note through a session, and says which server answered and whether it found it.
func readNote(t *testing.T, ctx context.Context, s *Session, id string) (server string, found bool) {
	t.Helper()
	err := s.Read(ctx, func(q Querier) error {
		server = port(t, ctx, q)
		var title string
		err := q.QueryRow(ctx, `SELECT title FROM notes WHERE id = $1`, id).Scan(&title)
		found = err == nil
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	})
	mustRead(t, err)
	return server, found
}

func TestReadsGoToReplicas(t *testing.T) {
	ctx := testContext(t)
	primaryPort, _, _ := ports(t)
	s := NewRouter(primary, []*pgxpool.Pool{replica1, replica2}, time.Second).Session()
	for range 10 {
		var server string
		mustRead(t, s.Read(ctx, func(q Querier) error { server = port(t, ctx, q); return nil }))
		if server == primaryPort {
			t.Fatal("a session that never wrote read from the primary: its reads belong on the replicas")
		}
	}
}

func TestReadSkipsAReplicaThatIsDown(t *testing.T) {
	ctx := testContext(t)
	_, replica1Port, _ := ports(t)
	down, err := pgxpool.New(ctx, "postgres://postgres@127.0.0.1:1/postgres?connect_timeout=1")
	must(t, "pgxpool.New", err)
	defer down.Close()
	s := NewRouter(primary, []*pgxpool.Pool{down, replica1}, time.Second).Session()
	var server string
	must(t, "Read with the first replica down", s.Read(ctx, func(q Querier) error { server = port(t, ctx, q); return nil }))
	if server != replica1Port {
		t.Errorf("with the first replica down, the read went to port %s; want replica1, port %s", server, replica1Port)
	}
}

func TestReadYourWrites(t *testing.T) {
	ctx := testContext(t)
	primaryPort, _, _ := ports(t)
	s := NewRouter(primary, []*pgxpool.Pool{replica2, replica1}, time.Second).Session()
	onPrimary := 0
	start := time.Now()
	for i := range 20 {
		id := newID(t)
		_, err := s.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, id)
		must(t, "Exec", err)
		server, found := readNote(t, ctx, s, id)
		if !found {
			t.Fatalf("write %d: the session wrote note %s, then read from port %s and didn't find it", i, id, server)
		}
		if server == primaryPort {
			onPrimary++
		}
	}
	if onPrimary > 2 {
		t.Errorf("%d of 20 reads went to the primary, though replica1 catches up in milliseconds: use a replica that has replayed the write", onPrimary)
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Errorf("20 writes and reads took %v, though replica1 catches up in milliseconds: while no replica has caught up, check again every few milliseconds, not once after maxWait", took)
	}

	// Now no replica has the next write at first: replica1 is paused, and resumes 100ms later.
	_, replica1Port, _ := ports(t)
	_, err := replica1.Exec(ctx, `SELECT pg_wal_replay_pause()`)
	must(t, "pause replica1's replay", err)
	defer replica1.Exec(context.Background(), `SELECT pg_wal_replay_resume()`)
	id := newID(t)
	_, err = s.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, id)
	must(t, "Exec", err)
	go func() {
		time.Sleep(100 * time.Millisecond)
		replica1.Exec(context.Background(), `SELECT pg_wal_replay_resume()`)
	}()
	start = time.Now()
	server, found := readNote(t, ctx, s, id)
	took := time.Since(start)
	if !found || server != replica1Port {
		t.Errorf("with replica1 paused for 100ms, the read went to port %s and found the note: %v; want replica1, port %s, once it caught up", server, found, replica1Port)
	}
	if took > 600*time.Millisecond {
		t.Errorf("replica1 caught up 100ms after the write, but the read took %v: check again every few milliseconds, not once after maxWait", took)
	}
}

func TestReadYourWritesFallsBackToPrimary(t *testing.T) {
	ctx := testContext(t)
	primaryPort, _, _ := ports(t)
	// Only the replica that runs 2 seconds late, and a wait of 200ms.
	s := NewRouter(primary, []*pgxpool.Pool{replica2}, 200*time.Millisecond).Session()
	id := newID(t)
	_, err := s.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, id)
	must(t, "Exec", err)
	start := time.Now()
	server, found := readNote(t, ctx, s, id)
	took := time.Since(start)
	if !found {
		t.Fatalf("the session wrote note %s, then read from port %s and didn't find it", id, server)
	}
	if server != primaryPort {
		t.Errorf("the read went to port %s; with no replica caught up after maxWait, it belongs on the primary, port %s", server, primaryPort)
	}
	if took < 150*time.Millisecond || took > 1500*time.Millisecond {
		t.Errorf("the read took %v; it should wait about maxWait, 200ms, for replica2, then use the primary", took)
	}
}

func TestMonotonicReads(t *testing.T) {
	ctx := testContext(t)
	s := NewRouter(primary, []*pgxpool.Pool{replica2, replica1}, time.Second).Session()
	// The session writes A. A second later, another user writes N. replica2 runs 2 seconds late, so
	// for about a second it will have A and not N.
	mine, theirs := newID(t)+"-A", newID(t)+"-N"
	_, err := s.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, mine)
	must(t, "Exec", err)
	time.Sleep(time.Second)
	_, err = primary.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'theirs')`, theirs)
	must(t, "INSERT", err)
	waitFor(t, "replica1 to have N", time.Second, func() bool { return hasNote(ctx, replica1, theirs) })

	if server, found := readNote(t, ctx, s, theirs); !found {
		t.Fatalf("the first read, from port %s, didn't find N, though replica1 has it and replica2 hasn't caught up with the session's own write", server)
	}
	waitFor(t, "replica2 to have A", 4*time.Second, func() bool { return hasNote(ctx, replica2, mine) })
	if hasNote(ctx, replica2, theirs) {
		t.Fatal("replica2 already has N: the test needs it to lag by its 2s delay")
	}
	// replica2 now has everything the session wrote, but not N, which the session has already seen.
	for i := range 10 {
		if server, found := readNote(t, ctx, s, theirs); !found {
			t.Fatalf("read %d, from port %s, didn't find N, which an earlier read had found: time went backwards", i, server)
		}
		time.Sleep(20 * time.Millisecond)
	}

	// Again, but replica1 replays N while the read runs: it is paused when the read picks it, and
	// resumed inside f. Only a position taken after f covers N.
	s = NewRouter(primary, []*pgxpool.Pool{replica2, replica1}, time.Second).Session()
	mine, theirs = newID(t)+"-A", newID(t)+"-N"
	_, err = s.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, mine)
	must(t, "Exec", err)
	waitFor(t, "replica1 to have A", time.Second, func() bool { return hasNote(ctx, replica1, mine) })
	_, err = replica1.Exec(ctx, `SELECT pg_wal_replay_pause()`)
	must(t, "pause replica1's replay", err)
	defer replica1.Exec(context.Background(), `SELECT pg_wal_replay_resume()`)
	time.Sleep(time.Second)
	_, err = primary.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'theirs')`, theirs)
	must(t, "INSERT", err)
	found := false
	mustRead(t, s.Read(ctx, func(q Querier) error {
		var one int
		if err := q.QueryRow(ctx, `SELECT 1 FROM pg_wal_replay_resume()`).Scan(&one); err != nil {
			return fmt.Errorf("resuming replica1, which the read should have picked: %w", err)
		}
		for range 100 {
			var n int
			if err := q.QueryRow(ctx, `SELECT count(*) FROM notes WHERE id = $1`, theirs).Scan(&n); err != nil {
				return err
			}
			if found = n == 1; found {
				return nil
			}
			time.Sleep(10 * time.Millisecond)
		}
		return nil
	}))
	if !found {
		t.Fatal("replica1 didn't show N within a second of resuming its replay")
	}
	waitFor(t, "replica2 to have A", 4*time.Second, func() bool { return hasNote(ctx, replica2, mine) })
	if hasNote(ctx, replica2, theirs) {
		t.Fatal("replica2 already has N: the test needs it to lag by its 2s delay")
	}
	if server, found := readNote(t, ctx, s, theirs); !found {
		t.Fatalf("the next read, from port %s, didn't find N, which the read before it had found: take the position after f, not before (Hint 3)", server)
	}
}

func TestMonotonicReadsAfterThePrimary(t *testing.T) {
	ctx := testContext(t)
	primaryPort, _, _ := ports(t)
	s := NewRouter(primary, []*pgxpool.Pool{replica2}, 200*time.Millisecond).Session()
	// As in TestMonotonicReads, but the only replica is replica2, so the first read falls back to the
	// primary. What the session saw there counts too.
	mine, theirs := newID(t)+"-A", newID(t)+"-N"
	_, err := s.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, mine)
	must(t, "Exec", err)
	time.Sleep(time.Second)
	_, err = primary.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'theirs')`, theirs)
	must(t, "INSERT", err)
	if server, found := readNote(t, ctx, s, theirs); !found || server != primaryPort {
		t.Fatalf("the first read went to port %s and found N: %v; want the primary, port %s, after maxWait", server, found, primaryPort)
	}
	waitFor(t, "replica2 to have A", 4*time.Second, func() bool { return hasNote(ctx, replica2, mine) })
	if hasNote(ctx, replica2, theirs) {
		t.Fatal("replica2 already has N: the test needs it to lag by its 2s delay")
	}
	if server, found := readNote(t, ctx, s, theirs); !found {
		t.Fatalf("the second read, from port %s, didn't find N, which the first read had found on the primary: time went backwards", server)
	}
}

func TestReadGivesUpWithItsContext(t *testing.T) {
	s := NewRouter(primary, []*pgxpool.Pool{replica2}, 10*time.Second).Session()
	_, err := s.Exec(t.Context(), `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, newID(t))
	must(t, "Exec", err)
	ctx, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
	defer cancel()
	start := time.Now()
	err = s.Read(ctx, func(q Querier) error { return nil })
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("a read with a 300ms deadline, waiting for replica2: got %v, want an error matching context.DeadlineExceeded", err)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("the read took %v to give up after its 300ms deadline", took)
	}
}
