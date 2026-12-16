package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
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

// userForToken looks a session token up the way the Node app's userForToken does: only a SHA-256 hash
// of the token is stored, so hash it, and accept only a session that hasn't expired. It returns
// (nil, nil) when there's no such session.
func (s *server) userForToken(ctx context.Context, token string) (*user, error) {
	if token == "" {
		return nil, nil
	}
	hash := sha256.Sum256([]byte(token))
	var u user
	err := s.db.QueryRow(ctx, `
		SELECT u.id::text, u.email, u.role
		FROM sessions s JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1 AND s.expires_at > now()`, hash[:]).Scan(&u.ID, &u.Email, &u.Role)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &u, nil
}

// requireUser answers 401 unless the sid cookie names a live session. Otherwise it calls next with
// the user in the request's context.
func (s *server) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var token string
		if c, err := r.Cookie("sid"); err == nil {
			token = c.Value
		}
		u, err := s.userForToken(r.Context(), token)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if u == nil {
			writeError(w, http.StatusUnauthorized, "unauthenticated", "Sign in first")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, u)))
	})
}
