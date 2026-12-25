package datamodels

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

	gocql "github.com/apache/cassandra-gocql-driver/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/event"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

// subject is one store under test, with a log of every call it sends to its database.
type subject struct {
	name  string
	store Store
	calls *callLog
}

// callLog counts what a store sends: a query, a command or a batch counts as one call. It also counts
// the rows or documents that the calls wrote, and those they read back. allMongo keeps MongoDB's
// commands whole, for explain.
type callLog struct {
	mu       sync.Mutex
	stmts    []string
	written  int
	read     int
	bytes    int // MongoDB's replies and Cassandra's results, in bytes
	commands []bson.Raw
	failAt   int  // counts down to the call that must fail; 0 when none must
	failing  bool // that call is running now
}

// failCall makes the store's nth call from now fail before it reaches the database, and only that call.
// Pass the context it returns to the store.
func (c *callLog) failCall(ctx context.Context, n int) context.Context {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.failAt, c.failing = n, false
	return flakyContext{ctx, c}
}

// before runs just before each call is sent, and reports whether this call must fail.
func (c *callLog) before() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.failAt > 0 {
		c.failAt--
		c.failing = c.failAt == 0
	}
	return c.failing
}

// after runs once a call has ended.
func (c *callLog) after() {
	c.mu.Lock()
	c.failing = false
	c.mu.Unlock()
}

// failed reports whether the call failCall chose has run, and stops waiting for it if not.
func (c *callLog) failed() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	done := c.failAt == 0
	c.failAt = 0
	return done
}

// flakyContext reads as canceled only while the call that must fail is running. MongoDB's driver checks
// its context after it reports a command and before it sends it, so that one command fails.
type flakyContext struct {
	context.Context
	calls *callLog
}

func (f flakyContext) Err() error {
	f.calls.mu.Lock()
	defer f.calls.mu.Unlock()
	if f.calls.failing {
		return context.Canceled
	}
	return f.Context.Err()
}

func (c *callLog) command(cmd bson.Raw) {
	c.mu.Lock()
	c.commands = append(c.commands, cmd)
	c.mu.Unlock()
}

func (c *callLog) mongoCommands() []bson.Raw {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]bson.Raw(nil), c.commands...)
}

func (c *callLog) wrote(n int) {
	c.mu.Lock()
	c.written += n
	c.mu.Unlock()
}

func (c *callLog) writes() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.written
}

func (c *callLog) readBack(n int) {
	c.mu.Lock()
	c.read += n
	c.mu.Unlock()
}

func (c *callLog) reads() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.read
}

func (c *callLog) received(n int) {
	c.mu.Lock()
	c.bytes += n
	c.mu.Unlock()
}

func (c *callLog) bytesReceived() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.bytes
}

func (c *callLog) add(stmt string) {
	c.mu.Lock()
	c.stmts = append(c.stmts, stmt)
	c.mu.Unlock()
}

func (c *callLog) reset() {
	c.mu.Lock()
	c.stmts = nil
	c.written = 0
	c.read = 0
	c.bytes = 0
	c.mu.Unlock()
}

func (c *callLog) snapshot() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]string(nil), c.stmts...)
}

var (
	subjects []subject
	mongoDB  *mongo.Database
	// cassandraAdmin is the tests' own session, which no log records.
	cassandraAdmin *gocql.Session
	// allCQL holds every statement the Cassandra store sent since TestMain started, Setup's included,
	// and allMongo every command the MongoDB store sent.
	allCQL   = &callLog{}
	allMongo = &callLog{}
)

// TestMain makes an empty Postgres database, MongoDB database and Cassandra keyspace for this run,
// each named after TEST_DATABASE_URL's database, such as notes_test_ch17, and runs each store's Setup.
func TestMain(m *testing.M) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	for _, name := range strings.Split(os.Getenv("STORES"), ",") {
		if name != "" && !slices.Contains([]string{"postgres", "mongodb", "cassandra"}, name) {
			fmt.Fprintf(os.Stderr, "STORES names %q, which isn't a store. Use postgres, mongodb and cassandra, with commas and no spaces.\n", name)
			os.Exit(1)
		}
	}
	base := envOr("TEST_DATABASE_URL", "postgres://localhost/notes_test")
	u, err := url.Parse(base)
	if err != nil {
		fmt.Fprintln(os.Stderr, "TEST_DATABASE_URL:", err)
		os.Exit(1)
	}
	name := strings.TrimPrefix(u.Path, "/") + "_ch17"

	if selected("postgres") {
		pg, err := setupPostgres(ctx, base, name)
		if err != nil {
			fail("Postgres", fmt.Sprintf("Is Postgres running, and does TEST_DATABASE_URL (%s) point at it?", base), err)
		}
		subjects = append(subjects, pg)
	}
	if selected("mongodb") {
		mg, err := setupMongo(ctx, name)
		if err != nil {
			fail("MongoDB", "Is MongoDB running? From this folder: docker compose up -d --wait", err)
		}
		subjects = append(subjects, mg)
	}
	if selected("cassandra") {
		cs, err := setupCassandra(ctx, name)
		if err != nil {
			fail("Cassandra", "Is Cassandra running? From this folder: docker compose up -d --wait. It takes about a minute to start.", err)
		}
		subjects = append(subjects, cs)
	}
	for _, s := range subjects {
		if err := s.store.Setup(ctx); err != nil {
			fail(s.name, "Setup failed", err)
		}
	}
	cancel()
	os.Exit(m.Run())
}

