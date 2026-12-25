package partitioning

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// ring returns a ring of 64 virtual nodes per shard over the given shards.
func ring(shards ...string) *Ring {
	r := NewRing(64)
	for _, s := range shards {
		r.Add(s)
	}
	return r
}

func TestClusterPutGet(t *testing.T) {
	emptyShards(t)
	ctx := testCtx(t)
	route := ring("s0", "s1", "s2")
	c := NewCluster(pools, route)
	notes := sampleNotes(120)
	putAll(t, ctx, c, notes)
	checkPlacement(t, ctx, route, notes)
	for _, s := range []string{"s0", "s1", "s2"} {
		if len(rowsOn(t, ctx, s, "SELECT id FROM notes")) == 0 {
			t.Fatalf("shard %s holds no notes: the ring should spread 120 notes over all three", s)
		}
	}
	for _, n := range notes {
		got, err := c.Get(ctx, n.ID)
		if err != nil {
			t.Fatalf("Get(%s): %v", n.ID, err)
		}
		if got.Body != n.Body || !slices.Equal(got.Tags, normalizeForTest(n.Tags)) {
			t.Fatalf("Get(%s) = %+v, want body %q and tags %v (sorted, no duplicates)", n.ID, got, n.Body, normalizeForTest(n.Tags))
		}
	}
	queries.reset()
	if _, err := c.Get(ctx, "note-007"); err != nil {
		t.Fatal(err)
	}
	if got, want := queries.touched(), []string{route.Owner("note-007")}; !slices.Equal(got, want) {
		t.Fatalf("Get(note-007) asked shards %v; it should ask only the shard that owns the note, %v", got, want)
	}
	queries.reset()
	if err := c.Put(ctx, Note{ID: "note-007", Body: "edited", Tags: []string{"go"}}); err != nil {
		t.Fatal(err)
	}
	if home := route.Owner("note-007"); !queries.sent(home, "begin") || !queries.sent(home, "commit") {
		t.Fatalf("Put(note-007) sent no BEGIN and COMMIT to its shard, %s: write the note and its local index rows in one transaction", home)
	}
	if _, err := c.Get(ctx, "note-999"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Get of a missing note returned %v, want ErrNotFound", err)
	}
}

func TestByTagLocal(t *testing.T) {
	emptyShards(t)
	ctx := testCtx(t)
	c := NewCluster(pools, ring("s0", "s1", "s2"))
	notes := sampleNotes(120)
	putAll(t, ctx, c, notes)
	want := expectedByTag(notes)
	for _, tag := range tagNames {
		queries.reset()
		got, err := c.ByTagLocal(ctx, tag)
		if err != nil {
			t.Fatalf("ByTagLocal(%q): %v", tag, err)
		}
		if !slices.Equal(got, want[tag]) {
			t.Fatalf("ByTagLocal(%q) = %s, want %s", tag, short(got), short(want[tag]))
		}
		if shards := queries.touched(); !slices.Equal(shards, []string{"s0", "s1", "s2", "s3"}) {
			t.Fatalf("ByTagLocal(%q) asked shards %v; a local index has to ask every shard", tag, shards)
		}
	}
	// With the global index emptied, the local index must still answer.
	for _, s := range shardNames {
		if _, err := pools[s].Exec(ctx, "DELETE FROM global_tags"); err != nil {
			t.Fatal(err)
		}
	}
	got, err := c.ByTagLocal(ctx, "go")
	if err != nil || !slices.Equal(got, want["go"]) {
		t.Fatalf("with global_tags emptied, ByTagLocal(\"go\") = %s, %v; it should read local_tags", short(got), err)
	}

	// Hold each shard's query until all four have been sent: only a ByTagLocal that asks them at the
	// same time gets that far.
	m := &meeting{n: 4, all: make(chan struct{})}
	meetAt.Store(m)
	_, err = c.ByTagLocal(ctx, "go")
	meetAt.Store(nil)
	if err != nil || m.late.Load() {
		t.Fatalf("ByTagLocal asked the shards one after another (error: %v): start one goroutine per shard, so the slowest shard sets the time, not the sum of all", err)
	}

	// s0 fails, and s3 answers only after that: ByTagLocal must still return s0's error.
	show := hide(t, "s0", "local_tags", "note_id")
	slow, err := pools["s3"].Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer slow.Rollback(context.Background())
	if _, err := slow.Exec(ctx, "LOCK TABLE local_tags"); err != nil {
		t.Fatal(err)
	}
	failed := make(chan error, 1)
	go func() {
		_, err := c.ByTagLocal(ctx, "go")
		failed <- err
	}()
	time.Sleep(200 * time.Millisecond)
	slow.Rollback(ctx)
	if err := <-failed; err == nil {
		t.Fatal("s0 failed and the other shards answered, and ByTagLocal returned no error: its list is missing s0's notes, so the caller must be told")
	}
	show()
}

