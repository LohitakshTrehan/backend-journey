package bookings

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

// db is the test database, named after TEST_DATABASE_URL's database, such as notes_test_ch33.
var db *pgxpool.Pool

// statements counts the statements db sends, BEGIN and COMMIT included.
var statements atomic.Int64

type counter struct{}

func (counter) TraceQueryStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryStartData) context.Context {
	statements.Add(1)
	return ctx
}

func (counter) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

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
	name := strings.TrimPrefix(u.Path, "/") + "_ch33"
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
	cfg.ConnConfig.Tracer = counter{}
	db, err = pgxpool.NewWithConfig(ctx, cfg)
	return err
}

// reset drops the tables, with any index a test added, and creates them again, so every test
// starts from schema.sql. It also puts testHook back afterwards.
func reset(t *testing.T) context.Context {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	if _, err := db.Exec(ctx, `DROP TABLE IF EXISTS tickets, seats, shows; DROP SEQUENCE IF EXISTS hold_ids`); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	old := testHook
	t.Cleanup(func() { testHook = old })
	return ctx
}

func newShow(t *testing.T, ctx context.Context, capacity int) Show {
	t.Helper()
	show, err := CreateShow(ctx, db, t.Name(), capacity)
	if err != nil {
		t.Fatal(err)
	}
	return show
}

// pairUp returns a test hook that makes the first two calls with this event wait for each other, for
// up to wait, so that two buyers both reach that point before either goes on. If the second never
// comes, because the first holds a lock it's waiting for, the first goes on after wait. Later calls
// don't wait. calls reports how many times the hook ran with this event. If atFirst isn't nil, the
// first call runs it before it waits, and the second call waits for it to finish.
func pairUp(event string, wait time.Duration, atFirst func()) (hook func(string), calls func() int) {
	var (
		mu    sync.Mutex
		n     int
		ready = make(chan struct{})
		done  = make(chan struct{}) // closed once the first call has run atFirst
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
			if atFirst != nil {
				atFirst()
			}
			close(done)
			select {
			case <-ready:
			case <-time.After(wait):
			}
		case 2:
			select {
			case <-done:
			case <-time.After(wait):
			}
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

// outcome is what one buyer got.
type outcome struct {
	buyer  int64
	ticket Ticket
	err    error
}

// rush starts n buyers, numbered 1 to n, at the same moment, and waits for them all.
func rush(ctx context.Context, n int, buy func(ctx context.Context, buyer int64) (Ticket, error)) []outcome {
	out := make([]outcome, n)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			buyer := int64(i + 1)
			t, err := buy(ctx, buyer)
			out[i] = outcome{buyer, t, err}
		}()
	}
	close(start)
	wg.Wait()
	return out
}

// checkSale checks a rush on a show with every seat free: every seat sold once, to a buyer who was
// told so, and every other buyer told ErrSoldOut.
func checkSale(t *testing.T, ctx context.Context, show Show, out []outcome) {
	t.Helper()
	var sold []outcome
	soldOut := 0
	for _, o := range out {
		switch {
		case o.err == nil:
			sold = append(sold, o)
		case errors.Is(o.err, ErrSoldOut):
			soldOut++
		default:
			t.Fatalf("buyer %d got %v: a buyer should get a ticket or ErrSoldOut", o.buyer, o.err)
		}
	}
	tickets, err := TicketsFor(ctx, db, show.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(tickets) != show.Capacity {
		report, _ := ReportFor(ctx, db, show.ID)
		t.Fatalf("%d buyers, %d seats: Postgres has %d tickets (%v), want %d", len(out), show.Capacity, len(tickets), report, show.Capacity)
	}
	for i, tk := range tickets {
		if tk.SeatNo != i+1 {
			t.Fatalf("the tickets' seats are %v, want each of 1 to %d once", seatsOf(tickets), show.Capacity)
		}
	}
	if len(sold) != show.Capacity || soldOut != len(out)-show.Capacity {
		t.Fatalf("%d buyers were told they got a ticket and %d were told ErrSoldOut, want %d and %d",
			len(sold), soldOut, show.Capacity, len(out)-show.Capacity)
	}
	byID := map[int64]Ticket{}
	for _, tk := range tickets {
		byID[tk.ID] = tk
	}
	for _, o := range sold {
		if byID[o.ticket.ID] != o.ticket || o.ticket.BuyerID != o.buyer {
			t.Fatalf("buyer %d was told %+v, but Postgres has %+v for that ticket", o.buyer, o.ticket, byID[o.ticket.ID])
		}
	}
}

func seatsOf(tickets []Ticket) []int {
	seats := make([]int, len(tickets))
	for i, tk := range tickets {
		seats[i] = tk.SeatNo
	}
	sort.Ints(seats)
	return seats
}

// lockedElsewhere reports whether another connection holds a lock on the rows a query locks.
func lockedElsewhere(t *testing.T, ctx context.Context, query string, args ...any) bool {
	t.Helper()
	conn, err := db.Acquire(ctx)
	if err != nil {
		t.Error(err)
		return false
	}
	defer conn.Release()
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Error(err)
		return false
	}
	defer tx.Rollback(ctx)
	_, err = tx.Exec(ctx, query, args...)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "55P03" {
		return true
	}
	if err != nil {
		t.Error(err)
	}
	return false
}

// seat reads a seat's status and holder.
func seat(t *testing.T, ctx context.Context, showID int64, seatNo int) (status string, heldBy *int64) {
	t.Helper()
	err := db.QueryRow(ctx, `SELECT status, held_by FROM seats WHERE show_id = $1 AND seat_no = $2`, showID, seatNo).Scan(&status, &heldBy)
	if err != nil {
		t.Fatal(err)
	}
	return status, heldBy
}

// testRedis connects to TEST_REDIS_URL (default redis://localhost:6379) and returns a gate whose
// keys use a random prefix, deleted when the test ends.
func testRedis(t *testing.T, ctx context.Context) (*redis.Client, *Gate) {
	t.Helper()
	addr := os.Getenv("TEST_REDIS_URL")
	if addr == "" {
		addr = "redis://localhost:6379"
	}
	opts, err := redis.ParseURL(addr)
	if err != nil {
		t.Fatal(err)
	}
	rdb := redis.NewClient(opts)
	if err := rdb.Ping(ctx).Err(); err != nil {
		rdb.Close()
		t.Fatalf("Redis at %s: %v. Is Redis running?", addr, err)
	}
	b := make([]byte, 6)
	rand.Read(b)
	prefix := "test:bookings:" + hex.EncodeToString(b) + ":"
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		iter := rdb.Scan(ctx, 0, prefix+"*", 100).Iterator()
		for iter.Next(ctx) {
			rdb.Del(ctx, iter.Val())
		}
		rdb.Close()
	})
	return rdb, NewGate(rdb, prefix)
}
