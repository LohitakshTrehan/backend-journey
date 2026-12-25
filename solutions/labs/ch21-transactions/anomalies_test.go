package transactions

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// likeStress runs 20 goroutines that each like n1 25 times, with a pause between read and write that
// makes a lost update likely, while another copy of the app adds 100 more. It fails unless all 600
// likes count: a Go mutex in this process can't stop the other copy.
func likeStress(t *testing.T, like func() error) {
	t.Helper()
	ctx := reset(t)
	testHook = func(e string) {
		if e == "read" {
			time.Sleep(time.Millisecond)
		}
	}
	errs := make(chan error, 500)
	anotherCopy(t, ctx, 100, func() {
		var wg sync.WaitGroup
		for range 20 {
			wg.Go(func() {
				for range 25 {
					if err := like(); err != nil {
						errs <- err
					}
				}
			})
		}
		wg.Wait()
	})
	close(errs)
	for err := range errs {
		t.Fatalf("a like failed: %v", err)
	}
	if likes := queryInt(t, ctx, `SELECT likes FROM notes WHERE id = 'n1'`); likes != 600 {
		t.Fatalf("600 likes were sent, 500 by this test and 100 by another copy of the app, but n1 has %d: %d were lost", likes, 600-likes)
	}
	if others := queryInt(t, ctx, `SELECT sum(likes) FROM notes WHERE id <> 'n1'`); others != 0 {
		t.Fatalf("only n1 was liked, but the other notes have %d likes: change one row, WHERE id = $1", others)
	}
}

func TestLikeAtomic(t *testing.T) {
	ctx := reset(t)
	if err := LikeAtomic(ctx, db, "n1"); err != nil {
		t.Fatal(err)
	}
	if n, others := queryInt(t, ctx, `SELECT likes FROM notes WHERE id = 'n1'`), queryInt(t, ctx, `SELECT sum(likes) FROM notes WHERE id <> 'n1'`); n != 1 || others != 0 {
		t.Fatalf("one like of n1 gave n1 %d likes and the other notes %d; want 1 and 0: the UPDATE needs a WHERE", n, others)
	}
	likeStress(t, func() error { return LikeAtomic(ctx, db, "n1") })
	if err := LikeAtomic(canceled(ctx), db, "n1"); !errors.Is(err, context.Canceled) {
		t.Fatalf("with a canceled context, LikeAtomic returned %v: pass ctx to the query, and return its error", err)
	}
	if err := LikeAtomic(ctx, db, "nope"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("liking a note that doesn't exist returned %v, want pgx.ErrNoRows, as before: an UPDATE of no rows is not an error, so check RowsAffected", err)
	}
}

func TestLikeLocked(t *testing.T) {
	ctx := reset(t)
	onOneConnection(t, ctx, "LikeLocked", func(ctx context.Context) error { return LikeLocked(ctx, oneDB, "n1") })
	reset(t)
	hook, calls := pairUp("read", 200*time.Millisecond)
	testHook = hook
	errA, errB := both(func(string) error { return LikeLocked(ctx, db, "n1") }, "", "")
	if errA != nil || errB != nil {
		t.Fatalf("two likes at once failed: %v, %v", errA, errB)
	}
	if calls() != 2 {
		t.Fatalf("testHook(\"read\") ran %d times for two likes: LikeLocked must call it once, after it reads the count", calls())
	}
	if likes := queryInt(t, ctx, `SELECT likes FROM notes WHERE id = 'n1'`); likes != 2 {
		t.Fatalf("two likes, both read before either wrote, left n1 with a count of %d, want 2. The second like must wait for the first.", likes)
	}
	held, others := false, false
	testHook = func(e string) {
		if e == "read" {
			held = lockedElsewhere(t, ctx, `SELECT 1 FROM notes WHERE id = 'n1' FOR UPDATE NOWAIT`)
			others = lockedElsewhere(t, ctx, `UPDATE notes SET likes = likes WHERE id = 'n2'`)
		}
	}
	if err := LikeLocked(ctx, db, "n1"); err != nil {
		t.Fatal(err)
	}
	if !held {
		t.Fatal("after its read, LikeLocked held no lock on n1's row that another connection could see: lock it in the database, not in Go")
	}
	if others {
		t.Fatal("while LikeLocked liked n1, n2 was locked too: lock only the note you like")
	}
	if err := LikeLocked(ctx, db, "nope"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("liking a note that doesn't exist returned %v, want pgx.ErrNoRows", err)
	}
	likeStress(t, func() error { return LikeLocked(ctx, db, "n1") })
}