func TestByTagGlobal(t *testing.T) {
	emptyShards(t)
	ctx := testCtx(t)
	route := ring("s0", "s1", "s2")
	c := NewCluster(pools, route)
	notes := sampleNotes(120)
	slices.Reverse(notes) // stored newest first, so the index's insertion order isn't sorted
	putAll(t, ctx, c, notes)
	want := expectedByTag(notes)
	for _, tag := range tagNames {
		queries.reset()
		got, err := c.ByTagGlobal(ctx, tag)
		if err != nil {
			t.Fatalf("ByTagGlobal(%q): %v", tag, err)
		}
		if !slices.Equal(got, want[tag]) {
			t.Fatalf("ByTagGlobal(%q) = %s, want %s", tag, short(got), short(want[tag]))
		}
		if shards, owner := queries.touched(), route.Owner(tagKey(tag)); !slices.Equal(shards, []string{owner}) {
			t.Fatalf("ByTagGlobal(%q) asked shards %v; a global index asks only the tag's shard, %s", tag, shards, owner)
		}
	}
	// With the local indexes emptied, the global index must still answer.
	for _, s := range shardNames {
		if _, err := pools[s].Exec(ctx, "DELETE FROM local_tags"); err != nil {
			t.Fatal(err)
		}
	}
	got, err := c.ByTagGlobal(ctx, "sql")
	if err != nil || !slices.Equal(got, want["sql"]) {
		t.Fatalf("with local_tags emptied, ByTagGlobal(\"sql\") = %s, %v; it should read global_tags", short(got), err)
	}
	if got, err := c.ByTagLocal(ctx, "sql"); err != nil || len(got) > 0 {
		t.Fatalf("with local_tags emptied, ByTagLocal(\"sql\") = %s, %v; it should read local_tags, not every note", short(got), err)
	}
}

func TestRetag(t *testing.T) {
	emptyShards(t)
	ctx := testCtx(t)
	route := ring("s0", "s1", "s2")
	c := NewCluster(pools, route)
	var notes []Note
	for _, id := range []string{"note-001", "note-002", "note-003", "note-004", "note-005", "note-006"} {
		notes = append(notes, Note{ID: id, Body: "v1", Tags: []string{"go", "sql"}})
	}
	putAll(t, ctx, c, notes)
	putAll(t, ctx, c, []Note{{ID: "note-100", Body: "keeps go", Tags: []string{"go"}}})
	putAll(t, ctx, c, []Note{{ID: "note-200", Body: "v1", Tags: []string{"docker", "k8s"}}})
	for i := range notes {
		notes[i] = Note{ID: notes[i].ID, Body: "v2", Tags: []string{"redis", "sql"}}
	}
	putAll(t, ctx, c, notes)
	notes = append(notes, Note{ID: "note-100", Body: "keeps go", Tags: []string{"go"}})
	notes = append(notes, Note{ID: "note-200", Body: "no tags left"})
	putAll(t, ctx, c, notes[len(notes)-1:])
	got, err := c.Get(ctx, "note-001")
	if err != nil || got.Body != "v2" || !slices.Equal(got.Tags, []string{"redis", "sql"}) {
		t.Fatalf("after a second Put, Get(note-001) = %+v, %v; want body v2 and tags [redis sql]", got, err)
	}
	checkPlacement(t, ctx, route, notes)
	checkQueries(t, ctx, c, expectedByTag(notes))
}

