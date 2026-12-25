package datamodels

import (
	"context"
	"errors"
	"time"

	gocql "github.com/apache/cassandra-gocql-driver/v2"
)

// CassandraStore designs one table per query. Every query names a partition key, so it reads one
// partition, and every write goes to each table that serves a query.
type CassandraStore struct {
	s *gocql.Session
}

func NewCassandraStore(s *gocql.Session) *CassandraStore { return &CassandraStore{s: s} }

var cassandraSchema = []string{
	`CREATE TABLE IF NOT EXISTS authors (
	   id text PRIMARY KEY,
	   name text)`,
	// One partition per note: the note's own fields once, as static columns, then one row per comment.
	`CREATE TABLE IF NOT EXISTS note_pages (
	   note_id text,
	   comment_created timestamp,
	   comment_id text,
	   author_id text STATIC,
	   author_name text STATIC,
	   title text STATIC,
	   body text STATIC,
	   tags set<text> STATIC,
	   created timestamp STATIC,
	   comment_author_id text,
	   comment_author_name text,
	   comment_text text,
	   PRIMARY KEY (note_id, comment_created, comment_id))`,
	`CREATE TABLE IF NOT EXISTS notes_by_tag (
	   tag text,
	   created timestamp,
	   note_id text,
	   title text,
	   author_id text,
	   author_name text,
	   PRIMARY KEY (tag, created, note_id))
	 WITH CLUSTERING ORDER BY (created DESC, note_id ASC)`,
	// The next two tables serve RenameAuthor: they find every row that copied an author's name.
	`CREATE TABLE IF NOT EXISTS notes_by_author (
	   author_id text,
	   created timestamp,
	   note_id text,
	   tags set<text>,
	   PRIMARY KEY (author_id, created, note_id))`,
	`CREATE TABLE IF NOT EXISTS comments_by_author (
	   author_id text,
	   note_id text,
	   comment_created timestamp,
	   comment_id text,
	   PRIMARY KEY (author_id, note_id, comment_created, comment_id))`,
	// Every tag's count, in one partition, so TagCounts reads one partition too. The price: every
	// CreateNote with tags writes to that one partition, a hot spot once notes arrive quickly.
	`CREATE TABLE IF NOT EXISTS tag_counts (
	   scope text,
	   tag text,
	   notes counter,
	   PRIMARY KEY (scope, tag))`,
}

func (s *CassandraStore) Setup(ctx context.Context) error {
	for _, stmt := range cassandraSchema {
		if err := s.s.Query(stmt).ExecContext(ctx); err != nil {
			return err
		}
	}
	return nil
}

func (s *CassandraStore) CreateAuthor(ctx context.Context, a Author) error {
	return s.s.Query(`INSERT INTO authors (id, name) VALUES (?, ?)`, a.ID, a.Name).ExecContext(ctx)
}

func (s *CassandraStore) authorName(ctx context.Context, id string) (string, error) {
	var name string
	err := s.s.Query(`SELECT name FROM authors WHERE id = ?`, id).ScanContext(ctx, &name)
	if errors.Is(err, gocql.ErrNotFound) {
		return "", ErrNotFound
	}
	return name, err
}

