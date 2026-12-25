package replication

import (
	"context"
	"encoding/binary"
	"fmt"
	"net"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgproto3"
	"github.com/jackc/pgx/v5/pgxpool"
)

// The tests need the cluster from cluster.sh: a primary, replica1, and replica2, which applies changes
// 2 seconds late. TestMain makes a fresh database on the primary, named for this run, and waits for
// both replicas to have it. Each run has its own: replica2 replays the last run's DROP DATABASE 2
// seconds late, and must not take this run's database with it.
var primary, replica1, replica2 *pgxpool.Pool

func TestMain(m *testing.M) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	db, err := setup(ctx)
	cancel()
	if err != nil {
		fmt.Fprintf(os.Stderr, "cluster setup failed: %v\nIs the cluster running? From this folder: ./cluster.sh up\n", err)
		os.Exit(1)
	}
	code := m.Run()
	// Close waits for every connection to come back, so one that a read never released would hold it
	// for ever. The servers end them when the process exits.
	closed := make(chan struct{})
	go func() {
		for _, p := range []*pgxpool.Pool{primary, replica1, replica2} {
			p.Close()
		}
		close(closed)
	}()
	select {
	case <-closed:
	case <-time.After(5 * time.Second):
	}
	if admin, err := pgx.Connect(context.Background(), envOr("PRIMARY_URL", defaultPrimary)); err == nil {
		admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+db+" WITH (FORCE)")
		admin.Close(context.Background())
	}
	os.Exit(code)
}

const defaultPrimary = "postgres://postgres@127.0.0.1:5433/postgres"

// testContext gives a test 30 seconds, and checks at its end that every connection went back to its
// pool. If one didn't, the next test gets a new pool, so that it doesn't wait for it.
func testContext(t *testing.T) context.Context {
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	t.Cleanup(func() {
		cancel()
		for _, p := range []**pgxpool.Pool{&primary, &replica1, &replica2} {
			if lost(*p) == 0 {
				continue
			}
			t.Errorf("a connection never went back to its pool: release the one Read takes, whatever happens")
			fresh, err := pgxpool.NewWithConfig(context.Background(), (*p).Config())
			must(t, "pgxpool.NewWithConfig", err)
			*p = fresh
		}
	})
	return ctx
}

// lost returns how many of p's connections are still out after a second.
func lost(p *pgxpool.Pool) int32 {
	for range 100 {
		if p.Stat().AcquiredConns() == 0 {
			return 0
		}
		time.Sleep(10 * time.Millisecond)
	}
	return p.Stat().AcquiredConns()
}

