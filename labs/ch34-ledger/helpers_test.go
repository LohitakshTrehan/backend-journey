package ledger

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// db is the test database, named after TEST_DATABASE_URL's database, such as notes_test_ch34.
var db *pgxpool.Pool

// t0 stamps the fake provider's events.
var t0 = time.Date(2027, 9, 12, 9, 0, 0, 0, time.UTC)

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
	name := strings.TrimPrefix(u.Path, "/") + "_ch34"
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
	cfg.MaxConns = 20
	db, err = pgxpool.NewWithConfig(ctx, cfg)
	return err
}

// reset drops the tables and creates them again, with the house accounts, a "cash" account that
// funds wallets in tests, wallets for alice, bob and carol, and a euro wallet for dana. It also
// puts testHook back afterwards.
func reset(t *testing.T) context.Context {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	_, err := db.Exec(ctx, `DROP TABLE IF EXISTS settlement_lines, webhook_events, payments, postings, transfers, accounts`)
	if err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err := CreateHouseAccounts(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err := CreateAccount(ctx, db, Account{ID: "cash", Currency: "USD", Normal: "debit"}); err != nil {
		t.Fatal(err)
	}
	for _, user := range []string{"alice", "bob", "carol"} {
		if _, err := CreateWallet(ctx, db, user); err != nil {
			t.Fatal(err)
		}
	}
	if err := CreateAccount(ctx, db, Account{ID: "wallet:dana", Currency: "EUR", Normal: "credit", NoOverdraft: true}); err != nil {
		t.Fatal(err)
	}
	old := testHook
	t.Cleanup(func() { testHook = old })
	return ctx
}

// fund puts money in a wallet from "cash", writing the rows directly, without Post.
func fund(t *testing.T, ctx context.Context, wallet string, amount int64) {
	t.Helper()
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var id int64
		err := tx.QueryRow(ctx, `INSERT INTO transfers (key, request_hash) VALUES ($1, 'test') RETURNING id`,
			fmt.Sprintf("fund:%s:%d", wallet, time.Now().UnixNano())).Scan(&id)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO postings (transfer_id, account_id, amount) VALUES ($1, 'cash', $3), ($1, $2, -$3::bigint)`,
			id, wallet, amount); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE accounts SET balance = balance + $1 WHERE id = 'cash'`, amount); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE accounts SET balance = balance - $2 WHERE id = $1`, wallet, amount)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
}

func balance(t *testing.T, ctx context.Context, account string) int64 {
	t.Helper()
	b, err := Balance(ctx, db, account)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// wantBalances checks the balances of some accounts, in their normal direction, and the ledger's
// invariants.
func wantBalances(t *testing.T, ctx context.Context, what string, want map[string]int64) {
	t.Helper()
	ids := make([]string, 0, len(want))
	for id := range want {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	for _, id := range ids {
		if got := balance(t, ctx, id); got != want[id] {
			t.Fatalf("%s: %s has %d, want %d", what, id, got, want[id])
		}
	}
	if err := Check(ctx, db); err != nil {
		t.Fatalf("%s: %v", what, err)
	}
}

// count returns a count from SQL.
func count(t *testing.T, ctx context.Context, query string, args ...any) int {
	t.Helper()
	var n int
	if err := db.QueryRow(ctx, query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// waitForLocks waits until the sessions in the test database that wait for a lock, plus the
// operations that have finished, number at least n. It fails the test after 10 seconds.
func waitForLocks(t *testing.T, ctx context.Context, n int, finished *atomic.Int32) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); ; {
		waiting := count(t, ctx, `SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)
		if waiting+int(finished.Load()) >= n {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("waited 10 seconds for %d operations to wait for a lock or finish", n)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// whileHeld runs query, which locks rows, in a transaction of its own. Then it starts each op in
// turn, once the ones before it wait for a lock or have finished, lets go of the rows, and
// returns the ops' errors.
func whileHeld(t *testing.T, ctx context.Context, query string, ops ...func() error) []error {
	t.Helper()
	hold, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer hold.Rollback(ctx)
	if _, err := hold.Exec(ctx, query); err != nil {
		t.Fatal(err)
	}
	var finished atomic.Int32
	errs := make([]error, len(ops))
	done := make(chan struct{}, len(ops))
	for i, op := range ops {
		go func() {
			errs[i] = op()
			finished.Add(1)
			done <- struct{}{}
		}()
		waitForLocks(t, ctx, i+1, &finished)
	}
	if err := hold.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	for range ops {
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			t.Fatal("an operation was still running 10 seconds after the test let go of its rows")
		}
	}
	return errs
}

// whilePaused runs op until its first testHook("updated"), and holds it there with the rows it
// has locked. Then it starts then, lets op go on once then waits for a lock or has finished, and
// returns both errors.
func whilePaused(t *testing.T, ctx context.Context, op, then func() error) (opErr, thenErr error) {
	t.Helper()
	var updates, finished atomic.Int32
	paused, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	letGo := func() { once.Do(func() { close(release) }) }
	defer letGo()
	testHook = func(e string) {
		if e == "updated" && updates.Add(1) == 1 {
			close(paused)
			<-release
		}
	}
	opDone, thenDone := make(chan error, 1), make(chan error, 1)
	go func() { opDone <- op() }()
	select {
	case <-paused:
	case err := <-opDone:
		t.Fatalf(`the operation to pause returned %v before it called testHook("updated")`, err)
	}
	go func() {
		err := then()
		finished.Add(1)
		thenDone <- err
	}()
	waitForLocks(t, ctx, 1, &finished)
	letGo()
	for _, ch := range []chan error{opDone, thenDone} {
		select {
		case err := <-ch:
			if ch == opDone {
				opErr = err
			} else {
				thenErr = err
			}
		case <-time.After(10 * time.Second):
			t.Fatal("an operation was still running 10 seconds after the paused one went on")
		}
	}
	return opErr, thenErr
}

// status reads a payment's status by key.
func status(t *testing.T, ctx context.Context, key string) string {
	t.Helper()
	var s string
	if err := db.QueryRow(ctx, `SELECT status FROM payments WHERE key = $1`, key).Scan(&s); err != nil {
		t.Fatal(err)
	}
	return s
}

// pairUp returns a test hook that makes the first two calls with this event wait for each other,
// for up to wait. If the second never comes, because the first holds a lock it's waiting for, the
// first goes on after wait. Later calls don't wait.
func pairUp(event string, wait time.Duration) func(string) {
	var (
		mu    sync.Mutex
		n     int
		ready = make(chan struct{})
	)
	return func(e string) {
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
}

// all runs n copies of f at once and returns their errors.
func all(n int, f func(i int) error) []error {
	errs := make([]error, n)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			errs[i] = f(i)
		}()
	}
	close(start)
	wg.Wait()
	return errs
}
