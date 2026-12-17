package partitioning

import (
	"errors"
	"slices"
	"testing"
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