// mustRead fails the test if a read failed, or kept a connection.
func mustRead(t *testing.T, err error) {
	t.Helper()
	must(t, "Read", err)
	for _, p := range []*pgxpool.Pool{primary, replica1, replica2} {
		if lost(p) > 0 {
			t.Fatal("Read returned, and a connection it took hasn't gone back to its pool: release it")
		}
	}
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func setup(ctx context.Context) (string, error) {
	urls := []string{
		envOr("PRIMARY_URL", defaultPrimary),
		envOr("REPLICA1_URL", "postgres://postgres@127.0.0.1:5434/postgres"),
		envOr("REPLICA2_URL", "postgres://postgres@127.0.0.1:5435/postgres"),
	}
	db := fmt.Sprintf("ch19_test_%d", time.Now().UnixNano())
	admin, err := pgx.Connect(ctx, urls[0])
	if err != nil {
		return "", fmt.Errorf("primary: %w", err)
	}
	defer admin.Close(ctx)
	// Two tests pause replica1's replay. If a run was killed before it resumed, resume it now.
	for i, raw := range urls[1:] {
		c, err := pgx.Connect(ctx, raw)
		if err != nil {
			return "", fmt.Errorf("replica%d: %w", i+1, err)
		}
		_, err = c.Exec(ctx, `SELECT pg_wal_replay_resume() WHERE pg_is_wal_replay_paused()`)
		c.Close(ctx)
		if err != nil {
			return "", fmt.Errorf("replica%d: %w", i+1, err)
		}
	}
	// Drop what earlier runs left behind, then make this run's database.
	rows, err := admin.Query(ctx, `SELECT datname FROM pg_database WHERE datname LIKE 'ch19\_test\_%'`)
	if err != nil {
		return "", err
	}
	old, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return "", err
	}
	for _, sql := range append(dropAll(old), "CREATE DATABASE "+db) {
		if _, err := admin.Exec(ctx, sql); err != nil {
			return "", err
		}
	}
	pools := make([]*pgxpool.Pool, 3)
	for i, raw := range urls {
		u, err := url.Parse(raw)
		if err != nil {
			return "", err
		}
		u.Path = "/" + db
		cfg, err := pgxpool.ParseConfig(u.String())
		if err != nil {
			return "", err
		}
		if pools[i], err = pgxpool.NewWithConfig(ctx, cfg); err != nil {
			return "", err
		}
	}
	primary, replica1, replica2 = pools[0], pools[1], pools[2]
	_, err = primary.Exec(ctx, `
		CREATE TABLE notes (id text PRIMARY KEY, title text NOT NULL);
		CREATE TABLE heartbeats (id text PRIMARY KEY, sent_at timestamptz NOT NULL DEFAULT now());`)
	if err != nil {
		return "", err
	}
	// The database and its tables reach each replica through the WAL, like any other write.
	for i, r := range []*pgxpool.Pool{replica1, replica2} {
		var inRecovery bool
		var delay string
		for {
			err := r.QueryRow(ctx, `SELECT pg_is_in_recovery(), current_setting('recovery_min_apply_delay')
			                        FROM pg_class WHERE relname = 'heartbeats'`).Scan(&inRecovery, &delay)
			if err == nil {
				break
			}
			if ctx.Err() != nil {
				return "", fmt.Errorf("replica%d never got the test tables: %w", i+1, err)
			}
			time.Sleep(50 * time.Millisecond)
		}
		if !inRecovery {
			return "", fmt.Errorf("replica%d is not a replica", i+1)
		}
		if want := []string{"0", "2s"}[i]; delay != want {
			return "", fmt.Errorf("replica%d has recovery_min_apply_delay %s, want %s", i+1, delay, want)
		}
	}
	return db, nil
}

func dropAll(dbs []string) []string {
	var sqls []string
	for _, db := range dbs {
		sqls = append(sqls, "DROP DATABASE IF EXISTS "+db+" WITH (FORCE)")
	}
	return sqls
}

// newID returns an id no other test uses.
func newID(t *testing.T) string {
	return fmt.Sprintf("%s-%d", strings.ReplaceAll(t.Name(), "/", "-"), time.Now().UnixNano())
}

func must(t *testing.T, what string, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("%s: %v", what, err)
	}
}

// port returns which server a Querier is connected to.
func port(t *testing.T, ctx context.Context, q Querier) string {
	t.Helper()
	var p string
	must(t, "SHOW port", q.QueryRow(ctx, `SELECT current_setting('port')`).Scan(&p))
	return p
}

func ports(t *testing.T) (primaryPort, replica1Port, replica2Port string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	var ps [3]string
	for i, p := range []*pgxpool.Pool{primary, replica1, replica2} {
		must(t, "SHOW port", p.QueryRow(ctx, `SELECT current_setting('port')`).Scan(&ps[i]))
	}
	return ps[0], ps[1], ps[2]
}

