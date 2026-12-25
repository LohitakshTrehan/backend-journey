package partitioning

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"sync"

	"github.com/jackc/pgx/v5"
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
// A tag the note no longer has must leave both indexes. The global index is written to other shards,
// outside the note's transaction, but while that transaction still holds the note's row lock, so two
// Puts of one note can't interleave their index writes. A new note has no row to lock, so Put creates
// it first: of two first Puts of one ID, the second waits on the first's row, then reads its tags. The
// index rows of new tags go in before those of old tags come out, so a Put that fails partway can leave
// an extra row, but never hides a note from a tag it has.
func (c *Cluster) Put(ctx context.Context, n Note) error {
	release, err := c.putSlot(ctx)
	if err != nil {
		return err
	}
	defer release()
	tags := normalize(n.Tags)
	return pgx.BeginFunc(ctx, c.shard(c.route.Owner(n.ID)), func(tx pgx.Tx) error {
		var old []string
		err := tx.QueryRow(ctx, `
			INSERT INTO notes (id, body) VALUES ($1, $2)
			ON CONFLICT (id) DO UPDATE SET tags = notes.tags RETURNING tags`, n.ID, n.Body).Scan(&old)
		if err != nil {
			return err
		}
		if err := writeNote(ctx, tx, Note{ID: n.ID, Body: n.Body, Tags: tags}); err != nil {
			return err
		}
		for _, t := range tags {
			_, err := c.shard(c.route.Owner(tagKey(t))).Exec(ctx,
				`INSERT INTO global_tags (tag, note_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, t, n.ID)
			if err != nil {
				return err
			}
		}
		for _, t := range old {
			if !slices.Contains(tags, t) {
				_, err := c.shard(c.route.Owner(tagKey(t))).Exec(ctx,
					`DELETE FROM global_tags WHERE tag = $1 AND note_id = $2`, t, n.ID)
				if err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// writeNote stores a note and its local index rows, in one transaction.
func writeNote(ctx context.Context, tx pgx.Tx, n Note) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO notes (id, body, tags) VALUES ($1, $2, $3)
		ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body, tags = EXCLUDED.tags`, n.ID, n.Body, n.Tags)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM local_tags WHERE note_id = $1`, n.ID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO local_tags (tag, note_id) SELECT unnest($1::text[]), $2`, n.Tags, n.ID)
	return err
}

// Get reads the note with this ID from the shard that owns it, or returns ErrNotFound.
func (c *Cluster) Get(ctx context.Context, id string) (Note, error) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	n := Note{ID: id}
	err := c.shard(c.route.Owner(id)).QueryRow(ctx, `SELECT body, tags FROM notes WHERE id = $1`, id).Scan(&n.Body, &n.Tags)
	if errors.Is(err, pgx.ErrNoRows) {
		return Note{}, ErrNotFound
	}
	return n, err
}

// ByTagLocal returns the IDs of the notes with this tag, sorted and each once, from the local indexes:
// it asks every shard at the same time, and merges their answers. A Rebalance that stopped partway can
// leave copies of notes on shards that don't own them, and Puts since then update only the owner's
// copy, so a shard's answer counts only for the notes that c.route says it owns.
func (c *Cluster) ByTagLocal(ctx context.Context, tag string) ([]string, error) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	var (
		mu    sync.Mutex
		wg    sync.WaitGroup
		ids   []string
		first error
	)
	for _, name := range c.names() {
		wg.Go(func() {
			rows, _ := c.shard(name).Query(ctx, `SELECT note_id FROM local_tags WHERE tag = $1`, tag)
			got, err := pgx.CollectRows(rows, pgx.RowTo[string])
			mu.Lock()
			defer mu.Unlock()
			if err != nil && first == nil {
				first = err
			}
			for _, id := range got {
				if c.route.Owner(id) == name {
					ids = append(ids, id)
				}
			}
		})
	}
	wg.Wait()
	if first != nil {
		return nil, first
	}
	slices.Sort(ids)
	return ids, nil
}

// ByTagGlobal returns the IDs of the notes with this tag, sorted, from the global index: it asks only
// the shard that owns the tag.
func (c *Cluster) ByTagGlobal(ctx context.Context, tag string) ([]string, error) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	rows, _ := c.shard(c.route.Owner(tagKey(tag))).Query(ctx,
		`SELECT note_id FROM global_tags WHERE tag = $1 ORDER BY note_id`, tag)
	return pgx.CollectRows(rows, pgx.RowTo[string])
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
func (c *Cluster) Rebalance(ctx context.Context, next Partitioner) (int, error) {
	type row struct{ shard, tag, id string }
	var notes, entries []row
	moved := 0
	for _, name := range c.names() {
		if err := c.dropLeftovers(ctx, name); err != nil {
			return 0, err
		}
	}
	for _, name := range c.names() {
		from := c.shard(name)
		rows, _ := from.Query(ctx, `SELECT id, body, tags FROM notes ORDER BY id`)
		all, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Note])
		if err != nil {
			return 0, err
		}
		for _, n := range all {
			to := next.Owner(n.ID)
			if to == name {
				continue
			}
			notes = append(notes, row{shard: name, id: n.ID})
			if c.route.Owner(n.ID) != name {
				continue // a copy a failed Rebalance left: the owner has the note itself
			}
			if err := pgx.BeginFunc(ctx, c.shard(to), func(tx pgx.Tx) error { return writeNote(ctx, tx, n) }); err != nil {
				return 0, err
			}
			moved++
		}

		rows, _ = from.Query(ctx, `SELECT tag, note_id FROM global_tags`)
		all2, err := pgx.CollectRows(rows, pgx.RowToStructByPos[struct{ Tag, ID string }])
		if err != nil {
			return 0, err
		}
		for _, e := range all2 {
			to := next.Owner(tagKey(e.Tag))
			if to == name {
				continue
			}
			_, err := c.shard(to).Exec(ctx, `INSERT INTO global_tags (tag, note_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, e.Tag, e.ID)
			if err != nil {
				return 0, err
			}
			entries = append(entries, row{shard: name, tag: e.Tag, id: e.ID})
		}
	}

	c.mu.Lock() // waits for the reads that still use the old route: their copies are about to go
	c.route = next
	c.mu.Unlock()

	for _, n := range notes {
		if _, err := c.shard(n.shard).Exec(ctx, `DELETE FROM notes WHERE id = $1`, n.id); err != nil {
			return moved, err
		}
	}
	for _, e := range entries {
		if _, err := c.shard(e.shard).Exec(ctx, `DELETE FROM global_tags WHERE tag = $1 AND note_id = $2`, e.tag, e.id); err != nil {
			return moved, err
		}
	}
	return moved, nil
}

// dropLeftovers deletes the global index rows on a shard whose tags c.route gives to other shards: a
// Rebalance that failed partway left them, and no Put has kept them up to date since.
func (c *Cluster) dropLeftovers(ctx context.Context, name string) error {
	rows, _ := c.shard(name).Query(ctx, `SELECT DISTINCT tag FROM global_tags`)
	tags, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, t := range tags {
		if c.route.Owner(tagKey(t)) == name {
			continue
		}
		if _, err := c.shard(name).Exec(ctx, `DELETE FROM global_tags WHERE tag = $1`, t); err != nil {
			return err
		}
	}
	return nil
}