func TestEdit(t *testing.T) {
	ctx := reset(t)
	hook, calls := pairUp("read", 200*time.Millisecond)
	testHook = hook
	appendWord := func(w string) error {
		return Edit(ctx, db, "n1", func(body string) string { return strings.TrimSpace(body + " " + w) })
	}
	if errA, errB := both(appendWord, "alpha", "beta"); errA != nil || errB != nil {
		t.Fatalf("two edits at once failed: %v, %v", errA, errB)
	}
	if calls() < 3 {
		t.Fatalf("testHook(\"read\") ran %d times for two edits that collided: Edit must call it after each read, and the loser must read again", calls())
	}
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Go(func() {
			if err := appendWord(fmt.Sprintf("w%d", i)); err != nil {
				t.Errorf("edit w%d: %v", i, err)
			}
		})
	}
	wg.Wait()
	var body string
	var version int
	if err := db.QueryRow(ctx, `SELECT body, version FROM notes WHERE id = 'n1'`).Scan(&body, &version); err != nil {
		t.Fatal(err)
	}
	words := strings.Fields(body)
	slices.Sort(words)
	want := []string{"alpha", "beta", "w0", "w1", "w2", "w3", "w4", "w5", "w6", "w7"}
	if !slices.Equal(words, want) || version != 11 {
		t.Fatalf("after 10 edits that each add a word, the body is %q at version %d; want all 10 words, at version 11", body, version)
	}
	if others := queryInt(t, ctx, `SELECT count(*) FROM notes WHERE id <> 'n1' AND (body <> '' OR version <> 1)`); others != 0 {
		t.Fatalf("only n1 was edited, but %d other notes changed: the UPDATE needs the id and the version", others)
	}
}

func TestEditConflict(t *testing.T) {
	ctx := reset(t)
	changes := 0
	err := Edit(ctx, db, "n1", func(body string) string {
		changes++
		if db.Stat().AcquiredConns() > lost {
			t.Errorf("Edit held a connection while change ran: read, and give the connection back, before calling change")
		}
		// Someone else saves the note every time, just after Edit read it.
		short, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		if _, err := db.Exec(short, `UPDATE notes SET version = version + 1 WHERE id = 'n1'`); err != nil {
			t.Errorf("another save, while change ran, failed: %v. Edit must hold no lock while change runs: a user may take minutes", err)
		}
		return body + " mine"
	})
	if !errors.Is(err, ErrConflict) {
		t.Fatalf("every attempt lost to another save, but Edit returned %v, want ErrConflict", err)
	}
	if changes != maxAttempts {
		t.Fatalf("Edit called change %d times; it should try maxAttempts (%d) times", changes, maxAttempts)
	}
	if body := queryInt(t, ctx, `SELECT count(*) FROM notes WHERE id = 'n1' AND body LIKE '%mine%'`); body != 0 {
		t.Fatal("Edit wrote its change although the note had moved on: compare the version in the UPDATE")
	}
	if err := Edit(ctx, db, "nope", func(body string) string { return body }); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("editing a note that doesn't exist returned %v, want pgx.ErrNoRows", err)
	}
	if err := Edit(ctx, db, "n1", func(string) string { return "\x00" }); err == nil || errors.Is(err, ErrConflict) {
		t.Fatalf("Postgres refuses this body, but Edit returned %v: only an UPDATE of no rows is a conflict", err)
	}
}

