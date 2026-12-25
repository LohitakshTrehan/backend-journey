package partitioning

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"sync"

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
	shards   map[string]*pgxpool.Pool
	mu       sync.RWMutex // a read holds it for reading while it uses route; Rebalance locks it to change route
	route    Partitioner
	putSlots chan struct{} // see putSlot
}

// NewCluster returns a cluster over shards, named by the names route returns. shards may hold more
// shards than route uses yet, ready for Rebalance.
func NewCluster(shards map[string]*pgxpool.Pool, route Partitioner) *Cluster {
	slots := math.MaxInt
	for name, pool := range shards {
		slots = min(slots, int(pool.Config().MaxConns)-1)
		if slots < 1 {
			panic(fmt.Sprintf("the pool of shard %s allows 1 connection, and a Put needs 2: see putSlot", name))
		}
	}
	return &Cluster{shards: shards, route: route, putSlots: make(chan struct{}, slots)}
}

// putSlot waits for one of the cluster's Put slots, and returns the function that gives it back.
// A Put holds a connection to its note's shard for its whole transaction, and meanwhile takes a
// second connection to write the global index, sometimes from the same shard's pool. If every
// connection of two pools were held by Puts each waiting for the other pool, none could go on: the
// pools would deadlock. With fewer Puts at once than any pool has connections, a pool always has one
// to spare. Share one Cluster: two over the same pools would each count only their own Puts.
func (c *Cluster) putSlot(ctx context.Context) (release func(), err error) {
	select {
	case c.putSlots <- struct{}{}:
		return func() { <-c.putSlots }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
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
//  2. On the shard that owns n.ID, in one transaction (pgx.BeginFunc): lock the note's row and read
//     its old tags. SELECT ... FOR UPDATE locks a row that exists, but a new note has no row yet, so
//     two first Puts of one ID would both read no old tags, and the global index would keep the
//     loser's tags. So create the row if it's missing, which locks it either way, and read its tags
//     in the same statement: INSERT INTO notes (id, body) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE
//     SET tags = notes.tags RETURNING tags, with n.Body as $2. Of two first Puts, the second waits
//     for the first to commit, then reads the first one's tags.
//     Then store the note (INSERT ... ON CONFLICT (id) DO UPDATE); delete its local_tags rows and
//     insert one per tag.
//  3. Still inside that transaction function, so the row lock keeps two Puts of one note in turn: for
//     each tag it has, insert a global_tags row on the shard that owns tagKey(tag) (ON CONFLICT DO
//     NOTHING). Then, for each old tag it no longer has, delete that tag's row on its shard. In that
//     order, a Put that fails partway can leave an extra row, but never hides a note from a tag it has.
//
// Write the note and its local_tags rows with tx, not the pool: a second connection would wait for your
// own row lock. Step 3 writes to other shards, outside the note's transaction: the lesson explains why
// that is normal for a global index, and what it costs. Keep the first lines, which take a Put slot
// (see putSlot).
func (c *Cluster) Put(ctx context.Context, n Note) error {
	release, err := c.putSlot(ctx)
	if err != nil {
		return err
	}
	defer release()
	return errNotWritten
}

// Get reads the note with this ID from the shard that owns it, or returns ErrNotFound.
//
// TODO: one query on c.shard(c.route.Owner(id)). pgx returns pgx.ErrNoRows for a missing row.
func (c *Cluster) Get(ctx context.Context, id string) (Note, error) {
	c.mu.RLock() // keep this lock: a Rebalance waits for the reads that use the old route
	defer c.mu.RUnlock()
	return Note{}, errNotWritten
}

// ByTagLocal returns the IDs of the notes with this tag, sorted and each once, from the local indexes:
// it asks every shard at the same time, and merges their answers. A Rebalance that stopped partway can
// leave copies of notes on shards that don't own them, and Puts since then update only the owner's
// copy, so a shard's answer counts only for the notes that c.route says it owns.
//
// TODO: start one goroutine per shard in c.names() (a sync.WaitGroup's Go method starts and counts
// one), each querying its shard's local_tags and keeping the IDs whose owner, c.route.Owner(id), is
// that shard. Guard the shared result with a sync.Mutex, keep the first error, then sort the IDs.
func (c *Cluster) ByTagLocal(ctx context.Context, tag string) ([]string, error) {
	c.mu.RLock() // keep this lock: a Rebalance waits for the reads that use the old route
	defer c.mu.RUnlock()
	return nil, errNotWritten
}

// ByTagGlobal returns the IDs of the notes with this tag, sorted, from the global index: it asks only
// the shard that owns the tag.
//
// TODO: one query on the shard that owns tagKey(tag).
func (c *Cluster) ByTagGlobal(ctx context.Context, tag string) ([]string, error) {
	c.mu.RLock() // keep this lock: a Rebalance waits for the reads that use the old route
	defer c.mu.RUnlock()
	return nil, errNotWritten
}

// Rebalance switches the cluster to next, in three steps. First it copies every note whose owner
// differs under next to its new shard, with its local index rows, and every global index row whose
// tag's owner differs. Then it starts routing with next. Last, it deletes from each shard what next
// doesn't give it. It returns how many notes moved.
//
// A Rebalance that fails partway loses nothing, and can simply run again, or go back: until the switch,
// every note is still where the old route looks for it, and after it, where next does. But what the
// failed one left on other shards is out of date as soon as a Put changes the note. So Rebalance copies
// a note only from the shard that c.route says owns it, and first of all deletes the global index rows
// on shards that don't own their tag. Reads can go on while it runs. It assumes nothing writes.
//
// TODO:
//  1. On each shard in c.names(), delete the global_tags rows whose tag c.route gives to another shard.
//     A Rebalance that failed partway left them, and Puts since then haven't kept them up to date.
//  2. For each shard again, read all its notes. Copy each one that c.route gives to this shard and next
//     gives to another, with its local_tags rows, in one transaction. A note that c.route gives to
//     another shard is an old copy that a failed Rebalance left: don't copy it. Then read the shard's
//     global_tags rows, and copy each one whose tag next gives to another shard. If anything fails,
//     return the error at once: no note has been deleted yet.
//  3. Set c.route = next, holding c.mu (Lock, not RLock). Lock waits for the reads that still use the old
//     route, whose copies you are about to delete.
//  4. Delete from each shard every note (ON DELETE CASCADE removes its local rows) and every global_tags
//     row that next gives to another shard, whether you copied it or not. Return how many notes you
//     copied. Hint 4.
func (c *Cluster) Rebalance(ctx context.Context, next Partitioner) (int, error) {
	return 0, errNotWritten
}