// waitFor polls f every 10 ms until it returns true, and fails the test after limit.
func waitFor(t *testing.T, what string, limit time.Duration, f func() bool) {
	t.Helper()
	deadline := time.Now().Add(limit)
	for !f() {
		if time.Now().After(deadline) {
			t.Fatalf("waited %v for %s", limit, what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func hasNote(ctx context.Context, p *pgxpool.Pool, id string) bool {
	var n int
	return p.QueryRow(ctx, `SELECT count(*) FROM notes WHERE id = $1`, id).Scan(&n) == nil && n == 1
}

// tracedPool is a pool of its own on the same server as p, whose queries report to tr.
func tracedPool(t *testing.T, p *pgxpool.Pool, tr pgx.QueryTracer) *pgxpool.Pool {
	t.Helper()
	cfg := p.Config()
	cfg.ConnConfig.Tracer = tr
	traced, err := pgxpool.NewWithConfig(t.Context(), cfg)
	must(t, "pgxpool.NewWithConfig", err)
	t.Cleanup(func() { go traced.Close() })
	return traced
}

// onQueryEnd is a tracer that calls itself after each query, with the query's SQL.
type onQueryEnd func(sql string)

type sqlKey struct{}

func (f onQueryEnd) TraceQueryStart(ctx context.Context, _ *pgx.Conn, d pgx.TraceQueryStartData) context.Context {
	return context.WithValue(ctx, sqlKey{}, d.SQL)
}

func (f onQueryEnd) TraceQueryEnd(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryEndData) {
	sql, _ := ctx.Value(sqlKey{}).(string)
	f(sql)
}

// within runs f, and fails the test if it hasn't returned after limit. what says what it means.
func within(t *testing.T, limit time.Duration, what string, f func()) {
	t.Helper()
	done := make(chan struct{})
	go func() { defer close(done); f() }()
	select {
	case <-done:
	case <-time.After(limit):
		t.Fatalf("still running after %v: %s", limit, what)
	}
}

// fakeStandby connects to p's server as a replica named name does, and asks for the WAL from at on. If
// it reports, it says that it has replayed up to at. It never reads the WAL it is sent.
func fakeStandby(t *testing.T, p *pgxpool.Pool, name string, at LSN, reports bool) {
	t.Helper()
	cfg := p.Config().ConnConfig.Config.Copy()
	cfg.RuntimeParams["replication"] = "true"
	cfg.RuntimeParams["application_name"] = name
	ctx := testContext(t)
	c, err := pgconn.ConnectConfig(ctx, cfg)
	must(t, "connect as "+name, err)
	t.Cleanup(func() {
		c.Conn().Close()
		waitFor(t, "the server to forget "+name, 10*time.Second, func() bool {
			var n int
			return p.QueryRow(context.Background(), `SELECT count(*) FROM pg_stat_replication WHERE application_name = $1`, name).Scan(&n) == nil && n == 0
		})
	})
	c.Frontend().Send(&pgproto3.Query{String: "START_REPLICATION PHYSICAL " + at.String()})
	must(t, "START_REPLICATION", c.Frontend().Flush())
	if msg, err := c.ReceiveMessage(ctx); err != nil {
		t.Fatalf("START_REPLICATION: %v", err)
	} else if _, ok := msg.(*pgproto3.CopyBothResponse); !ok {
		t.Fatalf("START_REPLICATION: got %#v", msg)
	}
	if !reports {
		return
	}
	// A standby status update: written, flushed and replayed up to at, then the time, and no reply wanted.
	// The second one in a row makes the primary forget any lag it measured.
	b := []byte{'r'}
	for _, n := range []uint64{uint64(at), uint64(at), uint64(at), 0} {
		b = binary.BigEndian.AppendUint64(b, n)
	}
	for range 2 {
		c.Frontend().Send(&pgproto3.CopyData{Data: append(b, 0)})
	}
	must(t, "standby status update", c.Frontend().Flush())
}

// downPool is a pool of a server that isn't there.
func downPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	p, err := pgxpool.New(t.Context(), "postgres://postgres@127.0.0.1:1/postgres?connect_timeout=1")
	must(t, "pgxpool.New", err)
	t.Cleanup(p.Close)
	return p
}

// silentPool is a pool of a server that accepts connections and never says a word, as a hung one does.
func silentPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	must(t, "net.Listen", err)
	t.Cleanup(func() { l.Close() })
	p, err := pgxpool.New(t.Context(), fmt.Sprintf("postgres://postgres@%s/postgres?connect_timeout=5&sslmode=disable", l.Addr()))
	must(t, "pgxpool.New", err)
	t.Cleanup(func() { go p.Close() })
	return p
}