func TestShiftReport(t *testing.T) {
	ctx := reset(t)
	joined := false
	testHook = func(e string) {
		if e == "counted" && !joined {
			joined = true
			// Carol goes on call between the count and the names.
			if _, err := db.Exec(ctx, `INSERT INTO on_call (shift, engineer) VALUES ($1, 'carol')`, shift); err != nil {
				t.Error(err)
			}
		}
	}
	r, err := ShiftReport(ctx, db, shift)
	if err != nil {
		t.Fatal(err)
	}
	if !joined {
		t.Fatal("ShiftReport never called testHook(\"counted\"): call it between the count and the names")
	}
	if r.Count != len(r.Names) {
		t.Fatalf("the report says %d on call, then names %v: read skew. Both queries must see one snapshot.", r.Count, r.Names)
	}
	if r.Count != 2 || !slices.Equal(r.Names, []string{"alice", "bob"}) {
		t.Fatalf("the report = %+v; it should show the shift as it was when the report began: alice and bob", r)
	}
	onOneConnection(t, ctx, "ShiftReport", func(ctx context.Context) error { _, err := ShiftReport(ctx, oneDB, shift); return err })
	r, err = ShiftReport(ctx, db, shift)
	if err != nil || r.Count != 3 || !slices.Equal(r.Names, []string{"alice", "bob", "carol"}) {
		t.Fatalf("a second report = %+v, %v; want carol too, now that she has committed", r, err)
	}
	ending, cancel := context.WithCancel(ctx)
	testHook = func(string) { cancel() }
	if _, err := ShiftReport(ending, db, shift); !errors.Is(err, context.Canceled) {
		t.Fatalf("the context ended between the count and the names, but ShiftReport returned %v", err)
	}
}

// offCallRace has alice and bob go off call at once, both reading before either writes, and checks
// that exactly one of them succeeds.
func offCallRace(t *testing.T, goOffCall func(engineer string) error) {
	t.Helper()
	ctx := reset(t)
	hook, calls := pairUp("read", 200*time.Millisecond)
	testHook = hook
	errA, errB := both(goOffCall, "alice", "bob")
	for _, err := range []error{errA, errB} {
		if err != nil && !errors.Is(err, ErrLastOnCall) {
			t.Fatalf("going off call failed with %v; the only error expected is ErrLastOnCall", err)
		}
	}
	if calls() < 2 {
		t.Fatalf("testHook(\"read\") ran %d times for two engineers: call it after the count", calls())
	}
	if (errA == nil) == (errB == nil) {
		t.Fatalf("alice got %v and bob got %v: exactly one of them should go off call, and the other get ErrLastOnCall", errA, errB)
	}
	if n := queryInt(t, ctx, `SELECT count(*) FROM on_call WHERE shift = $1 AND on_call`, shift); n != 1 {
		t.Fatalf("%d engineers are on call; there must be one: write skew", n)
	}
	if n := queryInt(t, ctx, `SELECT count(*) FROM on_call WHERE shift <> $1 AND on_call`, shift); n != 2 {
		t.Fatalf("%d engineers are on call for the other shift; there must still be two: change only this shift", n)
	}

	// With carol on call too, both may go: the one that waited, or was aborted, must count again.
	reset(t)
	if _, err := db.Exec(ctx, `INSERT INTO on_call (shift, engineer) VALUES ($1, 'carol')`, shift); err != nil {
		t.Fatal(err)
	}
	testHook, _ = pairUp("read", 200*time.Millisecond)
	if errA, errB := both(goOffCall, "alice", "bob"); errA != nil || errB != nil {
		t.Fatalf("with carol on call too, alice got %v and bob got %v: both may go off call, because carol stays", errA, errB)
	}
}

