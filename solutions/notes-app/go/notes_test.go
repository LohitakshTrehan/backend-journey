package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	unauthenticated = `{"error":{"code":"unauthenticated","message":"Sign in first"}}`
	notFound        = `{"error":{"code":"not_found","message":"No such note or route"}}`
)

// assertJSON fails unless body is the same JSON value as want: same fields and values, in any order.
func assertJSON(t *testing.T, label, body, want string) {
	t.Helper()
	var got, exp any
	if err := json.Unmarshal([]byte(body), &got); err != nil {
		t.Fatalf("%s: the body is not JSON: %q", label, body)
	}
	if err := json.Unmarshal([]byte(want), &exp); err != nil {
		t.Fatalf("%s: bad expectation %q", label, want)
	}
	if !reflect.DeepEqual(got, exp) {
		t.Fatalf("%s:\n got %s\nwant %s", label, strings.TrimSpace(body), want)
	}
}

func TestNotesNeedALiveSession(t *testing.T) {
	base := startServer(t)
	owner, _ := newUser(t, "user")
	id := newNote(t, owner, "Secret", "", nil, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
	expired := newSession(t, owner, "-1 hour")
	for _, c := range []struct{ label, token string }{
		{"no cookie", ""},
		{"a token no session has", "not-a-real-token"},
		{"an expired session", expired},
	} {
		r := get(t, base, "/notes/"+id, c.token)
		if r.status != http.StatusUnauthorized {
			t.Fatalf("%s: got %d, want 401", c.label, r.status)
		}
		assertJSON(t, c.label, r.body, unauthenticated)
	}
}

func TestYourOwnNote(t *testing.T) {
	base := startServer(t)
	owner, token := newUser(t, "user")
	id := newNote(t, owner, "Go in a week", "goroutines, channels", []string{"study", "go"},
		"2026-12-01 10:00:00.250+00", "2026-12-02 11:30:00+00")
	r := get(t, base, "/notes/"+id, token)
	if r.status != http.StatusOK {
		t.Fatalf("got %d, want 200: %s", r.status, r.body)
	}
	assertJSON(t, "your own note", r.body, fmt.Sprintf(`{"id":%q,"title":"Go in a week","body":"goroutines, channels",
		"tags":["go","study"],"ownerId":%q,"createdAt":"2026-12-01T10:00:00.250Z","updatedAt":"2026-12-02T11:30:00.000Z"}`, id, owner))
}

func TestANoteWithoutTagsHasAnEmptyList(t *testing.T) {
	base := startServer(t)
	owner, token := newUser(t, "user")
	id := newNote(t, owner, "Untagged", "", nil, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
	r := get(t, base, "/notes/"+id, token)
	if !strings.Contains(r.body, `"tags":[]`) {
		t.Fatalf(`tags must be [] as in the Node app, not null or missing: %s (a nil slice marshals as null)`, r.body)
	}
}

func TestTimesLookLikeJavaScripts(t *testing.T) {
	base := startServer(t)
	owner, token := newUser(t, "user")
	// Postgres keeps microseconds; JavaScript's Date keeps milliseconds and drops the rest.
	id := newNote(t, owner, "Precise", "", nil, "2026-12-16 10:00:00.123987+00", "2026-12-16 23:59:59.999999+00")
	r := get(t, base, "/notes/"+id, token)
	var n struct{ CreatedAt, UpdatedAt string }
	json.Unmarshal([]byte(r.body), &n)
	if n.CreatedAt != "2026-12-16T10:00:00.123Z" || n.UpdatedAt != "2026-12-16T23:59:59.999Z" {
		t.Fatalf("createdAt %q and updatedAt %q: want 2026-12-16T10:00:00.123Z and 2026-12-16T23:59:59.999Z, "+
			"like toISOString(): UTC, exactly three digits, cut rather than rounded", n.CreatedAt, n.UpdatedAt)
	}
}

func TestSomeoneElsesNoteIsNotFound(t *testing.T) {
	base := startServer(t)
	owner, _ := newUser(t, "user")
	_, otherToken := newUser(t, "user")
	id := newNote(t, owner, "Mine", "", nil, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
	r := get(t, base, "/notes/"+id, otherToken)
	if r.status != http.StatusNotFound {
		t.Fatalf("another user's note: got %d, want 404 (a 403 would tell them the id exists)", r.status)
	}
	assertJSON(t, "another user's note", r.body, notFound)
}

func TestAnAdminReadsAnyNote(t *testing.T) {
	base := startServer(t)
	owner, _ := newUser(t, "user")
	_, adminToken := newUser(t, "admin")
	id := newNote(t, owner, "Theirs", "", nil, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
	if r := get(t, base, "/notes/"+id, adminToken); r.status != http.StatusOK {
		t.Fatalf("an admin reading a user's note: got %d, want 200", r.status)
	}
	orphan := newNote(t, "", "From before Chapter 6", "", nil, "2026-01-01 00:00:00+00", "2026-01-01 00:00:00+00")
	r := get(t, base, "/notes/"+orphan, adminToken)
	if r.status != http.StatusOK || !strings.Contains(r.body, `"ownerId":null`) {
		t.Fatalf("an admin reading a note with no owner: got %d %s, want 200 with \"ownerId\":null", r.status, r.body)
	}
}

func TestAMalformedIDIsNotFound(t *testing.T) {
	base := startServer(t)
	owner, token := newUser(t, "user")
	for _, bad := range []string{"not-a-uuid", "123", "00000000-0000-0000-0000-00000000000g"} {
		r := get(t, base, "/notes/"+bad, token)
		if r.status != http.StatusNotFound {
			t.Fatalf("GET /notes/%s: got %d, want 404. Postgres rejects a malformed uuid with an error, so check the id first", bad, r.status)
		}
		assertJSON(t, "malformed id "+bad, r.body, notFound)
	}
	id := newNote(t, owner, "Upper", "", nil, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
	if r := get(t, base, "/notes/"+strings.ToUpper(id), token); r.status != http.StatusOK {
		t.Fatalf("an upper-case id: got %d, want 200, as in the Node app", r.status)
	}
}

func TestSecurityHeaders(t *testing.T) {
	base := startServer(t)
	_, token := newUser(t, "user")
	r := get(t, base, "/notes/00000000-0000-0000-0000-000000000000", token)
	if r.status != http.StatusNotFound {
		t.Fatalf("an id nobody has: got %d, want 404", r.status)
	}
	want := map[string]string{
		"Content-Type":               "application/json; charset=utf-8",
		"X-Content-Type-Options":     "nosniff",
		"Referrer-Policy":            "strict-origin-when-cross-origin",
		"Strict-Transport-Security":  "max-age=31536000; includeSubDomains",
		"Cross-Origin-Opener-Policy": "same-origin",
	}
	for name, value := range want {
		if got := r.header.Get(name); got != value {
			t.Errorf("%s: got %q, want %q", name, got, value)
		}
	}
	if !strings.Contains(r.header.Get("Content-Security-Policy"), "default-src 'self'") {
		t.Errorf("Content-Security-Policy: got %q", r.header.Get("Content-Security-Policy"))
	}
}

func TestManyReadsAtOnce(t *testing.T) {
	base := startServer(t)
	owner, token := newUser(t, "user")
	id := newNote(t, owner, "Popular", "read me", []string{"hot"}, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
	var wg sync.WaitGroup
	bodies := make([]string, 50)
	statuses := make([]int, 50)
	for i := range 50 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := fetch(base, "/notes/"+id, token)
			if err != nil {
				r.body = err.Error()
			}
			statuses[i], bodies[i] = r.status, r.body
		}()
	}
	wg.Wait()
	for i := range 50 {
		if statuses[i] != http.StatusOK || bodies[i] != bodies[0] {
			t.Fatalf("read %d of 50 at once: got %d %s, want 200 and the same body as the first", i, statuses[i], bodies[i])
		}
	}
}

func TestADatabaseErrorIsA500(t *testing.T) {
	owner, token := newUser(t, "user")
	endless := newNote(t, owner, "Endless", "", nil, "infinity", "infinity") // Postgres stores it; Go can't scan it
	broken, err := pgxpool.New(context.Background(), testDBURL)
	if err != nil {
		t.Fatal(err)
	}
	broken.Close() // every query on a closed pool fails
	for _, c := range []struct {
		name string
		db   *pgxpool.Pool
		path string
	}{
		{"with the database down", broken, "/notes/00000000-0000-0000-0000-000000000000"},
		{"for a note whose time can't be read", testDB, "/notes/" + endless},
	} {
		var logs lockedBuffer
		srv := httptest.NewServer(newServer(c.db, Options{Logger: slog.New(slog.NewJSONHandler(&logs, nil))}))
		r := get(t, srv.URL, c.path, token)
		srv.Close()
		if r.status != http.StatusInternalServerError {
			t.Fatalf("%s: got %d, want 500. A database error is not \"no such session\" or \"no such note\": pass it to s.fail", c.name, r.status)
		}
		assertJSON(t, c.name, r.body, `{"error":{"code":"internal","message":"Something went wrong"}}`)
		if !strings.Contains(logs.String(), `"level":"ERROR"`) {
			t.Fatalf("%s: a 500, but nothing logged at ERROR. Use s.fail, which logs the error, so someone can find out what broke", c.name)
		}
	}
}

func TestTheLimitGuardsNotesButNotHealth(t *testing.T) {
	srv := httptest.NewServer(newServer(testDB, Options{MaxInFlight: 1, MaxWait: 50 * time.Millisecond}))
	t.Cleanup(srv.Close)
	owner, token := newUser(t, "user")
	id := newNote(t, owner, "Held", "", nil, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
	ctx := context.Background()
	tx, err := testDB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, "LOCK TABLE notes IN ACCESS EXCLUSIVE MODE"); err != nil {
		t.Fatal(err)
	}
	first := make(chan reply, 1)
	go func() {
		r, err := fetch(srv.URL, "/notes/"+id, token)
		if err != nil {
			r = reply{status: -1, body: err.Error()}
		}
		first <- r
	}()
	waitFor(t, "the first note request to wait on the locked notes table", func() bool {
		var waiting int
		tx.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'`).Scan(&waiting)
		return waiting > 0
	})
	if r := get(t, srv.URL, "/health", ""); r.status != http.StatusOK {
		t.Fatalf("/health got %d while the only slot was taken: keep it outside the limit, so a load balancer doesn't take a busy copy for a dead one", r.status)
	}
	impatient := &http.Client{Timeout: time.Second}
	req, _ := http.NewRequest(http.MethodGet, srv.URL+"/notes/"+id, nil)
	req.AddCookie(&http.Cookie{Name: "sid", Value: token})
	res, err := impatient.Do(req)
	if err != nil {
		t.Fatalf("a second note request, with a limit of 1 and the slot taken, got no answer within 1 s: is newServer wrapping the note route in limitInFlight?")
	}
	res.Body.Close()
	if res.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("a second note request, with a limit of 1 and the slot taken: got %d, want 503", res.StatusCode)
	}
	tx.Rollback(ctx)
	if r := <-first; r.status != http.StatusOK {
		t.Fatalf("the first note request, once the table was free: got %d %s, want 200", r.status, r.body)
	}
}

func TestAQueryStopsWhenItsClientHangsUp(t *testing.T) {
	for _, table := range []string{"sessions", "notes"} {
		t.Run(table, func(t *testing.T) {
			base := startServer(t)
			owner, token := newUser(t, "user")
			id := newNote(t, owner, "Locked", "", nil, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
			ctx := context.Background()
			tx, err := testDB.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			if _, err := tx.Exec(ctx, "LOCK TABLE "+table+" IN ACCESS EXCLUSIVE MODE"); err != nil {
				t.Fatal(err)
			}
			impatient := &http.Client{Timeout: 100 * time.Millisecond}
			req, _ := http.NewRequest(http.MethodGet, base+"/notes/"+id, nil)
			req.AddCookie(&http.Cookie{Name: "sid", Value: token})
			if res, err := impatient.Do(req); err == nil {
				res.Body.Close()
				t.Fatalf("got an answer while the %s table was locked", table)
			}
			waitFor(t, "the query on "+table+" to stop after its client hung up: pass r.Context() to every query", func() bool {
				var waiting int
				tx.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity
					WHERE datname = current_database() AND wait_event_type = 'Lock'`).Scan(&waiting)
				return waiting == 0
			})
		})
	}
}
