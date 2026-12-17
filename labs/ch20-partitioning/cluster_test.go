package partitioning

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"testing"
	"time"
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
	for i := range notes {
		notes[i] = Note{ID: notes[i].ID, Body: "v2", Tags: []string{"redis", "sql"}}
	}
	putAll(t, ctx, c, notes)
	notes = append(notes, Note{ID: "note-100", Body: "keeps go", Tags: []string{"go"}})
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
			for _, n := range notes {
				if _, err := c.Get(ctx, n.ID); err != nil {
					t.Fatalf("after Rebalance, Get(%s): %v", n.ID, err)
				}
			}
			checkQueries(t, ctx, c, expectedByTag(notes))
			again, err := c.Rebalance(ctx, tc.after)
			if err != nil || again != 0 {
				t.Fatalf("a second Rebalance to the same partitioner moved %d notes (err %v); it should move none", again, err)
			}
		})
	}
}

func TestRebalanceFailure(t *testing.T) {
	emptyShards(t)
	ctx := testCtx(t)
	before, after := ring("s0", "s1", "s2"), ring("s0", "s1", "s2", "s3")
	c := NewCluster(pools, before)
	notes := sampleNotes(300)
	putAll(t, ctx, c, notes)

	// s3 refuses one note: the last that moves there from s2, so other notes have been copied by then.
	victim, copied := "", -1
	for i, n := range notes {
		if before.Owner(n.ID) == "s2" && after.Owner(n.ID) == "s3" {
			if copied < 0 {
				copied = i
			}
			victim = n.ID
		}
	}
	if victim == "" || notes[copied].ID == victim {
		t.Fatal("fewer than two notes move from s2 to s3 when s3 joins the ring: get the TestRing tests passing first")
	}
	refuse := `CREATE FUNCTION refuse() RETURNS trigger AS $$ BEGIN
		IF NEW.id = '` + victim + `' THEN RAISE EXCEPTION 'the test makes s3 refuse %', NEW.id; END IF;
		RETURN NEW; END $$ LANGUAGE plpgsql;
		CREATE TRIGGER refuse BEFORE INSERT ON notes FOR EACH ROW EXECUTE FUNCTION refuse()`
	unrefuse := `DROP TRIGGER IF EXISTS refuse ON notes; DROP FUNCTION IF EXISTS refuse()`
	if _, err := pools["s3"].Exec(ctx, refuse); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pools["s3"].Exec(context.Background(), unrefuse) })

	if _, err := c.Rebalance(ctx, after); err == nil {
		t.Fatalf("s3 refused %s, but Rebalance returned no error", victim)
	}
	for _, n := range notes {
		if _, err := c.Get(ctx, n.ID); err != nil {
			t.Fatalf("after a Rebalance that failed partway, Get(%s): %v. Every note must stay where the old route finds it until everything is copied.", n.ID, err)
		}
	}
	checkQueries(t, ctx, c, expectedByTag(notes))

	// The failed Rebalance left a copy of this note on s3. Retag it: the copy keeps the old tags.
	retagged := notes[copied]
	notes[copied] = Note{ID: retagged.ID, Body: "retagged", Tags: []string{"otel"}}
	putAll(t, ctx, c, notes[copied:copied+1])
	if local, _ := c.ByTagLocal(ctx, retagged.Tags[0]); slices.Contains(local, retagged.ID) {
		t.Fatalf("after a Rebalance that failed partway, %s was retagged from %v to [otel], but ByTagLocal(%q) still lists it: "+
			"the failed Rebalance left an old copy on s3. Keep an ID only from the shard that owns it.", retagged.ID, retagged.Tags, retagged.Tags[0])
	}
	checkQueries(t, ctx, c, expectedByTag(notes))

	if _, err := pools["s3"].Exec(ctx, unrefuse); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Rebalance(ctx, after); err != nil {
		t.Fatalf("Rebalance again, with nothing refused: %v", err)
	}
	checkPlacement(t, ctx, after, notes)
	checkQueries(t, ctx, c, expectedByTag(notes))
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
	var once sync.Once
	release := func() { once.Do(func() { close(g.open) }) }
	defer release()
	id := "race-note"
	first, second := make(chan error, 1), make(chan error, 1)
	go func() { first <- c.Put(ctx, Note{ID: id, Body: "x", Tags: []string{"x"}}) }()
	select {
	case <-g.reached:
	case err := <-first:
		t.Fatalf("Put(%s) with tags [x] returned %v without writing the global index for x", id, err)
	case <-ctx.Done():
		t.Fatalf("Put(%s) with tags [x] never wrote the global index for x", id)
	}
	go func() { second <- c.Put(ctx, Note{ID: id, Body: "y", Tags: []string{"y"}}) }()
	select {
	case err := <-second:
		release()
		<-first
		t.Fatalf("a second Put of %s finished (error: %v) while the first was paused just before writing the global index. "+
			"The first must hold the note's row lock until its global index writes are done: make them inside its transaction.", id, err)
	case <-time.After(500 * time.Millisecond):
	}
	release()
	if err := <-first; err != nil {
		t.Fatalf("Put(%s) with tags [x]: %v", id, err)
	}
	if err := <-second; err != nil {
		t.Fatalf("Put(%s) with tags [y], after another Put of it: %v", id, err)
	}
	n, err := c.Get(ctx, id)
	if err != nil {
		t.Fatalf("Get(%s): %v", id, err)
	}
	for _, tag := range []string{"x", "y"} {
		ids, err := c.ByTagGlobal(ctx, tag)
		if err != nil {
			t.Fatalf("ByTagGlobal(%q): %v", tag, err)
		}
		if listed, has := slices.Contains(ids, id), slices.Contains(n.Tags, tag); listed != has {
			t.Fatalf("two first Puts of %s ran at once, one with tags [x] and then one with [y]. The note has tags %v, "+
				"but the global index lists it under %s: %v. Did the second Put read no old tags? A new note has no row to lock yet.",
				id, n.Tags, tag, listed)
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
	refuse := `CREATE FUNCTION refuse_tag() RETURNS trigger AS $$ BEGIN
		IF NEW.tag = 'refused' THEN RAISE EXCEPTION 'the test makes this shard refuse the tag %', NEW.tag; END IF;
		RETURN NEW; END $$ LANGUAGE plpgsql;
		CREATE TRIGGER refuse_tag BEFORE INSERT ON global_tags FOR EACH ROW EXECUTE FUNCTION refuse_tag()`
	if _, err := pools[owner].Exec(ctx, refuse); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pools[owner].Exec(context.Background(), `DROP TRIGGER IF EXISTS refuse_tag ON global_tags; DROP FUNCTION IF EXISTS refuse_tag()`)
	})
	if err := c.Put(ctx, Note{ID: "note-refused", Body: "x", Tags: []string{"refused"}}); err == nil {
		t.Errorf("shard %s refused to index the tag \"refused\", but Put returned no error: check every global index write's error", owner)
	} else if _, err := c.Get(ctx, "note-refused"); !errors.Is(err, ErrNotFound) {
		t.Errorf("a Put whose global index write failed kept its note (Get: %v): return the error from inside the note's transaction, so it rolls back", err)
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
