package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"os/exec"
	"reflect"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

// lockedBuffer is a bytes.Buffer that two goroutines can use at once: os/exec writes the Node app's
// stderr into it while the test reads it.
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// startNodeApp runs your Node app (testdata/node-server.mjs) against the test database, and returns
// its base URL. It needs `node` on your PATH and `npm ci` already run in notes-app/.
func startNodeApp(t *testing.T) string {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	cmd := exec.CommandContext(ctx, "node", "testdata/node-server.mjs")
	cmd.Env = append(os.Environ(), "DATABASE_URL="+testDBURL)
	var stderr lockedBuffer
	cmd.Stderr = &stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		cancel()
		t.Fatalf("starting the Node app with `node`: %v", err)
	}
	t.Cleanup(func() {
		cmd.Process.Signal(syscall.SIGTERM)
		done := make(chan struct{})
		go func() { cmd.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(3 * time.Second):
			cmd.Process.Kill()
		}
		cancel()
	})
	line := make(chan string, 1)
	go func() {
		s := bufio.NewScanner(stdout)
		if s.Scan() {
			line <- s.Text()
		}
		close(line)
	}()
	select {
	case l, ok := <-line:
		port, found := strings.CutPrefix(l, "listening ")
		if !ok || !found {
			t.Fatalf("the Node app didn't start: %q\n%s", l, stderr.String())
		}
		return "http://127.0.0.1:" + port
	case <-time.After(15 * time.Second):
		t.Fatalf("the Node app didn't say it was listening within 15 s\n%s", stderr.String())
	}
	return ""
}

func TestParityWithTheNodeApp(t *testing.T) {
	nodeURL := startNodeApp(t)
	goURL := startServer(t)

	owner, token := newUser(t, "user")
	_, otherToken := newUser(t, "user")
	_, adminToken := newUser(t, "admin")
	expired := newSession(t, owner, "-1 hour")
	tagged := newNote(t, owner, "Ports", "Same <b>JSON</b> & same rules", []string{"parity", "go", "node"},
		"2026-12-01 10:00:00.250+00", "2026-12-02 11:30:00+00")
	untagged := newNote(t, owner, "Untagged", "", nil, "2026-12-01 10:00:00+00", "2026-12-01 10:00:00+00")
	precise := newNote(t, owner, "Precise", "", nil, "2026-12-16 10:00:00.123987+00", "2026-12-16 23:59:59.999999+00")
	orphan := newNote(t, "", "From before Chapter 6", "", nil, "2026-01-01 00:00:00+00", "2026-01-01 00:00:00+00")
	endless := newNote(t, owner, "Endless", "", nil, "infinity", "infinity") // Postgres stores it; JSON can't show it

	cases := []struct{ name, path, token string }{
		{"your note with tags", "/notes/" + tagged, token},
		{"your note without tags", "/notes/" + untagged, token},
		{"microsecond times", "/notes/" + precise, token},
		{"an upper-case id", "/notes/" + strings.ToUpper(tagged), token},
		{"someone else's note", "/notes/" + tagged, otherToken},
		{"an admin reading a user's note", "/notes/" + tagged, adminToken},
		{"an admin reading a note with no owner", "/notes/" + orphan, adminToken},
		{"a user reading a note with no owner", "/notes/" + orphan, token},
		{"a malformed id", "/notes/not-a-uuid", token},
		{"an id nobody has", "/notes/00000000-0000-0000-0000-000000000000", token},
		{"a time that breaks the code: a 500, not a 404", "/notes/" + endless, token},
		{"no cookie", "/notes/" + tagged, ""},
		{"an expired session", "/notes/" + tagged, expired},
		{"health", "/health", ""},
	}
	headers := []string{"Content-Type", "Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy",
		"Strict-Transport-Security", "Cross-Origin-Opener-Policy"}
	for _, c := range cases {
		n, g := get(t, nodeURL, c.path, c.token), get(t, goURL, c.path, c.token)
		if n.status != g.status {
			t.Errorf("%s: Node answered %d, Go %d\n Node: %s\n   Go: %s", c.name, n.status, g.status, n.body, g.body)
			continue
		}
		for _, h := range headers {
			if n.header.Get(h) != g.header.Get(h) {
				t.Errorf("%s: header %s differs\n Node: %q\n   Go: %q", c.name, h, n.header.Get(h), g.header.Get(h))
			}
		}
		var nv, gv any
		if json.Unmarshal([]byte(n.body), &nv) != nil || json.Unmarshal([]byte(g.body), &gv) != nil || !reflect.DeepEqual(nv, gv) {
			t.Errorf("%s: the JSON differs\n Node: %s\n   Go: %s", c.name, strings.TrimSpace(n.body), strings.TrimSpace(g.body))
		}
	}
	if n := get(t, nodeURL, "/notes/"+tagged, token); n.status != http.StatusOK {
		t.Fatalf("sanity check: the Node app itself answered %d for your own note", n.status)
	}
}
