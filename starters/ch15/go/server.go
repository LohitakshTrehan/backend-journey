package main

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Options tune the server. The zero value means no in-flight limit and no logging.
type Options struct {
	MaxInFlight int           // at most this many /notes requests at once; 0 means no limit
	MaxWait     time.Duration // how long a request may wait for a free slot before it gets a 503
	Logger      *slog.Logger  // where request logs and errors go; nil means nowhere
}

type server struct {
	db  *pgxpool.Pool
	log *slog.Logger
}

// newServer returns the service's handler: GET /health and GET /notes/{id}, the second one
// behind the same session cookie the Node app sets.
func newServer(db *pgxpool.Pool, opts Options) http.Handler {
	log := opts.Logger
	if log == nil {
		log = slog.New(slog.DiscardHandler)
	}
	s := &server{db: db, log: log}

	var notes http.Handler = s.requireUser(http.HandlerFunc(s.getNote))
	if opts.MaxInFlight > 0 {
		notes = limitInFlight(opts.MaxInFlight, opts.MaxWait)(notes)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
	mux.Handle("GET /notes/{id}", notes)
	return s.logRequests(securityHeaders(mux))
}

// securityHeaders sets the same headers as the Node app's securityHeaders() (Chapter 7) on every
// response. A middleware in Go is a function that takes a handler and returns a handler.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

// statusRecorder remembers the status a handler wrote, for the request log. Embedding the interface
// http.ResponseWriter gives it that interface's three methods, Header, Write and WriteHeader, which call
// the real writer's; it overrides only WriteHeader. The real writer's other methods, such as Flush, are
// not passed on.
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

// logRequests writes one structured log line per request, like Chapter 11's. A request whose client hung
// up before the end is a WARN line with "aborted": true, because nobody got its status.
func (s *server) logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		level, aborted := slog.LevelInfo, r.Context().Err() != nil
		if aborted {
			level = slog.LevelWarn
		}
		s.log.Log(r.Context(), level, "request", "method", r.Method, "path", r.URL.Path, "status", rec.status,
			"duration_ms", float64(time.Since(start).Microseconds())/1000, "aborted", aborted)
	})
}

// writeJSON sends v as JSON, with the same Content-Type as Express's res.json().
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v) // the status is sent already, so an error here can't change it
}

// writeError sends the Node app's error shape: {"error":{"code":...,"message":...}}.
func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": message}})
}

// fail logs an unexpected error and answers 500, as the Node app's error handler does.
func (s *server) fail(w http.ResponseWriter, r *http.Request, err error) {
	s.log.Error("request failed", "method", r.Method, "path", r.URL.Path, "error", err.Error())
	writeError(w, http.StatusInternalServerError, "internal", "Something went wrong")
}
