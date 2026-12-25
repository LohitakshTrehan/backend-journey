package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// testDB is this package's own database, made fresh for every run by TestMain.
var (
	testDB    *pgxpool.Pool
	testDBURL string
)

// TestMain runs once, before the tests: it makes an empty database named after TEST_DATABASE_URL's,
// such as notes_test_ch15_go, and runs the notes app's migrations in it. Like test/db.mjs, it never
// writes to the base database itself.
func TestMain(m *testing.M) {
	// pgx returns times in time.Local, which is UTC on most servers but not on your laptop. Test in
	// India's zone, so a time that isn't converted to UTC shows up here, not in production.
	time.Local = time.FixedZone("UTC+5:30", 5*60*60+30*60)
	ctx := context.Background()
	base := os.Getenv("TEST_DATABASE_URL")
	if base == "" {
		base = "postgres://localhost/notes_test"
	}
	var err error
	testDBURL, err = freshDatabase(ctx, base, "ch15_go")
	if err == nil {
		err = migrate(ctx, testDBURL, filepath.Join("..", "migrations"))
	}
	if err == nil {
		testDB, err = pgxpool.New(ctx, testDBURL)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "test database setup failed: %v\nIs Postgres running, and does TEST_DATABASE_URL (%s) point at it?\n", err, base)
		os.Exit(1)
	}
	code := m.Run()
	testDB.Close()
	os.Exit(code)
}

// freshDatabase drops and recreates <base database>_<name>, and returns its URL.
func freshDatabase(ctx context.Context, base, name string) (string, error) {
	u, err := url.Parse(base)
	if err != nil {
		return "", err
	}
	db := strings.TrimPrefix(u.Path, "/") + "_" + name
	admin, err := pgx.Connect(ctx, base)
	if err != nil {
		return "", err
	}
	defer admin.Close(ctx)
	ident := pgx.Identifier{db}.Sanitize()
	if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+ident+" WITH (FORCE)"); err != nil {
		return "", err
	}
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+ident); err != nil {
		return "", err
	}
	u.Path = "/" + db
	return u.String(), nil
}

// migrate runs every .sql file in dir, in name order, as migrate.mjs does.
func migrate(ctx context.Context, dbURL, dir string) error {
	files, err := filepath.Glob(filepath.Join(dir, "*.sql"))
	if err != nil {
		return err
	}
	sort.Strings(files)
	conn, err := pgx.Connect(ctx, dbURL)
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	for _, f := range files {
		sql, err := os.ReadFile(f)
		if err != nil {
			return err
		}
		// PgConn().Exec sends the file as one simple query, so it may hold several statements.
		if _, err := conn.PgConn().Exec(ctx, string(sql)).ReadAll(); err != nil {
			return fmt.Errorf("%s: %w", f, err)
		}
	}
	return nil
}

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// newUser adds a user with the given role and a live session, and returns the user's id and the
// session's token, the value of the sid cookie.
func newUser(t *testing.T, role string) (id, token string) {
	t.Helper()
	ctx := context.Background()
	email := "go-" + randomHex(6) + "@example.com"
	if err := testDB.QueryRow(ctx, `INSERT INTO users (email, role) VALUES ($1, $2) RETURNING id::text`, email, role).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id, newSession(t, id, "7 days")
}

// newSession adds a session for userID that expires after the given interval (negative: already
// expired), and returns its token. Only the token's SHA-256 is stored, as auth.mjs does.
func newSession(t *testing.T, userID, expiresIn string) string {
	t.Helper()
	raw := make([]byte, 32)
	rand.Read(raw)
	token := base64.RawURLEncoding.EncodeToString(raw)
	hash := sha256.Sum256([]byte(token))
	if _, err := testDB.Exec(context.Background(),
		`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3::interval)`, hash[:], userID, expiresIn); err != nil {
		t.Fatal(err)
	}
	return token
}

