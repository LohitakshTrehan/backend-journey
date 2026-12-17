package partitioning

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Note is what Cluster stores.
type Note struct {
	ID   string
	Body string
	Tags []string // sorted, without duplicates, when Get returns it
}

// ErrNotFound is what Get returns for an ID that no note has.
var ErrNotFound = errors.New("note not found")

// Schema makes one shard's tables. Every shard has all three.
const Schema = `
CREATE TABLE IF NOT EXISTS notes (
	id   text PRIMARY KEY,
	body text NOT NULL,
	tags text[] NOT NULL DEFAULT '{}'
);
-- The local index: this shard's own notes, by tag.
CREATE TABLE IF NOT EXISTS local_tags (
	tag     text NOT NULL,
	note_id text NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
	PRIMARY KEY (tag, note_id)
);
-- The global index: for each tag this shard owns, every note that has it, on any shard.
CREATE TABLE IF NOT EXISTS global_tags (
	tag     text NOT NULL,
	note_id text NOT NULL,
	PRIMARY KEY (tag, note_id)
);`

// Setup makes a shard's tables, if they don't exist yet.
func Setup(ctx context.Context, shard *pgxpool.Pool) error {
	_, err := shard.Exec(ctx, Schema)
	return err
}

// Cluster spreads notes across shards, each shard its own Postgres database. route decides which
// shard owns each note, by the note's ID, and each tag's global index entries, by tagKey(tag).
type Cluster struct {
	shards map[string]*pgxpool.Pool
	route  Partitioner
}

// NewCluster returns a cluster over shards, named by the names route returns. shards may hold more
// shards than route uses yet, ready for Rebalance.
func NewCluster(shards map[string]*pgxpool.Pool, route Partitioner) *Cluster {
	return &Cluster{shards: shards, route: route}
}

// shard returns the pool of the shard named name.
func (c *Cluster) shard(name string) *pgxpool.Pool {
	pool, ok := c.shards[name]
	if !ok {
		panic(fmt.Sprintf("no shard named %q", name))
	}
	return pool
}

// names returns every shard's name, sorted.
func (c *Cluster) names() []string {
	set := map[string]bool{}
	for n := range c.shards {
		set[n] = true
	}
	return sortedKeys(set)
}

// tagKey is the key route places a tag's global index entries by. The prefix keeps tags apart from
// note IDs.
func tagKey(tag string) string {
	return "tag:" + tag
}

// normalize sorts tags and drops duplicates. It never returns nil, which pgx would store as NULL.
func normalize(tags []string) []string {
	out := append([]string{}, tags...)
	slices.Sort(out)
	return slices.Compact(out)
}

// Put stores n on the shard that owns its ID, replacing any note with the same ID, and keeps both
// indexes right: the local index, on the note's own shard, and the global index, on each tag's shard.
// A tag the note no longer has must leave both indexes.
//
// TODO:
//  1. tags := normalize(n.Tags). Store the note with those tags, sorted and without duplicates.
//  2. On the shard that owns n.ID, in one transaction (pgx.BeginFunc): read the note's old tags, if it
//     exists, with SELECT ... FOR UPDATE, which locks its row; insert it or update it (INSERT ... ON
//     CONFLICT (id) DO UPDATE); delete its local_tags rows and insert one per tag.
//  3. Still inside that transaction function, so the row lock keeps two Puts of one note in turn: for
//     each old tag it no longer has, delete its global_tags row on the shard that owns tagKey(tag);
//     for each tag it has, insert one there (ON CONFLICT DO NOTHING).
//
// Step 3 writes to other shards, outside the note's transaction: the lesson explains why that is
// normal for a global index, and what it costs.
func (c *Cluster) Put(ctx context.Context, n Note) error {
	return errNotWritten
}

// Get reads the note with this ID from the shard that owns it, or returns ErrNotFound.
//
// TODO: one query on c.shard(c.route.Owner(id)). pgx returns pgx.ErrNoRows for a missing row.
func (c *Cluster) Get(ctx context.Context, id string) (Note, error) {
	return Note{}, errNotWritten
}

// ByTagLocal returns the IDs of the notes with this tag, sorted and each once, from the local indexes:
// it asks every shard at the same time, and merges their answers. A Rebalance that stopped partway can
// leave a note on two shards, so the same ID can come back twice.
//
// TODO: start one goroutine per shard in c.names() (a sync.WaitGroup's Go method starts and counts
// one), each querying its shard's local_tags. Guard the shared result with a sync.Mutex, keep the
// first error, then sort the merged IDs and drop duplicates (slices.Compact).
func (c *Cluster) ByTagLocal(ctx context.Context, tag string) ([]string, error) {
	return nil, errNotWritten
}

// ByTagGlobal returns the IDs of the notes with this tag, sorted, from the global index: it asks only
// the shard that owns the tag.
//
// TODO: one query on the shard that owns tagKey(tag).
func (c *Cluster) ByTagGlobal(ctx context.Context, tag string) ([]string, error) {
	return nil, errNotWritten
}

// Rebalance switches the cluster to next, in three steps. First it copies every note whose owner
// differs under next to its new shard, with its local index rows, and every global index row whose
// tag's owner differs. Then it starts routing with next. Last, it deletes the copies left on the old
// shards. It returns how many notes moved. Until the switch, every note is still where the old route
// looks for it, so a Rebalance that fails partway loses nothing and can simply run again. It assumes
// nothing else writes while it runs.
//
// TODO:
//  1. For each shard in c.names(), read all its notes. Copy each one that next gives to another shard
//     there, with its local_tags rows, in one transaction, and remember where it came from. Then read
//     the shard's global_tags rows, and copy each one whose tag next gives to another shard. If
//     anything fails, return the error at once: nothing has been deleted yet.
//  2. Set c.route = next.
//  3. Delete every note you copied from the shard it came from (ON DELETE CASCADE removes its local
//     rows), and every global_tags row you copied. Return how many notes moved. Hint 4.
func (c *Cluster) Rebalance(ctx context.Context, next Partitioner) (int, error) {
	return 0, errNotWritten
}
