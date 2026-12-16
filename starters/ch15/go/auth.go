package main

import (
	"context"
	"net/http"
)

// user is who a session belongs to.
type user struct {
	ID    string
	Email string
	Role  string // "user" or "admin"
}

// ctxKey is the key under which requireUser stores the user in the request's context. An unexported
// type means no other package can read or overwrite the value by accident.
type ctxKey struct{}

// userFrom returns the user that requireUser stored, or nil.
func userFrom(ctx context.Context) *user {
	u, _ := ctx.Value(ctxKey{}).(*user)
	return u
}

// TODO: write userForToken(ctx, token), which looks a session token up the way the Node app's
// userForToken does (auth.mjs, Chapter 10). Only a SHA-256 hash of the token is stored: hash it with
// crypto/sha256, and pass the hash's bytes as the query's parameter. Accept only a session that hasn't
// expired. Join users, and scan id (cast to text), email and role into a user. Return (nil, nil) when
// there's no such session: QueryRow(...).Scan(...) then returns an error that matches
// errors.Is(err, pgx.ErrNoRows).

// requireUser answers 401 unless the sid cookie names a live session. Otherwise it calls next with
// the user in the request's context.
func (s *server) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// TODO: read the sid cookie with r.Cookie, look its user up with userForToken, and then:
		//   - an error from the database: s.fail(w, r, err), which logs it and answers 500
		//   - no user: writeError(w, http.StatusUnauthorized, "unauthenticated", "Sign in first")
		//   - a user: next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, u)))
		writeError(w, http.StatusNotImplemented, "not_implemented", "requireUser is not written yet")
	})
}