// selected reports whether the tests use a store. STORES, such as STORES=mongodb or
// STORES=postgres,cassandra, picks some; unset, it means all three.
func selected(name string) bool {
	stores := os.Getenv("STORES")
	return stores == "" || slices.Contains(strings.Split(stores, ","), name)
}

func fail(what, hint string, err error) {
	fmt.Fprintf(os.Stderr, "%s setup failed: %v\n%s\n", what, err, hint)
	os.Exit(1)
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

// pgTracer logs every query and batch pgx sends, BEGIN and COMMIT included.
type pgTracer struct{ calls *callLog }

func (p pgTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, d pgx.TraceQueryStartData) context.Context {
	p.calls.add(d.SQL)
	if p.calls.before() {
		canceled, cancel := context.WithCancel(ctx)
		cancel()
		return canceled
	}
	return ctx
}
func (p pgTracer) TraceQueryEnd(_ context.Context, _ *pgx.Conn, d pgx.TraceQueryEndData) {
	p.calls.after()
	if d.CommandTag.Insert() || d.CommandTag.Update() || d.CommandTag.Delete() {
		p.calls.wrote(int(d.CommandTag.RowsAffected()))
	}
	if d.CommandTag.Select() {
		p.calls.readBack(int(d.CommandTag.RowsAffected()))
	}
}
func (p pgTracer) TraceBatchStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceBatchStartData) context.Context {
	p.calls.add("batch")
	return ctx
}
func (pgTracer) TraceBatchQuery(context.Context, *pgx.Conn, pgx.TraceBatchQueryData) {}
func (pgTracer) TraceBatchEnd(context.Context, *pgx.Conn, pgx.TraceBatchEndData)     {}

func setupPostgres(ctx context.Context, base, name string) (subject, error) {
	admin, err := pgx.Connect(ctx, base)
	if err != nil {
		return subject{}, err
	}
	defer admin.Close(ctx)
	ident := pgx.Identifier{name}.Sanitize()
	if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+ident+" WITH (FORCE)"); err != nil {
		return subject{}, err
	}
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+ident); err != nil {
		return subject{}, err
	}
	u, _ := url.Parse(base)
	u.Path = "/" + name
	cfg, err := pgxpool.ParseConfig(u.String())
	if err != nil {
		return subject{}, err
	}
	calls := &callLog{}
	cfg.ConnConfig.Tracer = pgTracer{calls}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return subject{}, err
	}
	return subject{name: "postgres", store: NewPgStore(pool), calls: calls}, pool.Ping(ctx)
}

func setupMongo(ctx context.Context, name string) (subject, error) {
	calls := &callLog{}
	client, err := mongo.Connect(options.Client().
		ApplyURI(envOr("TEST_MONGODB_URL", "mongodb://localhost:27017")).
		SetServerSelectionTimeout(5 * time.Second).
		SetMonitor(&event.CommandMonitor{
			Started: func(_ context.Context, e *event.CommandStartedEvent) {
				calls.add(e.CommandName)
				calls.before()
				allMongo.command(append(bson.Raw(nil), e.Command...))
			},
			Failed: func(context.Context, *event.CommandFailedEvent) { calls.after() },
			Succeeded: func(_ context.Context, e *event.CommandSucceededEvent) {
				calls.received(len(e.Reply))
				switch e.CommandName {
				case "insert":
					calls.wrote(int(e.Reply.Lookup("n").AsInt64()))
				case "update":
					calls.wrote(int(e.Reply.Lookup("nModified").AsInt64()))
				case "find", "aggregate", "getMore":
					for _, batch := range []string{"firstBatch", "nextBatch"} {
						if docs, err := e.Reply.LookupErr("cursor", batch); err == nil {
							n, _ := docs.Array().Values()
							calls.readBack(len(n))
						}
					}
				}
			},
		}))
	if err != nil {
		return subject{}, err
	}
	db := client.Database(name)
	if err := db.Drop(ctx); err != nil {
		return subject{}, err
	}
	mongoDB = db
	return subject{name: "mongodb", store: NewMongoStore(db), calls: calls}, nil
}

