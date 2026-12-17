package transactions

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// db is the test database, named after TEST_DATABASE_URL's database, such as notes_test_ch21.
var db *pgxpool.Pool

// shift is the on-call shift the tests use.
const shift = "2027-01-04"

func TestMain(m *testing.M) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	base := os.Getenv("TEST_DATABASE_URL")
	if base == "" {
		base = "postgres://localhost/notes_test"
	}
	if err := setup(ctx, base); err != nil {
		fmt.Fprintf(os.Stderr, "Postgres setup failed: %v\nIs Postgres running, and does TEST_DATABASE_URL (%s) point at it?\n", err, base)
		os.Exit(1)
	}
	cancel()
	code := m.Run()
	db.Close()
	os.Exit(code)
}

func setup(ctx context.Context, base string) error {
	u, err := url.Parse(base)
	if err != nil {
		return err
	}
	name := strings.TrimPrefix(u.Path, "/") + "_ch21"
	admin, err := pgx.Connect(ctx, base)
	if err != nil {
		return err
	}
	defer admin.Close(ctx)
	ident := pgx.Identifier{name}.Sanitize()
	if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+ident+" WITH (FORCE)"); err != nil {
		return err
	}
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+ident); err != nil {
		return err
	}
	u.Path = "/" + name
	cfg, err := pgxpool.ParseConfig(u.String())
	if err != nil {
		return err
	}
	cfg.MaxConns = 30
	if db, err = pgxpool.NewWithConfig(ctx, cfg); err != nil {
		return err
	}
	return Setup(ctx, db)
}

// reset empties the tables and adds the same rows for every test: users u1, on the free plan (1 pin),
// and u2, on the paid plan (3 pins); notes n1 to n4 at positions 1 to 4, and p1 to p10; and alice and
// bob on call for the shift. It also puts testHook back afterwards.
func reset(t *testing.T) context.Context {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	t.Cleanup(cancel)
	_, err := db.Exec(ctx, `
		TRUNCATE pins, notes, users, on_call;
		INSERT INTO users (id, name, max_pins) VALUES ('u1', 'Asha', 1), ('u2', 'Ravi', 3);
		INSERT INTO notes (id, owner_id, position) VALUES ('n1', 'u1', 1), ('n2', 'u1', 2), ('n3', 'u1', 3), ('n4', 'u1', 4);
		INSERT INTO notes (id, owner_id) SELECT 'p' || i, 'u1' FROM generate_series(1, 10) AS i;
		INSERT INTO on_call (shift, engineer) VALUES ('2027-01-04', 'alice'), ('2027-01-04', 'bob');`)
	if err != nil {
		t.Fatal(err)
	}
	old := testHook
	t.Cleanup(func() { testHook = old })
	return ctx
}

// pairUp returns a test hook that makes the first two calls with this event wait for each other, for
// up to wait, so that two transactions both reach that point before either goes on. If the second
// never comes, because the first holds a lock it's waiting for, the first goes on after wait. Later
// calls don't wait. calls reports how many times the hook ran with this event.
func pairUp(event string, wait time.Duration) (hook func(string), calls func() int) {
	var (
		mu    sync.Mutex
		n     int
		ready = make(chan struct{})
	)
	hook = func(e string) {
		if e != event {
			return
		}
		mu.Lock()
		n++
		me := n
		mu.Unlock()
		switch me {
		case 1:
			select {
			case <-ready:
			case <-time.After(wait):
			}
		case 2:
			close(ready)
		}
	}
	calls = func() int {
		mu.Lock()
		defer mu.Unlock()
		return n
	}
	return hook, calls
}

// both runs f twice at once, with a and b, and returns both errors.
func both(f func(arg string) error, a, b string) (errA, errB error) {
	var wg sync.WaitGroup
	wg.Go(func() { errA = f(a) })
	wg.Go(func() { errB = f(b) })
	wg.Wait()
	return errA, errB
}

// lockedElsewhere reports whether a row is locked by another transaction: it tries to lock it from a
// separate connection with NOWAIT, which fails at once with 55P03 if someone holds the lock.
func lockedElsewhere(t *testing.T, ctx context.Context, sql string, args ...any) bool {
	t.Helper()
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	_, err = tx.Exec(ctx, sql, args...)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "55P03" {
		return true
	}
	if err != nil {
		t.Errorf("checking a lock: %v", err)
	}
	return false
}

// anotherCopy plays a second copy of the app, on its own connections: it adds n likes to n1 with
// atomic updates while f runs.
func anotherCopy(t *testing.T, ctx context.Context, n int, f func()) {
	t.Helper()
	var wg sync.WaitGroup
	wg.Go(func() {
		for range n {
			if _, err := db.Exec(ctx, `UPDATE notes SET likes = likes + 1 WHERE id = 'n1'`); err != nil {
				t.Error(err)
				return
			}
		}
	})
	f()
	wg.Wait()
}

// queryInt runs a query that returns one number.
func queryInt(t *testing.T, ctx context.Context, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := db.QueryRow(ctx, sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}
