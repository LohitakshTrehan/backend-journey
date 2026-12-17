package partitioning

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// shardNames are the four shards the cluster tests use. The tests start with the first three and add
// the fourth when they rebalance.
var shardNames = []string{"s0", "s1", "s2", "s3"}

// pools holds one pool per shard, each on its own database, such as notes_test_ch20_s0.
var pools = map[string]*pgxpool.Pool{}

// queries records which shard each query went to.
var queries = &queryLog{}

// TestMain makes one database per shard, each named after TEST_DATABASE_URL's database, and its tables.
func TestMain(m *testing.M) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	base := os.Getenv("TEST_DATABASE_URL")
	if base == "" {
		base = "postgres://localhost/notes_test"
	}
	if err := setupShards(ctx, base); err != nil {
		fmt.Fprintf(os.Stderr, "Postgres setup failed: %v\nIs Postgres running, and does TEST_DATABASE_URL (%s) point at it?\n", err, base)
		os.Exit(1)
	}
	cancel()
	code := m.Run()
	for _, p := range pools {
		p.Close()
	}
	os.Exit(code)
}

func setupShards(ctx context.Context, base string) error {
	u, err := url.Parse(base)
	if err != nil {
		return err
	}
	admin, err := pgx.Connect(ctx, base)
	if err != nil {
		return err
	}
	defer admin.Close(ctx)
	for _, s := range shardNames {
		name := strings.TrimPrefix(u.Path, "/") + "_ch20_" + s
		ident := pgx.Identifier{name}.Sanitize()
		if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+ident+" WITH (FORCE)"); err != nil {
			return err
		}
		if _, err := admin.Exec(ctx, "CREATE DATABASE "+ident); err != nil {
			return err
		}
		su := *u
		su.Path = "/" + name
		cfg, err := pgxpool.ParseConfig(su.String())
		if err != nil {
			return err
		}
		cfg.ConnConfig.Tracer = shardTracer{shard: s, log: queries}
		pool, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			return err
		}
		pools[s] = pool
		if err := Setup(ctx, pool); err != nil {
			return err
		}
	}
	return nil
}

// queryLog records the shard and the SQL of every query, so a test can see which shards an operation
// asked, and what it sent them.
type queryLog struct {
	mu     sync.Mutex
	shards []string
	sqls   []string
}

func (l *queryLog) add(shard, sql string) {
	l.mu.Lock()
	l.shards = append(l.shards, shard)
	l.sqls = append(l.sqls, sql)
	l.mu.Unlock()
}

func (l *queryLog) reset() {
	l.mu.Lock()
	l.shards, l.sqls = nil, nil
	l.mu.Unlock()
}

// sent reports whether shard was sent a statement that starts with prefix, ignoring case.
func (l *queryLog) sent(shard, prefix string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	for i, s := range l.shards {
		if s == shard && strings.HasPrefix(strings.ToLower(strings.TrimSpace(l.sqls[i])), prefix) {
			return true
		}
	}
	return false
}

// touched returns the shards asked since the last reset, sorted, each once.
func (l *queryLog) touched() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	out := slices.Clone(l.shards)
	slices.Sort(out)
	return slices.Compact(out)
}

type shardTracer struct {
	shard string
	log   *queryLog
}

func (t shardTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	t.log.add(t.shard, data.SQL)
	if g := pauseAt.Load(); g != nil && g.matches(data) && pauseAt.CompareAndSwap(g, nil) {
		close(g.reached)
		select {
		case <-g.open:
		case <-ctx.Done():
		}
	}
	return ctx
}

// pauseAt, when set, holds the first statement that writes the global index for its tag until the
// test opens it, so a test can run a second operation at exactly that moment.
var pauseAt atomic.Pointer[gate]

type gate struct {
	tag     string
	reached chan struct{} // closed when the statement arrives
	open    chan struct{} // closed by the test to let it go on
}

func newGate(tag string) *gate {
	return &gate{tag: tag, reached: make(chan struct{}), open: make(chan struct{})}
}

// matches reports whether a statement writes global_tags for the gate's tag.
func (g *gate) matches(data pgx.TraceQueryStartData) bool {
	sql := strings.ToLower(data.SQL)
	if !strings.Contains(sql, "global_tags") || strings.HasPrefix(strings.TrimSpace(sql), "select") {
		return false
	}
	return slices.ContainsFunc(data.Args, func(a any) bool { return a == any(g.tag) }) || strings.Contains(data.SQL, "'"+g.tag+"'")
}

func (t shardTracer) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

// emptyShards deletes every row on every shard, so each test starts clean.
func emptyShards(t *testing.T) {
	t.Helper()
	for _, s := range shardNames {
		if _, err := pools[s].Exec(context.Background(), "TRUNCATE notes, local_tags, global_tags"); err != nil {
			t.Fatal(err)
		}
	}
	queries.reset()
}

