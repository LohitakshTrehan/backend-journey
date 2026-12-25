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

// db is the test database, named after TEST_DATABASE_URL's database, such as notes_test_ch21. oneDB is
// the same database through a pool of one connection, so a transaction that asks the pool for a second one
// waits for itself. It uses no index scans, so a query with no ORDER BY returns, and locks, rows in the order
// they lie in the table.
var db, oneDB *pgxpool.Pool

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
	os.Exit(m.Run()) // no db.Close(): it would wait forever for a connection a test lost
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
	cfg.MaxConns = 1
	cfg.ConnConfig.RuntimeParams["enable_indexscan"] = "off"
	cfg.ConnConfig.RuntimeParams["enable_bitmapscan"] = "off"
	if oneDB, err = pgxpool.NewWithConfig(ctx, cfg); err != nil {
		return err
	}
	return Setup(ctx, db)
}

// reset empties the tables and adds the same rows for every test: users u1, on the free plan (1 pin),
// and u2, on the paid plan (3 pins); notes n1 to n4 at positions 1 to 4, and p1 to p10; alice and bob on
// call for the shift, with erin off call, and both on call for another shift too. When the test ends, it
// puts testHook back and checks that every connection went back to the pool.
func reset(t *testing.T) context.Context {
	t.Helper()
	noneLost(t) // a test that calls reset twice may have lost one already, and its locks would block TRUNCATE
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)
	t.Cleanup(func() { noneLost(t) })
	_, err := db.Exec(ctx, `
		TRUNCATE pins, notes, users, on_call;
		INSERT INTO users (id, name, max_pins) VALUES ('u1', 'Asha', 1), ('u2', 'Ravi', 3);
		INSERT INTO notes (id, owner_id, position) VALUES ('n1', 'u1', 1), ('n2', 'u1', 2), ('n3', 'u1', 3), ('n4', 'u1', 4);
		INSERT INTO notes (id, owner_id) SELECT 'p' || i, 'u1' FROM generate_series(1, 10) AS i;
		INSERT INTO on_call (shift, engineer) VALUES ('2027-01-04', 'bob'), ('2027-01-04', 'alice'), ('2027-01-11', 'bob'), ('2027-01-11', 'alice');
		INSERT INTO on_call (shift, engineer, on_call) VALUES ('2027-01-04', 'erin', false);`)
	if err != nil {
		t.Fatal(err)
	}
	old := testHook
	t.Cleanup(func() { testHook = old })
	return ctx
}

// lost is how many connections earlier tests lost, which stay out of the pool.
var lost int32

// noneLost fails the test if a connection never went back to the pool: a transaction was begun, and
// neither committed nor rolled back. It ends such transactions, so their locks can't block other tests.
func noneLost(t *testing.T) {
	t.Helper()
	for range 100 {
		if db.Stat().AcquiredConns() <= lost {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Errorf("%d connections never went back to the pool: commit or roll back every transaction, also when fn fails", db.Stat().AcquiredConns()-lost)
	lost = db.Stat().AcquiredConns()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := oneDB.Exec(ctx, `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
		WHERE datname = current_database() AND pid <> pg_backend_pid() AND state LIKE 'idle in transaction%'`); err != nil {
		t.Error(err)
	}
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

// lockedElsewhere reports whether a row is locked by another transaction: it tries to lock or change it
// from a separate connection, which fails with 55P03, at once with NOWAIT and otherwise after 100 ms, if
// someone holds the lock. It rolls back what it did.
func lockedElsewhere(t *testing.T, ctx context.Context, sql string, args ...any) bool {
	t.Helper()
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SET LOCAL lock_timeout = '100ms'`); err != nil {
		t.Fatal(err)
	}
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

// onOneConnection runs f, which should use oneDB, and fails the test if it needs a second connection.
func onOneConnection(t *testing.T, ctx context.Context, name string, f func(ctx context.Context) error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	err := f(ctx)
	if errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("with a pool of one connection, %s never finished: run every query of a transaction through tx, not the pool, or a busy pool can lock up", name)
	}
	if err != nil {
		t.Fatalf("%s failed: %v", name, err)
	}
}

// canceled returns a context that has already ended, which every function must notice.
func canceled(ctx context.Context) context.Context {
	ctx, cancel := context.WithCancel(ctx)
	cancel()
	return ctx
}

// locksWhileWaiting reports whether probe's row is locked while f waits for hold's. The test's own
// transaction locks hold's row first, then f runs, and once a query waits for a lock, the test tries
// probe's row from another connection.
func locksWhileWaiting(t *testing.T, ctx context.Context, hold, probe string, f func() error) (locked bool) {
	t.Helper()
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, hold); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- f() }()
	for waiting := 0; waiting == 0; time.Sleep(time.Millisecond) {
		select {
		case err := <-done:
			t.Fatalf("it finished (error %v) while the test held a row it must lock", err)
		default:
		}
		waiting = queryInt(t, ctx, `SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)
	}
	locked = lockedElsewhere(t, ctx, probe)
	tx.Rollback(ctx)
	if err := <-done; err != nil {
		t.Fatalf("after its wait: %v", err)
	}
	return locked
}