// cqlObserver logs every statement and batch the Cassandra store sends.
type cqlObserver struct{ calls *callLog }

func (o cqlObserver) ObserveQuery(_ context.Context, q gocql.ObservedQuery) {
	o.calls.add(q.Statement)
	allCQL.add(q.Statement)
	if isWrite(q.Statement) {
		o.calls.wrote(1)
	}
	o.calls.readBack(q.Rows)
	o.calls.received(int(q.BytesRx))
}

func (o cqlObserver) ObserveBatch(_ context.Context, b gocql.ObservedBatch) {
	o.calls.add("BATCH: " + strings.Join(b.Statements, "; "))
	for _, s := range b.Statements {
		allCQL.add(s)
		if isWrite(s) {
			o.calls.wrote(1)
		}
	}
}

// cqlInterceptor sees each query and batch before it's sent. It notes the type of every batch, which the
// observer doesn't report, and can stop a call.
type cqlInterceptor struct{ calls *callLog }

func (i cqlInterceptor) InterceptPreAttempt(ctx context.Context, a gocql.RequestAttempt) (gocql.InterceptResult, error) {
	if a.Batch != nil && a.Batch.Type == gocql.UnloggedBatch {
		allCQL.add("BEGIN UNLOGGED BATCH")
	}
	if i.calls.before() {
		i.calls.after()
		return gocql.InterceptResult{}, context.Canceled
	}
	return gocql.InterceptResult{}, nil
}

func (cqlInterceptor) InterceptPostAttempt(gocql.InterceptResult, error) {}

// isWrite reports whether a CQL statement writes a row: each INSERT, UPDATE or DELETE names one.
func isWrite(stmt string) bool {
	f := strings.Fields(strings.ToUpper(stmt))
	return len(f) > 0 && (f[0] == "INSERT" || f[0] == "UPDATE" || f[0] == "DELETE")
}

func setupCassandra(ctx context.Context, name string) (subject, error) {
	host := envOr("TEST_CASSANDRA_HOST", "localhost:9042")
	admin, err := cassandraCluster(host).CreateSession()
	if err != nil {
		return subject{}, err
	}
	cassandraAdmin = admin
	if err := admin.Query("DROP KEYSPACE IF EXISTS " + name).ExecContext(ctx); err != nil {
		return subject{}, err
	}
	err = admin.Query("CREATE KEYSPACE " + name + " WITH replication = {'class': 'SimpleStrategy', 'replication_factor': 1}").ExecContext(ctx)
	if err != nil {
		return subject{}, err
	}
	calls := &callLog{}
	cluster := cassandraCluster(host)
	cluster.RequestInterceptor = cqlInterceptor{calls}
	cluster.Keyspace = name
	cluster.QueryObserver = cqlObserver{calls}
	cluster.BatchObserver = cqlObserver{calls}
	session, err := cluster.CreateSession()
	if err != nil {
		return subject{}, err
	}
	return subject{name: "cassandra", store: NewCassandraStore(session), calls: calls}, nil
}

func cassandraCluster(host string) *gocql.ClusterConfig {
	c := gocql.NewCluster(host)
	c.Timeout = 10 * time.Second
	c.ConnectTimeout = 10 * time.Second
	c.Consistency = gocql.One
	return c
}

// forEachStore runs f once per store, as a subtest named after it.
func forEachStore(t *testing.T, f func(t *testing.T, ctx context.Context, s subject, ids ids)) {
	for _, s := range subjects {
		t.Run(s.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
			defer cancel()
			f(t, ctx, s, newIDs())
		})
	}
}

// ids makes names no other test uses, so tests share databases without seeing each other's data.
type ids string

var runs atomic.Int64

func newIDs() ids { return ids(fmt.Sprintf("r%d-", runs.Add(1))) }

func (p ids) id(name string) string { return string(p) + name }

// t0 is a fixed moment, with milliseconds; tests make every time from it, to the millisecond.
var t0 = time.Date(2027, 5, 1, 12, 0, 0, 123_000_000, time.UTC)

func at(minutes int) time.Time { return t0.Add(time.Duration(minutes) * time.Minute) }

// calls runs f and returns what it sent to the store's database, failing the test if f fails.
func calls(t *testing.T, s subject, what string, f func() error) []string {
	t.Helper()
	sent, _ := callsAndWrites(t, s, what, f)
	return sent
}

// callsAndWrites also returns how many rows or documents f wrote.
func callsAndWrites(t *testing.T, s subject, what string, f func() error) ([]string, int) {
	t.Helper()
	s.calls.reset()
	if err := f(); err != nil {
		t.Fatalf("%s: %v", what, err)
	}
	return s.calls.snapshot(), s.calls.writes()
}

func must(t *testing.T, what string, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("%s: %v", what, err)
	}
}