// newNote adds a note with fixed times and the given tags, and returns its id. ownerID "" means a
// note with no owner, as notes from before Chapter 6 have.
func newNote(t *testing.T, ownerID, title, body string, tags []string, created, updated string) string {
	t.Helper()
	ctx := context.Background()
	var owner *string
	if ownerID != "" {
		owner = &ownerID
	}
	var id string
	if err := testDB.QueryRow(ctx, `INSERT INTO notes (title, body, owner_id, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5) RETURNING id::text`, title, body, owner, created, updated).Scan(&id); err != nil {
		t.Fatal(err)
	}
	for _, name := range tags {
		var tagID int
		if err := testDB.QueryRow(ctx, `INSERT INTO tags (name) VALUES ($1)
			ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`, name).Scan(&tagID); err != nil {
			t.Fatal(err)
		}
		if _, err := testDB.Exec(ctx, `INSERT INTO note_tags (note_id, tag_id) VALUES ($1, $2)`, id, tagID); err != nil {
			t.Fatal(err)
		}
	}
	return id
}

// newPool returns a connection pool for one test's service, with at most max connections. When the
// test ends, every connection must be back in it. The tests' own queries use testDB, so a service that
// loses connections can't hang them.
func newPool(t *testing.T, max int32) *pgxpool.Pool {
	t.Helper()
	config, err := pgxpool.ParseConfig(testDBURL)
	if err != nil {
		t.Fatal(err)
	}
	config.MaxConns = max
	config.ConnConfig.Tracer = placeholders{t}
	db, err := pgxpool.NewWithConfig(context.Background(), config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		closed := make(chan struct{})
		go func() { db.Close(); close(closed) }() // Close waits for every connection to come back
		select {
		case <-closed:
		case <-time.After(2 * time.Second):
			t.Errorf("2 s after the test ended, the service still held %d of its pool's connections: release what Acquire returns, and close the rows of a Query, in a defer", db.Stat().AcquiredConns())
		}
	})
	return db
}

// placeholders checks that no statement has an id written into its text: values go in as parameters.
type placeholders struct{ t *testing.T }

var idInSQL = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-`)

func (p placeholders) TraceQueryStart(ctx context.Context, _ *pgx.Conn, q pgx.TraceQueryStartData) context.Context {
	if idInSQL.MatchString(q.SQL) {
		p.t.Errorf("a statement has an id in its text. Pass it as a parameter, $1, so that no request can write SQL: %s", q.SQL)
	}
	return ctx
}

func (placeholders) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

// serve starts a test server for h, and returns its base URL.
func serve(t *testing.T, h http.Handler) string {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(func() {
		closed := make(chan struct{})
		go func() { srv.Close(); close(closed) }() // Close waits for every request to finish
		select {
		case <-closed:
		case <-time.After(2 * time.Second):
			t.Errorf("2 s after the test ended, a request was still in the service: is a slot given back before it was taken?")
		}
	})
	return srv.URL
}

// startServer runs the Go service against the test database, and returns its base URL.
func startServer(t *testing.T) string {
	t.Helper()
	return serve(t, newServer(newPool(t, 4), Options{}))
}

// reply is what a request got back.
type reply struct {
	status int
	header http.Header
	body   string
}

var client = &http.Client{Timeout: 5 * time.Second}

// fetch sends GET base+path, with the sid cookie when token isn't empty. It's safe to call from any
// goroutine, because it returns its error instead of failing the test.
func fetch(base, path, token string) (reply, error) {
	req, err := http.NewRequest(http.MethodGet, base+path, nil)
	if err != nil {
		return reply{}, err
	}
	if token != "" {
		// A browser sends every cookie it has, and some have a name like ours.
		req.AddCookie(&http.Cookie{Name: "theme", Value: "dark"})
		req.AddCookie(&http.Cookie{Name: "sid2", Value: "another"})
		req.AddCookie(&http.Cookie{Name: "sid", Value: token})
		req.AddCookie(&http.Cookie{Name: "old_sid", Value: "another"})
	}
	res, err := client.Do(req)
	if err != nil {
		return reply{}, err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	return reply{res.StatusCode, res.Header, string(body)}, err
}

// get is fetch for the test's own goroutine: it fails the test on an error.
func get(t *testing.T, base, path, token string) reply {
	t.Helper()
	r, err := fetch(base, path, token)
	if err != nil {
		t.Fatalf("GET %s: %v", path, err)
	}
	return r
}

// waitFor polls cond for up to 2 seconds.
func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	for deadline := time.Now().Add(2 * time.Second); time.Now().Before(deadline); time.Sleep(time.Millisecond) {
		if cond() {
			return
		}
	}
	t.Fatalf("timed out waiting for %s", what)
}