// testCtx is a context that ends with the test, or after 30 seconds.
func testCtx(t *testing.T) context.Context {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	t.Cleanup(cancel)
	return ctx
}

// tagNames are the tags the cluster tests use.
var tagNames = []string{"go", "sql", "redis", "kafka", "grpc", "docker", "k8s", "otel"}

// sampleNotes returns n notes, note-000 onwards, each with two or three of tagNames.
func sampleNotes(n int) []Note {
	notes := make([]Note, n)
	for i := range notes {
		tags := []string{tagNames[i%8], tagNames[(i*3+1)%8]}
		if i%5 == 0 {
			tags = append(tags, tagNames[(i/5)%8])
		}
		notes[i] = Note{ID: fmt.Sprintf("note-%03d", i), Body: fmt.Sprintf("body %d", i), Tags: tags}
	}
	return notes
}

// expectedByTag returns, for each tag, the sorted IDs of the notes that have it.
func expectedByTag(notes []Note) map[string][]string {
	want := map[string][]string{}
	for _, n := range notes {
		for _, t := range normalizeForTest(n.Tags) {
			want[t] = append(want[t], n.ID)
		}
	}
	for t := range want {
		slices.Sort(want[t])
	}
	return want
}

func normalizeForTest(tags []string) []string {
	out := append([]string{}, tags...)
	slices.Sort(out)
	return slices.Compact(out)
}

// putAll stores notes through c.
func putAll(t *testing.T, ctx context.Context, c *Cluster, notes []Note) {
	t.Helper()
	for _, n := range notes {
		if err := c.Put(ctx, n); err != nil {
			t.Fatalf("Put(%s): %v", n.ID, err)
		}
	}
}

// rowsOn returns the IDs in a column of a table on one shard, sorted.
func rowsOn(t *testing.T, ctx context.Context, shard, query string, args ...any) []string {
	t.Helper()
	rows, _ := pools[shard].Query(ctx, query, args...)
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(ids)
	return ids
}

// checkPlacement fails the test unless every note sits on exactly the shard route gives its ID, with
// its local index rows, and every global index row sits on the shard route gives its tag.
func checkPlacement(t *testing.T, ctx context.Context, route Partitioner, notes []Note) {
	t.Helper()
	want := map[string][]string{}
	for _, n := range notes {
		owner := route.Owner(n.ID)
		want[owner] = append(want[owner], n.ID)
	}
	for _, s := range shardNames {
		slices.Sort(want[s])
		got := rowsOn(t, ctx, s, "SELECT id FROM notes")
		if !slices.Equal(got, want[s]) {
			t.Fatalf("shard %s holds notes %s, but the partitioner gives it %s", s, short(got), short(want[s]))
		}
		bad := rowsOn(t, ctx, s, "SELECT l.note_id FROM local_tags l LEFT JOIN notes n ON n.id = l.note_id WHERE n.id IS NULL")
		if len(bad) > 0 {
			t.Fatalf("shard %s has local index rows for notes it doesn't hold: %s", s, short(bad))
		}
		rows, _ := pools[s].Query(ctx, "SELECT DISTINCT tag FROM global_tags")
		tags, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			t.Fatal(err)
		}
		for _, tag := range tags {
			if owner := route.Owner(tagKey(tag)); owner != s {
				t.Fatalf("shard %s holds global index rows for tag %q, which belongs on %s", s, tag, owner)
			}
		}
	}
}

// checkQueries fails the test unless both indexes answer every tag in want correctly.
func checkQueries(t *testing.T, ctx context.Context, c *Cluster, want map[string][]string) {
	t.Helper()
	for _, tag := range tagNames {
		local, err := c.ByTagLocal(ctx, tag)
		if err != nil {
			t.Fatalf("ByTagLocal(%q): %v", tag, err)
		}
		if !slices.Equal(local, want[tag]) {
			t.Fatalf("ByTagLocal(%q) = %s, want %s%s", tag, short(local), short(want[tag]), unsorted(local, want[tag]))
		}
		global, err := c.ByTagGlobal(ctx, tag)
		if err != nil {
			t.Fatalf("ByTagGlobal(%q): %v", tag, err)
		}
		if !slices.Equal(global, want[tag]) {
			t.Fatalf("ByTagGlobal(%q) = %s, want %s%s", tag, short(global), short(want[tag]), unsorted(global, want[tag]))
		}
	}
}

// unsorted explains a mismatch that is only one of order.
func unsorted(got, want []string) string {
	sorted := slices.Clone(got)
	slices.Sort(sorted)
	if slices.Equal(sorted, want) {
		return ": the same IDs, but not sorted"
	}
	return ""
}

// short shows a list of IDs, cut to its first 6.
func short(ids []string) string {
	if len(ids) <= 6 {
		return fmt.Sprintf("%v (%d)", ids, len(ids))
	}
	return fmt.Sprintf("%v ... (%d)", ids[:6], len(ids))
}

// keys returns n keys, user-0 onwards.
func keys(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("user-%d", i)
	}
	return out
}