func (s *CassandraStore) CreateNote(ctx context.Context, n Note) error {
	name, err := s.authorName(ctx, n.AuthorID)
	if err != nil {
		return err
	}
	// The batch holds the note's body, at most 10,000 characters or about 30 KB, so it stays under the 50 KiB
	// that Cassandra allows. Longer bodies would need a write of their own, before this batch.
	b := s.s.Batch(gocql.LoggedBatch)
	b.Query(`INSERT INTO note_pages (note_id, author_id, author_name, title, body, tags, created) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		n.ID, n.AuthorID, name, n.Title, n.Body, n.Tags, n.Created)
	b.Query(`INSERT INTO notes_by_author (author_id, created, note_id, tags) VALUES (?, ?, ?, ?)`,
		n.AuthorID, n.Created, n.ID, n.Tags)
	for _, tag := range n.Tags {
		b.Query(`INSERT INTO notes_by_tag (tag, created, note_id, title, author_id, author_name) VALUES (?, ?, ?, ?, ?, ?)`,
			tag, n.Created, n.ID, n.Title, n.AuthorID, name)
	}
	if err := b.ExecContext(ctx); err != nil {
		return err
	}
	if len(n.Tags) == 0 {
		return nil
	}
	// Counters can't share a batch with other writes, and a retried increment counts twice.
	counts := s.s.Batch(gocql.CounterBatch)
	for _, tag := range n.Tags {
		counts.Query(`UPDATE tag_counts SET notes = notes + 1 WHERE scope = 'all' AND tag = ?`, tag)
	}
	return counts.ExecContext(ctx)
}

func (s *CassandraStore) AddComment(ctx context.Context, c Comment) error {
	name, err := s.authorName(ctx, c.AuthorID)
	if err != nil {
		return err
	}
	// No foreign keys: an insert would make a partition for a note that doesn't exist, so check first.
	var created time.Time
	err = s.s.Query(`SELECT created FROM note_pages WHERE note_id = ? LIMIT 1`, c.NoteID).ScanContext(ctx, &created)
	if errors.Is(err, gocql.ErrNotFound) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	return s.s.Batch(gocql.LoggedBatch).
		Query(`INSERT INTO note_pages (note_id, comment_created, comment_id, comment_author_id, comment_author_name, comment_text) VALUES (?, ?, ?, ?, ?, ?)`,
			c.NoteID, c.Created, c.ID, c.AuthorID, name, c.Text).
		Query(`INSERT INTO comments_by_author (author_id, note_id, comment_created, comment_id) VALUES (?, ?, ?, ?)`,
			c.AuthorID, c.NoteID, c.Created, c.ID).
		ExecContext(ctx)
}

func (s *CassandraStore) NotePage(ctx context.Context, noteID string) (NotePage, error) {
	iter := s.s.Query(`SELECT author_id, author_name, title, body, tags, created,
	                          comment_id, comment_author_id, comment_author_name, comment_text, comment_created
	                   FROM note_pages WHERE note_id = ?`, noteID).IterContext(ctx)
	p := NotePage{Note: Note{ID: noteID}}
	var c PageComment
	for iter.Scan(&p.Note.AuthorID, &p.AuthorName, &p.Note.Title, &p.Note.Body, &p.Note.Tags, &p.Note.Created,
		&c.ID, &c.AuthorID, &c.AuthorName, &c.Text, &c.Created) {
		if c.ID != "" { // a note without comments comes back as one row of its static columns
			p.Comments = append(p.Comments, c)
		}
		c = PageComment{}
	}
	if err := iter.Close(); err != nil {
		return NotePage{}, err
	}
	if p.Note.Created.IsZero() {
		return NotePage{}, ErrNotFound
	}
	return p, nil
}

func (s *CassandraStore) NotesByTag(ctx context.Context, tag string, limit int) ([]NoteSummary, error) {
	iter := s.s.Query(`SELECT note_id, title, author_id, author_name, created FROM notes_by_tag WHERE tag = ? LIMIT ?`,
		tag, limit).IterContext(ctx)
	notes := []NoteSummary{}
	var n NoteSummary
	for iter.Scan(&n.ID, &n.Title, &n.AuthorID, &n.AuthorName, &n.Created) {
		notes = append(notes, n)
	}
	return notes, iter.Close()
}

// renameBatch is how many statements RenameAuthor sends in one batch. By default Cassandra warns
// about a batch of several partitions over 5 KiB and refuses one over 50 KiB, and 100 of these
// statements made 6.6 KiB.
const renameBatch = 50

// RenameAuthor finds every row that copied the name, through the two lookup tables, and rewrites
// them in logged batches of renameBatch statements. Each batch is applied whole, eventually, but a
// rename that fails between batches leaves some copies old: it returns the error, and running it
// again finishes the job, since every statement only sets a value.
func (s *CassandraStore) RenameAuthor(ctx context.Context, authorID, name string) error {
	if _, err := s.authorName(ctx, authorID); err != nil {
		return err // an UPDATE is an upsert: without this check, it would create the author
	}
	type stmt struct {
		cql  string
		args []any
	}
	stmts := []stmt{{`UPDATE authors SET name = ? WHERE id = ?`, []any{name, authorID}}}

	notes := s.s.Query(`SELECT note_id, created, tags FROM notes_by_author WHERE author_id = ?`, authorID).IterContext(ctx)
	var noteID string
	var created time.Time
	var tags []string
	for notes.Scan(&noteID, &created, &tags) {
		stmts = append(stmts, stmt{`UPDATE note_pages SET author_name = ? WHERE note_id = ?`, []any{name, noteID}})
		for _, tag := range tags {
			stmts = append(stmts, stmt{`UPDATE notes_by_tag SET author_name = ? WHERE tag = ? AND created = ? AND note_id = ?`,
				[]any{name, tag, created, noteID}})
		}
		tags = nil
	}
	if err := notes.Close(); err != nil {
		return err
	}

	comments := s.s.Query(`SELECT note_id, comment_created, comment_id FROM comments_by_author WHERE author_id = ?`, authorID).IterContext(ctx)
	var commentID string
	for comments.Scan(&noteID, &created, &commentID) {
		stmts = append(stmts, stmt{`UPDATE note_pages SET comment_author_name = ? WHERE note_id = ? AND comment_created = ? AND comment_id = ?`,
			[]any{name, noteID, created, commentID}})
	}
	if err := comments.Close(); err != nil {
		return err
	}

	for start := 0; start < len(stmts); start += renameBatch {
		b := s.s.Batch(gocql.LoggedBatch)
		for _, st := range stmts[start:min(start+renameBatch, len(stmts))] {
			b.Query(st.cql, st.args...)
		}
		if err := b.ExecContext(ctx); err != nil {
			return err
		}
	}
	return nil
}

func (s *CassandraStore) TagCounts(ctx context.Context) (map[string]int, error) {
	iter := s.s.Query(`SELECT tag, notes FROM tag_counts WHERE scope = 'all'`).IterContext(ctx)
	counts := map[string]int{}
	var tag string
	var n int
	for iter.Scan(&tag, &n) {
		counts[tag] = n
	}
	return counts, iter.Close()
}