func TestRebalance(t *testing.T) {
	slots3 := NewSlots(256, "s0", "s1", "s2")
	slots4 := slots3.Clone()
	slots4.Add("s3")
	cases := []struct {
		name          string
		before, after Partitioner
		min, max      float64
	}{
		{"ring", ring("s0", "s1", "s2"), ring("s0", "s1", "s2", "s3"), 0.15, 0.35},
		{"slots", slots3, slots4, 0.15, 0.35},
		{"mod N", ModN{"s0", "s1", "s2"}, ModN{"s0", "s1", "s2", "s3"}, 0.6, 0.9},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			emptyShards(t)
			ctx := testCtx(t)
			c := NewCluster(pools, tc.before)
			notes := sampleNotes(300)
			putAll(t, ctx, c, notes)
			want := 0
			for _, n := range notes {
				if tc.before.Owner(n.ID) != tc.after.Owner(n.ID) {
					want++
				}
			}
			moved, err := c.Rebalance(ctx, tc.after)
			if err != nil {
				t.Fatalf("Rebalance: %v", err)
			}
			if moved != want {
				t.Fatalf("Rebalance reported %d notes moved, but %d notes changed owner", moved, want)
			}
			frac := float64(moved) / float64(len(notes))
			t.Logf("adding a fourth shard moved %d of %d notes (%.2f)", moved, len(notes), frac)
			if frac < tc.min || frac > tc.max {
				t.Fatalf("adding a fourth shard moved %.2f of the notes, want %.2f to %.2f", frac, tc.min, tc.max)
			}
			checkPlacement(t, ctx, tc.after, notes)
			checkNotes(t, ctx, c, notes, "after Rebalance")
			checkQueries(t, ctx, c, expectedByTag(notes))
			again, err := c.Rebalance(ctx, tc.after)
			if err != nil || again != 0 {
				t.Fatalf("a second Rebalance to the same partitioner moved %d notes (err %v); it should move none", again, err)
			}
		})
	}
	t.Run("reads go on", testReadsDuringRebalance)
}

