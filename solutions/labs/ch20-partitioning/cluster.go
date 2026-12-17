package partitioning

import (
	"context"
	"errors"
	"fmt"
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
func (c *Cluster) Put(ctx context.Context, n Note) error {
	tags := normalize(n.Tags)
	var old []string
	err := pgx.BeginFunc(ctx, c.shard(c.route.Owner(n.ID)), func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `SELECT tags FROM notes WHERE id = $1 FOR UPDATE`, n.ID).Scan(&old)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		return writeNote(ctx, tx, Note{ID: n.ID, Body: n.Body, Tags: tags})
	})
	if err != nil {
		return err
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
	for _, t := range tags {
		_, err := c.shard(c.route.Owner(tagKey(t))).Exec(ctx,
			`INSERT INTO global_tags (tag, note_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, t, n.ID)
		if err != nil {
			return err
		}
	}
	return nil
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
	n := Note{ID: id}
	err := c.shard(c.route.Owner(id)).QueryRow(ctx, `SELECT body, tags FROM notes WHERE id = $1`, id).Scan(&n.Body, &n.Tags)
	if errors.Is(err, pgx.ErrNoRows) {
		return Note{}, ErrNotFound
	}
	return n, err
}

// ByTagLocal returns the IDs of the notes with this tag, sorted, from the local indexes: it asks every
// shard at the same time, and merges their answers.
func (c *Cluster) ByTagLocal(ctx context.Context, tag string) ([]string, error) {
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
			ids = append(ids, got...)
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
	rows, _ := c.shard(c.route.Owner(tagKey(tag))).Query(ctx,
		`SELECT note_id FROM global_tags WHERE tag = $1 ORDER BY note_id`, tag)
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// Rebalance switches the cluster to next. It moves every note whose owner differs under next, with its
// local index rows, and every global index row whose tag's owner differs, then starts routing with
// next. It returns how many notes moved. Each move copies first and deletes second, so a crash
// between the two leaves a note twice, never nowhere.
func (c *Cluster) Rebalance(ctx context.Context, next Partitioner) (int, error) {
	moved := 0
	for _, name := range c.names() {
		from := c.shard(name)
		rows, _ := from.Query(ctx, `SELECT id, body, tags FROM notes ORDER BY id`)
		notes, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Note, error) {
			var n Note
			err := row.Scan(&n.ID, &n.Body, &n.Tags)
			return n, err
		})
		if err != nil {
			return moved, err
		}
		for _, n := range notes {
			to := next.Owner(n.ID)
			if to == name {
				continue
			}
			if err := pgx.BeginFunc(ctx, c.shard(to), func(tx pgx.Tx) error { return writeNote(ctx, tx, n) }); err != nil {
				return moved, err
			}
			if _, err := from.Exec(ctx, `DELETE FROM notes WHERE id = $1`, n.ID); err != nil {
				return moved, err
			}
			moved++
		}

		rows, _ = from.Query(ctx, `SELECT tag, note_id FROM global_tags`)
		entries, err := pgx.CollectRows(rows, pgx.RowToStructByPos[struct{ Tag, ID string }])
		if err != nil {
			return moved, err
		}
		for _, e := range entries {
			to := next.Owner(tagKey(e.Tag))
			if to == name {
				continue
			}
			_, err := c.shard(to).Exec(ctx, `INSERT INTO global_tags (tag, note_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, e.Tag, e.ID)
			if err != nil {
				return moved, err
			}
			if _, err := from.Exec(ctx, `DELETE FROM global_tags WHERE tag = $1 AND note_id = $2`, e.Tag, e.ID); err != nil {
				return moved, err
			}
		}
	}
	c.route = next
	return moved, nil
}