func TestOffCallSerializable(t *testing.T) {
	ctx := reset(t)
	onOneConnection(t, ctx, "GoOffCallSerializable", func(ctx context.Context) error { return GoOffCallSerializable(ctx, oneDB, shift, "alice") })
	offCallRace(t, func(e string) error { return GoOffCallSerializable(ctx, db, shift, e) })

	reset(t)
	tracked := 0
	testHook = func(e string) {
		if e == "read" {
			tracked = queryInt(t, ctx, `SELECT count(*) FROM pg_locks WHERE mode = 'SIReadLock' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`)
		}
	}
	if err := GoOffCallSerializable(ctx, db, shift, "alice"); err != nil {
		t.Fatal(err)
	}
	if tracked == 0 {
		t.Fatal("after the count, Postgres had recorded no read (SIReadLock in pg_locks): run the count in a transaction at Serializable")
	}
}

func TestOffCallLocked(t *testing.T) {
	ctx := reset(t)
	onOneConnection(t, ctx, "GoOffCallLocked", func(ctx context.Context) error { return GoOffCallLocked(ctx, oneDB, shift, "alice") })
	offCallRace(t, func(e string) error { return GoOffCallLocked(ctx, db, shift, e) })

	reset(t)
	held, others := false, false
	testHook = func(e string) {
		if e == "read" {
			held = lockedElsewhere(t, ctx, `SELECT 1 FROM on_call WHERE shift = $1 AND engineer = 'bob' FOR UPDATE NOWAIT`, shift)
			others = lockedElsewhere(t, ctx, `UPDATE on_call SET on_call = on_call WHERE shift <> $1`, shift)
		}
	}
	if err := GoOffCallLocked(ctx, db, shift, "alice"); err != nil {
		t.Fatal(err)
	}
	if !held {
		t.Fatal("while Alice went off call, Bob's on-call row wasn't locked where another connection could see it: lock every on-call row of the shift in the database")
	}
	if others {
		t.Fatal("while Alice went off call for one shift, another shift's rows were locked too: lock only this shift's")
	}

	// The order in which it locks the rows mustn't depend on the order in which they lie in the table.
	var aliceFirst [2]bool
	for i, order := range []string{"engineer", "engineer DESC"} {
		reset(t)
		testHook = func(string) {}
		if _, err := db.Exec(ctx, `CREATE TEMP TABLE o ON COMMIT DROP AS SELECT * FROM on_call; TRUNCATE on_call; INSERT INTO on_call SELECT * FROM o ORDER BY `+order); err != nil {
			t.Fatal(err)
		}
		aliceFirst[i] = locksWhileWaiting(t, ctx, `SELECT 1 FROM on_call WHERE shift = '2027-01-04' AND engineer = 'bob' FOR UPDATE`,
			`SELECT 1 FROM on_call WHERE shift = '2027-01-04' AND engineer = 'alice' FOR UPDATE NOWAIT`,
			func() error { return GoOffCallLocked(ctx, oneDB, shift, "alice") })
	}
	if aliceFirst[0] != aliceFirst[1] {
		t.Fatal("GoOffCallLocked locked alice's row and bob's in the order they lie in the table, which changes: add ORDER BY, or two transactions can deadlock")
	}
}

// pinRace pins two notes for a user at once, both counting before either inserts, and checks that
// exactly one succeeds and the user ends with limit pins.
func pinRace(t *testing.T, ctx context.Context, user string, limit int) {
	t.Helper()
	hook, calls := pairUp("read", 200*time.Millisecond)
	testHook = hook
	defer func() { testHook = func(string) {} }()
	errA, errB := both(func(n string) error { return Pin(ctx, db, user, n) }, "p8", "p9")
	if calls() < 2 {
		t.Fatalf("testHook(\"read\") ran %d times for two pins: call it after the count", calls())
	}
	if pins := queryInt(t, ctx, `SELECT count(*) FROM pins WHERE user_id = $1`, user); pins != limit {
		t.Fatalf("two pins at once for %s (errors %v and %v) left %d pinned; the limit is %d", user, errA, errB, pins, limit)
	}
	if (errA == nil) == (errB == nil) || (!errors.Is(errA, ErrTooManyPins) && !errors.Is(errB, ErrTooManyPins)) {
		t.Fatalf("pins for %s got %v and %v: exactly one should succeed, and the other get ErrTooManyPins", user, errA, errB)
	}
}

