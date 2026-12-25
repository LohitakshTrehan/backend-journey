package datamodels

import (
	"context"
	"errors"

	gocql "github.com/apache/cassandra-gocql-driver/v2"
)

// CassandraStore designs one table per query. Every query names a partition key, so it reads one
// partition, and every write goes to each table that serves a query.
type CassandraStore struct {
	s *gocql.Session
}

func NewCassandraStore(s *gocql.Session) *CassandraStore { return &CassandraStore{s: s} }

// cassandraSchema is run by Setup, one statement at a time.
//
// TODO: design one table for each read, keyed by what that read knows:
//   - NotePage knows a note's ID, and needs the note, its author's name and its comments, oldest
//     first, in one query: one partition per note.
//   - NotesByTag knows a tag, and needs that tag's newest notes first, each with its author's name.
//   - RenameAuthor knows an author's ID, and must find every row that copied that author's name.
//   - TagCounts needs every tag's count, in one query.
//
// A partition key says which rows live together; clustering columns sort the rows inside a partition.
// No secondary indexes, materialized views or ALLOW FILTERING: the tests check.
var cassandraSchema = []string{
	`CREATE TABLE IF NOT EXISTS authors (
	   id text PRIMARY KEY,
	   name text)`,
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

var errCassandraNotWritten = errors.New("not written yet")

// TODO: read the author's name (Query(...).ScanContext returns gocql.ErrNotFound when there's no
// row), then write the note to every table that serves a read, in one logged batch:
// s.s.Batch(gocql.LoggedBatch), .Query(...) for each statement, then .ExecContext(ctx). Counter
// updates can't share a batch with other writes: send them in one of their own, gocql.CounterBatch.
func (s *CassandraStore) CreateNote(ctx context.Context, n Note) error {
	return errCassandraNotWritten
}

// TODO: there are no foreign keys. Check that the author and the note exist, then write the comment
// to each table that needs it.
func (s *CassandraStore) AddComment(ctx context.Context, c Comment) error {
	return errCassandraNotWritten
}

// TODO: one query on the note's partition, read with IterContext, Scan in a loop, and Close.
func (s *CassandraStore) NotePage(ctx context.Context, noteID string) (NotePage, error) {
	return NotePage{}, errCassandraNotWritten
}

// TODO: one query on the tag's partition, with LIMIT.
func (s *CassandraStore) NotesByTag(ctx context.Context, tag string, limit int) ([]NoteSummary, error) {
	return nil, errCassandraNotWritten
}

// TODO: an UPDATE is an upsert, so check the author exists first. Then find every row that copied
// the name, and rewrite them in logged batches of at most 50 statements: Cassandra refuses a batch
// over 50 KiB that touches more than one partition.
func (s *CassandraStore) RenameAuthor(ctx context.Context, authorID, name string) error {
	return errCassandraNotWritten
}

// TODO: one query, on one partition.
func (s *CassandraStore) TagCounts(ctx context.Context) (map[string]int, error) {
	return nil, errCassandraNotWritten
}
