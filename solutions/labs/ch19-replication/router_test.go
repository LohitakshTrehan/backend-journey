package replication

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// read calls s.Read, and fails the test if it takes more than 10 seconds: maxWait is a second at most.
func read(t *testing.T, ctx context.Context, s *Session, f func(q Querier) error) (err error) {
	t.Helper()
	within(t, 10*time.Second, "Read must use the primary after maxWait, and stop when its context ends", func() { err = s.Read(ctx, f) })
	return err
}

// readNote reads one note through a session, and says which server answered and whether it found it.
func readNote(t *testing.T, ctx context.Context, s *Session, id string) (server string, found bool) {
	t.Helper()
	err := read(t, ctx, s, func(q Querier) error {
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

// serverOf reads through a session, and says which server answered.
func serverOf(t *testing.T, ctx context.Context, s *Session) string {
	t.Helper()
	var server string
	mustRead(t, read(t, ctx, s, func(q Querier) error { server = port(t, ctx, q); return nil }))
	return server
}

func TestReadsGoToReplicas(t *testing.T) {
	ctx := testContext(t)
	primaryPort, replica1Port, replica2Port := ports(t)
	// The primary is down, and maxWait is 0: a session that never wrote needs neither.
	s := NewRouter(downPool(t), []*pgxpool.Pool{replica1, replica2}, 0).Session()
	for range 10 {
		if server := serverOf(t, ctx, s); server != replica1Port {
			t.Fatalf("a session that never wrote read from port %s; want port %s, the first replica that has replayed all it needs", server, replica1Port)
		}
	}

	// While replica2 has a commit still to replay, a session that saw nothing newer keeps reading there.
	s = NewRouter(primary, []*pgxpool.Pool{replica2}, 100*time.Millisecond).Session()
	_, err := primary.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'theirs')`, newID(t))
	must(t, "INSERT", err)
	waitFor(t, "the note's WAL to reach replica2", time.Second, func() bool {
		var waiting bool
		return replica2.QueryRow(ctx, `SELECT pg_last_wal_receive_lsn() > pg_last_wal_replay_lsn()`).Scan(&waiting) == nil && waiting
	})
	for i := range 5 {
		if server := serverOf(t, ctx, s); server != replica2Port {
			t.Fatalf("read %d of a session that never wrote went to port %s; want replica2, port %s: remember only what it can have seen, the server's replay position", i, server, replica2Port)
		}
	}

	// Positions compare as numbers, all 64 bits of them.
	if at, err := ParseLSN("16/B374D848"); err != nil || at != 0x16B374D848 {
		t.Errorf("ParseLSN of 16/B374D848: got %#x, %v; want 0x16b374d848", uint64(at), err)
	}
	at, err := walPosition(ctx, replica1, `SELECT pg_last_wal_replay_lsn()::text`)
	must(t, "pg_last_wal_replay_lsn", err)
	// Compared as text, a shorter position such as 0/FFFFFF sorts after 0/1A2B3C4, and a longer one such as
	// 0/10000000 before 0/9A2B3C4. ahead is more than 16 MB past at, so replica1 can't reach it meanwhile.
	digits := func(l LSN) int { return len(fmt.Sprintf("%X", uint32(l))) }
	past := at>>32<<32 | (1<<(4*(digits(at)-1)) - 1)
	next := at + 16<<20
	ahead := next>>32<<32 + 1<<(4*digits(next))
	for _, c := range []struct {
		need LSN
		want string
	}{
		{past, replica1Port},
		{ahead, primaryPort},
		{(next>>32 + 1) << 32, primaryPort}, // such as 1/0: the first half counts too
	} {
		s = NewRouter(primary, []*pgxpool.Pool{replica1}, 20*time.Millisecond).Session()
		s.lastWrite = c.need
		if server := serverOf(t, ctx, s); server != c.want {
			t.Errorf("replica1 is at %v, and a session that needs %v read from port %s; want port %s", at, c.need, server, c.want)
		}
	}
}

func TestReadSkipsAReplicaThatIsDown(t *testing.T) {
	ctx := testContext(t)
	_, replica1Port, _ := ports(t)
	for _, c := range []struct {
		how  string
		pool *pgxpool.Pool
	}{{"down", downPool(t)}, {"hung", silentPool(t)}} {
		s := NewRouter(primary, []*pgxpool.Pool{c.pool, replica1}, time.Second).Session()
		var server string
		var err error
		start := time.Now()
		within(t, 5*time.Second, "a "+c.how+" replica must not hold up a read: give each question a time limit", func() {
			err = s.Read(ctx, func(q Querier) error { server = port(t, ctx, q); return nil })
		})
		must(t, "Read with the first replica "+c.how, err)
		if server != replica1Port {
			t.Errorf("with the first replica %s, the read went to port %s; want replica1, port %s", c.how, server, replica1Port)
		}
		if took := time.Since(start); took > time.Second {
			t.Errorf("with the first replica %s, the read took %v", c.how, took)
		}
	}

	// With no other replica, the primary answers after maxWait, however long each question takes.
	s := NewRouter(primary, []*pgxpool.Pool{silentPool(t)}, 200*time.Millisecond).Session()
	primaryPort, _, replica2Port := ports(t)
	start := time.Now()
	if server := serverOf(t, ctx, s); server != primaryPort {
		t.Errorf("with the only replica hung, the read went to port %s; want the primary, port %s", server, primaryPort)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("with the only replica hung and a maxWait of 200ms, the read took %v", took)
	}

	// A replica that comes back is used again.
	var up atomic.Bool
	cfg := replica1.Config()
	cfg.BeforeConnect = func(context.Context, *pgx.ConnConfig) error {
		if !up.Load() {
			return errors.New("down for now")
		}
		return nil
	}
	flaky, err := pgxpool.NewWithConfig(ctx, cfg)
	must(t, "pgxpool.NewWithConfig", err)
	defer func() { go flaky.Close() }()
	s = NewRouter(primary, []*pgxpool.Pool{flaky, replica2}, time.Second).Session()
	if server := serverOf(t, ctx, s); server != replica2Port {
		t.Errorf("with the first replica down, the read went to port %s; want replica2, port %s", server, replica2Port)
	}
	up.Store(true)
	if server := serverOf(t, ctx, s); server != replica1Port {
		t.Errorf("the first replica is back, and the read went to port %s; want port %s", server, replica1Port)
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
		tag, err := s.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, id)
		must(t, "Exec", err)
		if tag.RowsAffected() != 1 {
			t.Fatalf("Exec of an INSERT returned the command tag %q, want INSERT 0 1", tag)
		}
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

	// Exec returns the write's error, and an error when it can't tell the write's position: without the
	// position, the session couldn't promise to read the write.
	id := newID(t)
	var sent atomic.Int32
	counted := tracedPool(t, primary, onQueryEnd(func(sql string) {
		if strings.HasPrefix(sql, "INSERT") {
			sent.Add(1)
		}
	}))
	if _, err := NewRouter(counted, nil, 0).Session().Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, NULL)`, id); err == nil {
		t.Error("Exec of an INSERT that breaks a constraint returned no error")
	}
	if n := sent.Load(); n != 1 {
		t.Errorf("Exec sent a write that failed %d times, want once: a write that fails may have happened", n)
	}
	cut, cancel := context.WithCancel(ctx)
	defer cancel()
	traced := tracedPool(t, primary, onQueryEnd(func(sql string) {
		if strings.HasPrefix(sql, "INSERT") {
			cancel()
		}
	}))
	if _, err := NewRouter(traced, nil, 0).Session().Exec(cut, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, id); err == nil {
		t.Error("Exec returned no error, though its context ended before it could read the write's position")
	}

	// Now no replica has the next write at first: replica1 is paused, and resumes 100ms later.
	_, replica1Port, _ := ports(t)
	_, err := replica1.Exec(ctx, `SELECT pg_wal_replay_pause()`)
	must(t, "pause replica1's replay", err)
	defer replica1.Exec(context.Background(), `SELECT pg_wal_replay_resume()`)
	id = newID(t)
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
	// Only the replica that runs 2 seconds late, and a wait of 200ms. It first catches up with all that
	// was written before, so what it then holds back is this write's own commit: a position taken before
	// the commit would send the read there.
	before, err := walPosition(ctx, primary, `SELECT pg_current_wal_lsn()::text`)
	must(t, "pg_current_wal_lsn", err)
	waitFor(t, "replica2 to catch up", 5*time.Second, func() bool {
		at, err := walPosition(ctx, replica2, `SELECT pg_last_wal_replay_lsn()::text`)
		return err == nil && at >= before
	})
	var asked atomic.Int32
	traced := tracedPool(t, replica2, onQueryEnd(func(string) { asked.Add(1) }))
	must(t, "Ping", traced.Ping(ctx))
	s := NewRouter(primary, []*pgxpool.Pool{traced}, 200*time.Millisecond).Session()
	id := newID(t)
	_, err = s.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, id)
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
	if n := asked.Load(); n < 10 || n > 100 {
		t.Errorf("the read asked replica2 for its position %d times in 200ms; ask every 5ms", n)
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
	both := NewRouter(primary, []*pgxpool.Pool{replica2, replica1}, time.Second)
	s = NewRouter(primary, []*pgxpool.Pool{replica1}, time.Second).Session()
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
	mustRead(t, read(t, ctx, s, func(q Querier) error {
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
	s.r = both
	if server, found := readNote(t, ctx, s, theirs); !found {
		t.Fatalf("the next read, from port %s, didn't find N, which the read before it had found: take the position after f, not before (Hint 3)", server)
	}

	// Seeing that a note is gone counts too, though f then returns an error. replica2 has A, and another
	// user deletes it. The session reads that on replica1; replica2 still has A for 2 seconds.
	_, err = primary.Exec(ctx, `DELETE FROM notes WHERE id = $1`, mine)
	must(t, "DELETE", err)
	waitFor(t, "replica1 to lose A", time.Second, func() bool { return !hasNote(ctx, replica1, mine) })
	title := func(q Querier) error {
		return q.QueryRow(ctx, `SELECT title FROM notes WHERE id = $1`, mine).Scan(new(string))
	}
	s = NewRouter(primary, []*pgxpool.Pool{replica1}, time.Second).Session()
	if err := read(t, ctx, s, title); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("Read of a deleted note: got %v, want f's own error, pgx.ErrNoRows", err)
	}
	s.r = both
	if !hasNote(ctx, replica2, mine) {
		t.Fatal("replica2 has already lost A: the test needs it to lag by its 2s delay")
	}
	if err := read(t, ctx, s, title); err == nil {
		t.Fatal("the session read that A was deleted, and its next read found A again: remember the position even when f returns an error")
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

	// Another session of the same router needs none of that, and reads from replica2 at once.
	_, _, replica2Port := ports(t)
	if server := serverOf(t, ctx, s.r.Session()); server != replica2Port {
		t.Errorf("a new session read from port %s; want replica2, port %s: each session remembers only its own positions", server, replica2Port)
	}
	// And once replica2 has caught up, this session's reads go back to it.
	waitFor(t, "replica2 to catch up with the session", 6*time.Second, func() bool {
		at, err := walPosition(ctx, replica2, `SELECT pg_last_wal_replay_lsn()::text`)
		return err == nil && at >= max(s.lastWrite, s.lastSeen)
	})
	if server := serverOf(t, ctx, s); server != replica2Port {
		t.Errorf("replica2 has caught up, but the read went to port %s; want port %s: falling back once doesn't tie a session to the primary", server, replica2Port)
	}

	// On the primary, another user's commit with synchronous_commit off is visible before its WAL is
	// written. The position has to cover it all the same.
	late, err := pgx.ConnectConfig(ctx, primary.Config().ConnConfig)
	must(t, "pgx.ConnectConfig", err)
	defer late.Close(context.Background())
	_, err = late.Exec(ctx, `SET synchronous_commit = off`)
	must(t, "SET", err)
	theirs = newID(t) + "-async"
	_, err = late.Exec(ctx, `INSERT INTO notes (id, title) VALUES ($1, 'theirs')`, theirs)
	must(t, "INSERT", err)
	s = NewRouter(primary, nil, 0).Session()
	if _, found := readNote(t, ctx, s, theirs); !found {
		t.Fatal("the primary didn't show a committed note")
	}
	s.r = NewRouter(primary, []*pgxpool.Pool{replica2}, 200*time.Millisecond)
	if server, found := readNote(t, ctx, s, theirs); !found {
		t.Errorf("the next read, from port %s, didn't find a note the primary had shown: take pg_current_wal_insert_lsn() there", server)
	}
}

func TestReadGivesUpWithItsContext(t *testing.T) {
	s := NewRouter(primary, []*pgxpool.Pool{replica2}, 10*time.Second).Session()
	_, err := s.Exec(t.Context(), `INSERT INTO notes (id, title) VALUES ($1, 'mine')`, newID(t))
	must(t, "Exec", err)
	ctx, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
	defer cancel()
	start := time.Now()
	within(t, 5*time.Second, "Read must stop when its context ends", func() {
		err = s.Read(ctx, func(q Querier) error { return nil })
	})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("a read with a 300ms deadline, waiting for replica2: got %v, want an error matching context.DeadlineExceeded", err)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("the read took %v to give up after its 300ms deadline", took)
	}

	// Read returns f's error, runs f once, and gives its connection back all the same.
	broken := errors.New("broken")
	s = NewRouter(primary, []*pgxpool.Pool{replica1}, time.Second).Session()
	ctx, calls := testContext(t), 0
	for range 20 {
		if err := read(t, ctx, s, func(q Querier) error { calls++; return broken }); !errors.Is(err, broken) {
			t.Fatalf("f returned an error, and Read returned %v; want f's error", err)
		}
		mustRead(t, nil) // no connection kept
	}
	if calls != 20 {
		t.Errorf("20 reads ran f %d times, want 20", calls)
	}
	// When f's connection dies, Read can't tell how far the read saw, and has to say so.
	err = read(t, ctx, s, func(q Querier) error {
		q.QueryRow(ctx, `SELECT pg_terminate_backend(pg_backend_pid())`).Scan(new(bool))
		return nil
	})
	if err == nil {
		t.Error("Read returned no error, though it couldn't read the position after f")
	}
}
