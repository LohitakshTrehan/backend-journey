package datamodels

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PgStore keeps each fact once, in its own table, and joins the tables when it reads. It is
// complete: read it as the baseline for the other two stores. COLLATE "C" compares text byte by byte,
// as they do; without it, Postgres uses the order of the database's language.
type PgStore struct {
	db *pgxpool.Pool
}

func NewPgStore(db *pgxpool.Pool) *PgStore { return &PgStore{db: db} }

const pgSchema = `
CREATE TABLE IF NOT EXISTS authors (
  id   text PRIMARY KEY,
  name text NOT NULL
);
CREATE TABLE IF NOT EXISTS notes (
  id         text PRIMARY KEY,
  author_id  text NOT NULL REFERENCES authors (id),
  title      text NOT NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS note_tags (
  note_id text NOT NULL REFERENCES notes (id),
  tag     text NOT NULL,
  PRIMARY KEY (note_id, tag)
);
CREATE INDEX IF NOT EXISTS note_tags_by_tag ON note_tags (tag, note_id);
CREATE TABLE IF NOT EXISTS comments (
  id         text PRIMARY KEY,
  note_id    text NOT NULL REFERENCES notes (id),
  author_id  text NOT NULL REFERENCES authors (id),
  text       text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_by_note ON comments (note_id, created_at, id COLLATE "C");
`

func (s *PgStore) Setup(ctx context.Context) error {
	_, err := s.db.Exec(ctx, pgSchema)
	return err
}

func (s *PgStore) CreateAuthor(ctx context.Context, a Author) error {
	_, err := s.db.Exec(ctx, `INSERT INTO authors (id, name) VALUES ($1, $2)`, a.ID, a.Name)
	return err
}

func (s *PgStore) CreateNote(ctx context.Context, n Note) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	_, err = tx.Exec(ctx, `INSERT INTO notes (id, author_id, title, body, created_at) VALUES ($1, $2, $3, $4, $5)`,
		n.ID, n.AuthorID, n.Title, n.Body, n.Created)
	if err != nil {
		return notFoundIfMissingKey(err)
	}
	if len(n.Tags) > 0 {
		_, err = tx.Exec(ctx, `INSERT INTO note_tags (note_id, tag) SELECT $1, unnest($2::text[])`, n.ID, n.Tags)
		if err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *PgStore) AddComment(ctx context.Context, c Comment) error {
	_, err := s.db.Exec(ctx, `INSERT INTO comments (id, note_id, author_id, text, created_at) VALUES ($1, $2, $3, $4, $5)`,
		c.ID, c.NoteID, c.AuthorID, c.Text, c.Created)
	return notFoundIfMissingKey(err)
}

// notFoundIfMissingKey turns a foreign key violation, a row that names a missing note or author,
// into ErrNotFound.
func notFoundIfMissingKey(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" {
		return ErrNotFound
	}
	return err
}

func (s *PgStore) NotePage(ctx context.Context, noteID string) (NotePage, error) {
	var p NotePage
	err := s.db.QueryRow(ctx, `
		SELECT n.id, n.author_id, a.name, n.title, n.body, n.created_at,
		       coalesce(array_agg(t.tag ORDER BY t.tag COLLATE "C") FILTER (WHERE t.tag IS NOT NULL), '{}')
		FROM notes n
		JOIN authors a ON a.id = n.author_id
		LEFT JOIN note_tags t ON t.note_id = n.id
		WHERE n.id = $1
		GROUP BY n.id, a.name`, noteID).
		Scan(&p.Note.ID, &p.Note.AuthorID, &p.AuthorName, &p.Note.Title, &p.Note.Body, &p.Note.Created, &p.Note.Tags)
	if errors.Is(err, pgx.ErrNoRows) {
		return NotePage{}, ErrNotFound
	}
	if err != nil {
		return NotePage{}, err
	}
	rows, err := s.db.Query(ctx, `
		SELECT c.id, c.author_id, a.name, c.text, c.created_at
		FROM comments c
		JOIN authors a ON a.id = c.author_id
		WHERE c.note_id = $1
		ORDER BY c.created_at, c.id COLLATE "C"`, noteID)
	if err != nil {
		return NotePage{}, err
	}
	p.Comments, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (PageComment, error) {
		var c PageComment
		err := row.Scan(&c.ID, &c.AuthorID, &c.AuthorName, &c.Text, &c.Created)
		return c, err
	})
	return p, err
}

func (s *PgStore) NotesByTag(ctx context.Context, tag string, limit int) ([]NoteSummary, error) {
	rows, err := s.db.Query(ctx, `
		SELECT n.id, n.title, n.author_id, a.name, n.created_at
		FROM note_tags t
		JOIN notes n ON n.id = t.note_id
		JOIN authors a ON a.id = n.author_id
		WHERE t.tag = $1
		ORDER BY n.created_at DESC, n.id COLLATE "C"
		LIMIT $2`, tag, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (NoteSummary, error) {
		var n NoteSummary
		err := row.Scan(&n.ID, &n.Title, &n.AuthorID, &n.AuthorName, &n.Created)
		return n, err
	})
}

// RenameAuthor changes one row: every page and list joins to authors, so they all show the new name.
func (s *PgStore) RenameAuthor(ctx context.Context, authorID, name string) error {
	tag, err := s.db.Exec(ctx, `UPDATE authors SET name = $2 WHERE id = $1`, authorID, name)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *PgStore) TagCounts(ctx context.Context) (map[string]int, error) {
	rows, err := s.db.Query(ctx, `SELECT tag, count(*) FROM note_tags GROUP BY tag`)
	if err != nil {
		return nil, err
	}
	counts := map[string]int{}
	var tag string
	var n int
	_, err = pgx.ForEachRow(rows, []any{&tag, &n}, func() error {
		counts[tag] = n
		return nil
	})
	return counts, err
}