func TestPinLimit(t *testing.T) {
	ctx := reset(t)
	onOneConnection(t, ctx, "Pin", func(ctx context.Context) error { return Pin(ctx, oneDB, "u1", "p1") })
	reset(t)
	// u1 is on the free plan, with nothing pinned yet: there is no pin to lock.
	pinRace(t, ctx, "u1", 1)
	// u2 is on the paid plan, with two pinned.
	for _, n := range []string{"p1", "p2"} {
		if err := Pin(ctx, db, "u2", n); err != nil {
			t.Fatalf("Pin(u2, %s): %v", n, err)
		}
	}
	pinRace(t, ctx, "u2", 3)

	// The lock must be in the database, where another copy of the app would meet it too.
	held, others := false, false
	testHook = func(e string) {
		if e == "read" {
			held = lockedElsewhere(t, ctx, `SELECT 1 FROM users WHERE id = 'u2' FOR UPDATE NOWAIT`)
			others = lockedElsewhere(t, ctx, `UPDATE users SET name = name WHERE id = 'u1'`)
		}
	}
	if err := Pin(ctx, db, "u2", "p10"); !errors.Is(err, ErrTooManyPins) {
		t.Fatalf("a fourth pin for u2 returned %v, want ErrTooManyPins", err)
	}
	testHook = func(string) {}
	if !held {
		t.Fatal("while Pin counted, u2's row wasn't locked where another connection could see it: lock the user's row in the database")
	}
	if others {
		t.Fatal("while Pin counted u2's pins, u1's row was locked too: lock only this user's row, or every user waits for every other")
	}
	if err := Pin(ctx, db, "nobody", "p1"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("a pin for a user who doesn't exist returned %v, want pgx.ErrNoRows", err)
	}
	if _, err := db.Exec(ctx, `DELETE FROM pins WHERE user_id = 'u2' AND note_id <> 'p1'`); err != nil {
		t.Fatal(err)
	}
	var pgErr *pgconn.PgError
	if err := Pin(ctx, db, "u2", "p1"); !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		t.Fatalf("pinning p1 again, with room left, returned %v, want Postgres's 23505 (a duplicate key)", err)
	}

	// Ten at once for u2, from none pinned: exactly three succeed.
	reset(t)
	var wg sync.WaitGroup
	var mu sync.Mutex
	ok := 0
	for i := range 10 {
		wg.Go(func() {
			err := Pin(ctx, db, "u2", fmt.Sprintf("p%d", i+1))
			mu.Lock()
			defer mu.Unlock()
			switch {
			case err == nil:
				ok++
			case !errors.Is(err, ErrTooManyPins):
				t.Errorf("Pin: %v", err)
			}
		})
	}
	wg.Wait()
	if pins := queryInt(t, ctx, `SELECT count(*) FROM pins WHERE user_id = 'u2'`); pins != 3 || ok != 3 {
		t.Fatalf("ten pins at once for u2: %d succeeded and %d notes are pinned; want 3 and 3", ok, pins)
	}
}

