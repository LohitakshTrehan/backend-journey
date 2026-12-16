package main

import (
	"net/http"
	"regexp"
)

var uuidPattern = regexp.MustCompile(`^(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// jsTime is the layout of JavaScript's Date.toISOString(): UTC, milliseconds, a Z. Format a time with
// t.UTC().Format(jsTime).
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

// getNote answers GET /notes/{id}, exactly as the Node app does:
//   - The note, as a note, with 200, if this user may read it. Admins may read any note.
//   - Otherwise, and for an id that isn't a UUID, 404 with
//     writeError(w, http.StatusNotFound, "not_found", "No such note or route").
//   - An unexpected database error: s.fail(w, r, err).
//
// TODO: write it. userFrom(r.Context()) is the user, and r.PathValue("id") is the id. Take the query
// from get() in store-pg.mjs, with the tags aggregated in it, and cast the uuid columns to text so they
// scan into strings. Tags must be [] in the JSON when a note has none, never null.
func (s *server) getNote(w http.ResponseWriter, r *http.Request) {
	writeError(w, http.StatusNotImplemented, "not_implemented", "getNote is not written yet")
}
