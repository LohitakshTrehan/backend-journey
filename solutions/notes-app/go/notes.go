package main

import (
	"errors"
	"net/http"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
)

var uuidPattern = regexp.MustCompile(`^(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// jsTime is the layout of JavaScript's Date.toISOString(): UTC, milliseconds, a Z. Go formats
// fractions by cutting digits off, as JavaScript's Date does, so .123987 seconds becomes .123.
const jsTime = "2006-01-02T15:04:05.000Z07:00"

// note is the JSON the Node app sends for a note, field for field and in the same order.
type note struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Body      string   `json:"body"`
	Tags      []string `json:"tags"`
	OwnerID   *string  `json:"ownerId"` // a pointer, because notes from before Chapter 6 have no owner: null
	CreatedAt string   `json:"createdAt"`
	UpdatedAt string   `json:"updatedAt"`
}

// getNote answers GET /notes/{id}: the note if this user may read it, otherwise 404. Admins may read
// any note. A note that exists but belongs to someone else is a 404 too, never a 403, so that ids
// leak nothing.
func (s *server) getNote(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	id := r.PathValue("id")
	if !uuidPattern.MatchString(id) {
		writeError(w, http.StatusNotFound, "not_found", "No such note or route")
		return
	}
	var owner *string // nil means every owner's notes, for admins
	if u.Role != "admin" {
		owner = &u.ID
	}
	var n note
	var created, updated time.Time
	err := s.db.QueryRow(r.Context(), `
		SELECT n.id::text, n.title, n.body, n.owner_id::text, n.created_at, n.updated_at,
		       COALESCE(array_agg(t.name ORDER BY t.name) FILTER (WHERE t.name IS NOT NULL), '{}')
		FROM notes n
		LEFT JOIN note_tags nt ON nt.note_id = n.id
		LEFT JOIN tags t ON t.id = nt.tag_id
		WHERE n.id = $1 AND ($2::uuid IS NULL OR n.owner_id = $2)
		GROUP BY n.id`, id, owner).Scan(&n.ID, &n.Title, &n.Body, &n.OwnerID, &created, &updated, &n.Tags)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "No such note or route")
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n.Tags == nil {
		n.Tags = []string{} // a nil slice becomes null in JSON; the Node app sends []
	}
	n.CreatedAt = created.UTC().Format(jsTime)
	n.UpdatedAt = updated.UTC().Format(jsTime)
	writeJSON(w, http.StatusOK, n)
}