func TestSwap(t *testing.T) {
	ctx := reset(t)
	onOneConnection(t, ctx, "Swap", func(ctx context.Context) error { return Swap(ctx, oneDB, "n1", "n2") })
	reset(t)
	hook, calls := pairUp("first", 200*time.Millisecond)
	testHook = hook
	start := time.Now()
	errA, errB := both(func(order string) error {
		if order == "ab" {
			return Swap(ctx, db, "n1", "n2")
		}
		return Swap(ctx, db, "n2", "n1")
	}, "ab", "ba")
	took := time.Since(start)
	if errA != nil || errB != nil {
		t.Fatalf("Swap(n1, n2) and Swap(n2, n1) at once failed: %v, %v", errA, errB)
	}
	if calls() < 2 {
		t.Fatalf("testHook(\"first\") ran %d times for two swaps: call it between the two updates", calls())
	}
	if took > 800*time.Millisecond {
		t.Fatalf("two swaps took %v: Postgres found a deadlock after deadlock_timeout (1 s), and a retry hid it. Lock the rows in a fixed order instead.", took.Round(time.Millisecond))
	}
	if p1, p2 := queryInt(t, ctx, `SELECT position FROM notes WHERE id = 'n1'`), queryInt(t, ctx, `SELECT position FROM notes WHERE id = 'n2'`); p1 != 1 || p2 != 2 {
		t.Fatalf("after two swaps of n1 and n2, they're at %d and %d; swapping twice should put them back at 1 and 2", p1, p2)
	}

	others := false
	testHook = func(e string) {
		others = lockedElsewhere(t, ctx, `UPDATE notes SET likes = likes WHERE id = 'n3'`)
	}
	if err := Swap(ctx, db, "n1", "n2"); err != nil {
		t.Fatal(err)
	}
	if others {
		t.Fatal("while Swap swapped n1 and n2, n3 was locked too: lock only the two notes")
	}
	testHook = func(string) {}
	if err := Swap(ctx, db, "n1", "nope"); err == nil {
		t.Fatal("Swap(n1, nope) returned nil, but there is no such note: count the rows you locked")
	}
	if p1 := queryInt(t, ctx, `SELECT position FROM notes WHERE id = 'n1'`); p1 != 2 {
		t.Fatalf("a swap with a note that doesn't exist moved n1 to %d; it should leave it at 2", p1)
	}

	// The order in which it locks the rows mustn't depend on the order in which they lie in the table.
	var n1First [2]bool
	for i, order := range []string{"id", "id DESC"} {
		reset(t)
		testHook = func(string) {}
		if _, err := db.Exec(ctx, `CREATE TEMP TABLE o ON COMMIT DROP AS SELECT * FROM notes; TRUNCATE notes, pins; INSERT INTO notes SELECT * FROM o ORDER BY `+order); err != nil {
			t.Fatal(err)
		}
		n1First[i] = locksWhileWaiting(t, ctx, `SELECT 1 FROM notes WHERE id = 'n2' FOR UPDATE`, `SELECT 1 FROM notes WHERE id = 'n1' FOR UPDATE NOWAIT`,
			func() error { return Swap(ctx, oneDB, "n1", "n2") })
	}
	if n1First[0] != n1First[1] {
		t.Fatal("Swap locked n1 and n2 in the order they lie in the table, which every update changes: add ORDER BY, or two swaps can deadlock")
	}

	// Many swaps at once, in random orders: the positions must stay 1 to 4, each used once.
	reset(t)
	testHook = func(string) {}
	ids := []string{"n1", "n2", "n3", "n4"}
	var wg sync.WaitGroup
	for range 40 {
		wg.Go(func() {
			p := rand.Perm(4)
			if err := Swap(ctx, db, ids[p[0]], ids[p[1]]); err != nil {
				t.Errorf("Swap: %v", err)
			}
		})
	}
	wg.Wait()
	rows, _ := db.Query(ctx, `SELECT position FROM notes WHERE id = ANY($1) ORDER BY position`, ids)
	var got []int
	var p int
	for rows.Next() {
		if err := rows.Scan(&p); err != nil {
			t.Fatal(err)
		}
		got = append(got, p)
	}
	if !slices.Equal(got, []int{1, 2, 3, 4}) {
		t.Fatalf("after 40 swaps at once, the positions are %v; each of 1 to 4 should be used once", got)
	}
}
