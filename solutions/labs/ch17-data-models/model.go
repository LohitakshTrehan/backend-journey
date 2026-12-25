// Package datamodels stores one small app three ways: notes, with their authors, tags and comments,
// in Postgres (relational), in MongoDB (documents) and in Cassandra (wide-column). Each store
// implements Store, and the same tests run against all three.
package datamodels

import (
	"context"
	"errors"
	"time"
)

// ErrNotFound means a note or an author that a call names doesn't exist.
var ErrNotFound = errors.New("not found")

type Author struct {
	ID   string
	Name string
}

type Note struct {
	ID       string
	AuthorID string
	Title    string
	Body     string   // at most 10,000 characters, as in the notes app
	Tags     []string // sorted, without duplicates
	Created  time.Time
}

type Comment struct {
	ID       string
	NoteID   string
	AuthorID string
	Text     string
	Created  time.Time
}

// NotePage is everything a note's page shows: the note, its author's name, and its comments.
type NotePage struct {
	Note       Note
	AuthorName string
	Comments   []PageComment // oldest first; comments made at the same time are ordered by ID
}

type PageComment struct {
	ID         string
	AuthorID   string
	AuthorName string
	Text       string
	Created    time.Time
}

// NoteSummary is one line of a list of notes.
type NoteSummary struct {
	ID         string
	Title      string
	AuthorID   string
	AuthorName string
	Created    time.Time
}

// Store is what the app needs from its database. Times have millisecond precision, the finest that
// MongoDB and Cassandra keep. IDs are compared byte by byte, and each is new: what a repeated one does
// differs from store to store.
type Store interface {
	// Setup creates the tables, collections and indexes the store needs. Running it again is harmless.
	Setup(ctx context.Context) error
	CreateAuthor(ctx context.Context, a Author) error
	// CreateNote stores n. It returns ErrNotFound, and stores nothing, if n's author doesn't exist.
	CreateNote(ctx context.Context, n Note) error
	// AddComment adds c to its note. It returns ErrNotFound, and stores nothing, if the note or the
	// comment's author doesn't exist.
	AddComment(ctx context.Context, c Comment) error
	// NotePage returns everything a note's page shows. It returns ErrNotFound if the note doesn't exist.
	NotePage(ctx context.Context, noteID string) (NotePage, error)
	// NotesByTag returns up to limit notes that carry tag, from every author, newest first. Notes
	// made at the same time are ordered by ID. The limit is at least 1.
	NotesByTag(ctx context.Context, tag string, limit int) ([]NoteSummary, error)
	// RenameAuthor changes an author's name everywhere it shows: on their notes, on their comments,
	// and in lists. It returns ErrNotFound if the author doesn't exist.
	RenameAuthor(ctx context.Context, authorID, name string) error
	// TagCounts returns how many notes carry each tag.
	TagCounts(ctx context.Context) (map[string]int, error)
}