// Reads go on while Rebalance runs: one during the copying gets its answer at once, and one that began
// before the switch still finds its note.
func testReadsDuringRebalance(t *testing.T) {
	emptyShards(t)
	ctx := testCtx(t)
	before, after := ring("s0", "s1", "s2"), ring("s0", "s1", "s2", "s3")
	c := NewCluster(pools, before)
	notes := sampleNotes(100)
	putAll(t, ctx, c, notes)
	id, tag := "", "" // a note and a tag that move
	for _, n := range notes {
		if before.Owner(n.ID) != after.Owner(n.ID) {
			id = n.ID
		}
	}
	for _, name := range tagNames {
		if before.Owner(tagKey(name)) != after.Owner(tagKey(name)) {
			tag = name
		}
	}
	if id == "" || tag == "" {
		t.Fatal("no note or no tag moves when s3 joins the ring: get the TestRing tests passing first")
	}

	copying, reading := newGate(tag), &gate{note: id, reached: make(chan struct{}), open: make(chan struct{})}
	t.Cleanup(func() { pauseAt.Store(nil) })
	letCopy, letRead := sync.OnceFunc(func() { close(copying.open) }), sync.OnceFunc(func() { close(reading.open) })
	defer letCopy()
	defer letRead()
	rebalanced, got := make(chan error, 1), make(chan error, 2)
	get := func() {
		_, err := c.Get(ctx, id)
		got <- err
	}
	pauseAt.Store(copying)
	go func() {
		_, err := c.Rebalance(ctx, after)
		rebalanced <- err
	}()
	select {
	case <-copying.reached:
	case err := <-rebalanced:
		t.Fatalf("Rebalance returned %v without copying the global index rows for %q, whose shard changes", err, tag)
	}
	go get()
	select {
	case err := <-got:
		if err != nil {
			t.Fatalf("Get(%s), while Rebalance was copying: %v", id, err)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("Get(%s) waited while Rebalance was copying: hold c.mu only while you change c.route, so reads go on until then", id)
	}

	// This Get has asked the old route, and is about to query that shard, when Rebalance gets to the switch.
	pauseAt.Store(reading)
	go get()
	<-reading.reached
	letCopy()
	var err error
	for finished := false; !finished; {
		select {
		case err = <-rebalanced:
			rebalanced <- err
			finished = true
		case <-time.After(5 * time.Millisecond):
			if finished = !c.mu.TryRLock(); !finished { // it fails once Rebalance waits for c.mu
				c.mu.RUnlock()
			}
		}
	}
	letRead()
	if err := <-got; err != nil {
		t.Fatalf("Get(%s) began before the switch, and answered %v after it: its shard's copy was already deleted. "+
			"Hold c.mu (Lock) while you change c.route: it waits for the reads that still use the old route.", id, err)
	}
	if err := <-rebalanced; err != nil {
		t.Fatalf("Rebalance: %v", err)
	}
	checkNotes(t, ctx, c, notes, "after Rebalance")
}

// A Rebalance can fail at any point. Wherever it does, every note must still be found, both indexes
// must stay right, also after Puts, and another Rebalance must finish the job, or undo it.
func TestRebalanceFailure(t *testing.T) {
	before, after := ring("s0", "s1", "s2"), ring("s0", "s1", "s2", "s3")
	notes := sampleNotes(100)
	first, last := "", "" // of the notes that move from s2 to s3
	for _, n := range notes {
		if before.Owner(n.ID) == "s2" && after.Owner(n.ID) == "s3" {
			if first == "" {
				first = n.ID
			}
			last = n.ID
		}
	}
	tag := "" // a tag whose index rows move to s3
	for _, name := range tagNames {
		if after.Owner(tagKey(name)) == "s3" {
			tag = name
		}
	}
	if first == last || tag == "" {
		t.Fatal("fewer than two notes move from s2 to s3 when s3 joins the ring, or no tag does: get the TestRing tests passing first")
	}
	cases := []struct{ name, shard, op, table, column, value string }{
		{"copying a note", "s3", "INSERT", "notes", "id", last},
		{"copying an index row", "s3", "INSERT", "global_tags", "tag", tag},
		{"deleting a note", "s2", "DELETE", "notes", "id", last},
		{"deleting an index row", before.Owner(tagKey(tag)), "DELETE", "global_tags", "tag", tag},
	}
	for _, tc := range cases {
		for _, next := range []struct {
			name  string
			route Partitioner
		}{{"again", after}, {"back", before}} {
			t.Run(tc.name+", then "+next.name, func(t *testing.T) {
				emptyShards(t)
				ctx := testCtx(t)
				c := NewCluster(pools, before)
				notes := slices.Clone(notes)
				putAll(t, ctx, c, notes)
				lift := refuse(t, tc.shard, tc.op, tc.table, tc.column, tc.value)
				if _, err := c.Rebalance(ctx, after); err == nil {
					t.Fatalf("%s refused the %s of %s %s, but Rebalance returned no error", tc.shard, tc.op, tc.table, tc.value)
				}
				checkNotes(t, ctx, c, notes, "after a Rebalance that failed "+tc.name)
				checkQueries(t, ctx, c, expectedByTag(notes))

				// Edit every note that was to move, and take the tag from all of them. What the failed
				// Rebalance left on other shards is now out of date.
				for i, n := range notes {
					if before.Owner(n.ID) != after.Owner(n.ID) {
						notes[i] = Note{ID: n.ID, Body: "edited", Tags: []string{"go"}}
						putAll(t, ctx, c, notes[i:i+1])
					}
				}
				checkQueries(t, ctx, c, expectedByTag(notes))

				lift()
				if tc.name == "copying a note" { // s3 holds old index rows by now
					lift := refuse(t, "s3", "DELETE", "global_tags", "tag", tag)
					if _, err := c.Rebalance(ctx, next.route); err == nil {
						t.Fatalf("s3 refused to delete the old index rows for %q that a failed Rebalance left, but Rebalance %s returned no error", tag, next.name)
					}
					lift()
				}
				if _, err := c.Rebalance(ctx, next.route); err != nil {
					t.Fatalf("Rebalance %s, with nothing refused: %v", next.name, err)
				}
				checkNotes(t, ctx, c, notes, "after a failed Rebalance, edits, and a Rebalance "+next.name)
				checkQueries(t, ctx, c, expectedByTag(notes))
				checkPlacement(t, ctx, next.route, notes)
			})
		}
	}
}

// Puts run at once, as a web service's requests do. A second Put of a new note must wait for the
// first one's row lock, the global index must agree with the note afterwards, and many Puts at once
// must all finish.
func TestConcurrentPuts(t *testing.T) {
	emptyShards(t)
	ctx := testCtx(t)
	c := NewCluster(pools, ring("s0", "s1", "s2"))

	// Two Puts of one new note: the second starts while the first is paused just before it writes
	// the global index. The first must still hold the note's row lock there, so the second waits.
	g := newGate("x")
	pauseAt.Store(g)
	t.Cleanup(func() { pauseAt.Store(nil) })
	release := sync.OnceFunc(func() { close(g.open) })
	defer release()
	id := "race-note"
	first, second := make(chan error, 1), make(chan error, 1)
	put := func(done chan error, tag string) { done <- c.Put(ctx, Note{ID: id, Body: tag, Tags: []string{tag}}) }
	go put(first, "x")
	select {
	case <-g.reached:
	case err := <-first:
		t.Fatalf("Put(%s) with tags [x] returned %v without writing the global index for x", id, err)
	case <-ctx.Done():
		t.Fatalf("Put(%s) with tags [x] never wrote the global index for x", id)
	}
	go put(second, "y")
	select {
	case err := <-second:
		release()
		<-first
		t.Fatalf("a second Put of %s finished (error: %v) while the first was paused just before writing the global index. "+
			"The first must hold the note's row lock until its global index writes are done: make them inside its transaction.", id, err)
	case <-time.After(500 * time.Millisecond):
	}
	release()
	// agree waits for both Puts, and checks that the global index lists the note under its own tag only.
	agree := func(hint string) {
		t.Helper()
		if err := errors.Join(<-first, <-second); err != nil {
			t.Fatalf("two Puts of %s at once: %v", id, err)
		}
		n, err := c.Get(ctx, id)
		if err != nil {
			t.Fatalf("Get(%s): %v", id, err)
		}
		for _, tag := range []string{"x", "y", "p", "q"} {
			ids, err := c.ByTagGlobal(ctx, tag)
			if err != nil {
				t.Fatalf("ByTagGlobal(%q): %v", tag, err)
			}
			if listed, has := slices.Contains(ids, id), slices.Contains(n.Tags, tag); listed != has {
				t.Fatalf("two Puts of %s ran at once, each with one tag. The note has tags %v, but the global index lists it under %s: %v. %s", id, n.Tags, tag, listed, hint)
			}
		}
	}
	agree("Did the second Put read no old tags? A new note has no row to lock yet.")

	// Two Puts of a note that exists, while the test holds its row lock. Both wait for the lock; the one
	// that gets it second must read the tags the first one wrote, so it must read them after it has it.
	home := c.route.Owner(id)
	holder, err := pools[home].Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer holder.Rollback(context.Background())
	if _, err := holder.Exec(ctx, "SELECT 1 FROM notes WHERE id = $1 FOR UPDATE", id); err != nil {
		t.Fatal(err)
	}
	go put(first, "p")
	go put(second, "q")
	for range 200 { // up to two seconds
		waiting := rowsOn(t, ctx, home, "SELECT pid::text FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")
		if len(waiting) == 2 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	holder.Rollback(ctx)
	agree("Did a Put read the old tags before it had the row's lock? Lock the row and read its tags in one statement.")

	// Every Put here keeps a note and a tag on one shard, whose pool has only two connections. The test
	// holds the shard's notes table until as many Puts as may run are inside their transactions, and
	// only then lets them go on to the global index.
	home = c.route.Owner(tagKey("go"))
	cfg := pools[home].Config()
	cfg.MaxConns = 2
	small, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer small.Close()
	uneven := maps.Clone(pools)
	uneven[home] = small
	tight := NewCluster(uneven, c.route)
	table, err := pools[home].Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer table.Rollback(context.Background())
	if _, err := table.Exec(ctx, "LOCK TABLE notes"); err != nil {
		t.Fatal(err)
	}
	tightCtx, stop := context.WithTimeout(ctx, 5*time.Second)
	defer stop()
	stuck := make(chan error, 4)
	for i, started := 0, 0; started < 4; i++ {
		if n := (Note{ID: fmt.Sprintf("tight-%d", i), Tags: []string{"go"}}); c.route.Owner(n.ID) == home {
			go func() { stuck <- tight.Put(tightCtx, n) }()
			started++
		}
	}
	for range 30 { // give a second Put 300 ms to take the pool's last connection
		if small.Stat().AcquiredConns() == cfg.MaxConns {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	table.Rollback(ctx)
	for range 4 {
		if err := <-stuck; err != nil {
			t.Fatalf("four Puts ran at once on a shard whose pool has 2 connections, and one failed: %v. "+
				"Each Put holds a connection while it takes another: keep the lines that take a Put slot.", err)
		}
	}

	conns := int(pools["s0"].Config().MaxConns)
	putCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	errs := make(chan error, 8*conns)
	var wg sync.WaitGroup
	for g := range 8 * conns {
		wg.Go(func() {
			for j := range 5 {
				n := Note{ID: fmt.Sprintf("busy-%03d-%d", g, j), Body: "busy", Tags: []string{"go", "sql", "redis"}}
				if err := c.Put(putCtx, n); err != nil {
					errs <- err
					return
				}
			}
		})
	}
	wg.Wait()
	close(errs)
	if err := <-errs; err != nil {
		t.Fatalf("%d goroutines ran Puts at once, each pool has %d connections, and a Put failed: %v. "+
			"Each Put holds a connection while it takes another: keep the lines that take a Put slot.", 8*conns, conns, err)
	}
}

func TestErrors(t *testing.T) {
	emptyShards(t)
	ctx := testCtx(t)
	route := ring("s0", "s1", "s2")
	c := NewCluster(pools, route)
	putAll(t, ctx, c, sampleNotes(20))

	// The shard that owns the tag "refused" refuses to index it, so Put must fail, and keep nothing.
	owner := route.Owner(tagKey("refused"))
	refuse(t, owner, "INSERT", "global_tags", "tag", "refused")
	if err := c.Put(ctx, Note{ID: "note-refused", Body: "x", Tags: []string{"refused"}}); err == nil {
		t.Errorf("shard %s refused to index the tag \"refused\", but Put returned no error: check every global index write's error", owner)
	} else if _, err := c.Get(ctx, "note-refused"); !errors.Is(err, ErrNotFound) {
		t.Errorf("a Put whose global index write failed kept its note (Get: %v): return the error from inside the note's transaction, so it rolls back", err)
	}
	putAll(t, ctx, c, []Note{{ID: "note-keeps", Body: "x", Tags: []string{"go"}}})
	if err := c.Put(ctx, Note{ID: "note-keeps", Body: "y", Tags: []string{"refused"}}); err == nil {
		t.Errorf("shard %s refused to index the tag \"refused\", but Put returned no error", owner)
	}
	if ids, err := c.ByTagGlobal(ctx, "go"); err != nil || !slices.Contains(ids, "note-keeps") {
		t.Errorf("a Put that failed left its note with the tag go, but ByTagGlobal(\"go\") no longer lists it (error: %v): "+
			"insert the new tags' index rows before you delete the old tags' rows", err)
	}

	// A shard that can't delete an old tag's row: Put must fail too, and the note keep its tags.
	old := Note{ID: "note-old", Body: "x", Tags: []string{"stuck"}}
	putAll(t, ctx, c, []Note{old})
	refuse(t, route.Owner(tagKey("stuck")), "DELETE", "global_tags", "tag", "stuck")
	if err := c.Put(ctx, Note{ID: old.ID, Body: "y", Tags: []string{"go"}}); err == nil {
		t.Error("a shard refused to delete the global index row of a tag the note lost, but Put returned no error")
	}
	checkNotes(t, ctx, c, []Note{old}, "after a Put that failed")
	old.Tags = []string{"go", "stuck"}
	if err := c.Put(ctx, old); err != nil {
		t.Errorf("Put of a note that keeps the tag \"stuck\" failed: %v. Delete only the rows of tags the note no longer has: "+
			"deleting a kept tag's row, even to write it again, hides the note from searches meanwhile", err)
	}

	// A Put whose context ends while it waits for the note's row lock must stop waiting.
	holder, err := pools[route.Owner(old.ID)].Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer holder.Rollback(context.Background())
	if _, err := holder.Exec(ctx, "SELECT 1 FROM notes WHERE id = $1 FOR UPDATE", old.ID); err != nil {
		t.Fatal(err)
	}
	brief, stop := context.WithTimeout(ctx, 200*time.Millisecond)
	defer stop()
	waited := make(chan error, 1)
	go func() { waited <- c.Put(brief, Note{ID: old.ID, Body: "z", Tags: []string{"stuck"}}) }()
	select {
	case err := <-waited:
		if err == nil {
			t.Error("Put returned no error, though its context ended while another transaction held the note's row")
		}
	case <-time.After(3 * time.Second):
		t.Error("Put still waits 3 seconds after its context ended: pass ctx to every query")
	}
	holder.Rollback(ctx)

	// A shard that can't be read must stop a Rebalance before it switches.
	emptyShards(t)
	putAll(t, ctx, c, sampleNotes(20))
	for table, column := range map[string]string{"notes": "body", "global_tags": "note_id"} {
		show := hide(t, "s1", table, column)
		if _, err := c.Rebalance(ctx, ring("s0", "s1", "s2", "s3")); err == nil {
			t.Errorf("Rebalance couldn't read %s on s1, but returned no error", table)
		}
		show()
		checkQueries(t, ctx, c, expectedByTag(sampleNotes(20)))
	}

	done, cancel := context.WithCancel(ctx)
	cancel()
	if err := c.Put(done, Note{ID: "note-001", Body: "x", Tags: []string{"go"}}); err == nil {
		t.Error("Put with a cancelled context returned no error")
	}
	if _, err := c.Get(done, "note-001"); err == nil || errors.Is(err, ErrNotFound) {
		t.Errorf("Get with a cancelled context returned %v; it should pass on the database's error", err)
	}
	if _, err := c.ByTagLocal(done, "go"); err == nil {
		t.Error("ByTagLocal with a cancelled context returned no error")
	}
	if _, err := c.ByTagGlobal(done, "go"); err == nil {
		t.Error("ByTagGlobal with a cancelled context returned no error")
	}
	if _, err := c.Rebalance(done, ring("s0", "s1", "s2", "s3")); err == nil {
		t.Error("Rebalance with a cancelled context returned no error")
	}
	if _, err := c.Get(ctx, "note-001"); err != nil {
		t.Errorf("after a Rebalance that failed, Get(note-001): %v", err)
	}
}
