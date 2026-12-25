// Command race sends many buyers at once at a show, once for each way of selling a seat, and
// prints what each way sold and how long it took. It needs Postgres, and Redis for the gate.
//
//	go run ./cmd/race                 # 1,000 buyers for 100 seats, 20 connections
//	go run ./cmd/race -buyers 5000 -conns 50
//
// DATABASE_URL (default postgres://localhost/bookings_race) names a database it may empty: it
// creates it if it's missing. REDIS_URL defaults to redis://localhost:6379.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/url"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"bookings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

var statements atomic.Int64

type counter struct{}

func (counter) TraceQueryStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryStartData) context.Context {
	statements.Add(1)
	return ctx
}

func (counter) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

type buyFunc func(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (bookings.Ticket, error)

func main() {
	buyers := flag.Int("buyers", 1000, "buyers who arrive at once")
	seats := flag.Int("seats", 100, "seats in the show")
	conns := flag.Int("conns", 20, "Postgres connections in the pool")
	gateBuyers := flag.Int("gate-buyers", 10000, "buyers for the flash-sale gate comparison")
	flag.Parse()
	ctx := context.Background()

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		dbURL = "postgres://localhost/bookings_race"
	}
	if err := ensureDatabase(ctx, dbURL); err != nil {
		log.Fatalf("creating the database: %v", err)
	}
	cfg, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		log.Fatal(err)
	}
	cfg.MaxConns = int32(*conns)
	cfg.ConnConfig.Tracer = counter{}
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	fmt.Printf("%d buyers for %d seats, %d connections\n\n", *buyers, *seats, *conns)
	header()
	for _, way := range []struct {
		name       string
		constraint bool
		buy        buyFunc
	}{
		{"naive", false, bookings.BuyNaive},
		{"row lock", false, bookings.BuyLocked},
		{"conditional UPDATE", false, bookings.BuyConditional},
		{"unique constraint", true, bookings.BuyUnique},
		{"naive, with constraint", true, bookings.BuyNaive},
	} {
		show := fresh(ctx, db, *seats, way.constraint)
		run(ctx, db, way.name, show, *buyers, func(ctx context.Context, buyer int64) (bookings.Ticket, error) {
			return way.buy(ctx, db, show.ID, buyer)
		})
	}

	fmt.Printf("\n%d buyers for %d seats, conditional UPDATE, without and with the gate\n\n", *gateBuyers, *seats)
	header()
	show := fresh(ctx, db, *seats, false)
	run(ctx, db, "no gate", show, *gateBuyers, func(ctx context.Context, buyer int64) (bookings.Ticket, error) {
		return bookings.BuyConditional(ctx, db, show.ID, buyer)
	})

	redisURL := os.Getenv("REDIS_URL")
	if redisURL == "" {
		redisURL = "redis://localhost:6379"
	}
	opts, err := redis.ParseURL(redisURL)
	if err != nil {
		log.Fatal(err)
	}
	opts.MaxRetries = -1 // go-redis sends a command up to 3 times more by default: see NewGate
	rdb := redis.NewClient(opts)
	defer rdb.Close()
	if err := rdb.Ping(ctx).Err(); err != nil {
		fmt.Printf("%-24s skipped: no Redis at %s (%v)\n", "Redis gate", redisURL, err)
		return
	}
	gate := bookings.NewGate(rdb, "race:")
	show = fresh(ctx, db, *seats, false)
	if err := gate.Open(ctx, show.ID, *seats); err != nil {
		log.Fatal(err)
	}
	run(ctx, db, "Redis gate", show, *gateBuyers, func(ctx context.Context, buyer int64) (bookings.Ticket, error) {
		return bookings.BuyThroughGate(ctx, gate, show.ID, func(ctx context.Context) (bookings.Ticket, error) {
			return bookings.BuyConditional(ctx, db, show.ID, buyer)
		})
	})
	rdb.Del(ctx, fmt.Sprintf("race:gate:%d", show.ID))
}

func header() {
	fmt.Printf("%-24s %8s %8s %8s %11s %6s %9s %7s %8s %8s %14s\n",
		"way", "time", "p50", "p99", "statements", "sold", "sold out", "errors", "tickets", "counter", "double-booked")
}

// fresh drops and creates the tables, adds the seat constraint if asked, and creates a show.
func fresh(ctx context.Context, db *pgxpool.Pool, seats int, constraint bool) bookings.Show {
	if _, err := db.Exec(ctx, `DROP TABLE IF EXISTS tickets, seats, shows; DROP SEQUENCE IF EXISTS hold_ids`); err != nil {
		log.Fatal(err)
	}
	if err := bookings.Migrate(ctx, db); err != nil {
		log.Fatal(err)
	}
	if constraint {
		if err := bookings.AddSeatConstraint(ctx, db); err != nil {
			log.Fatal(err)
		}
	}
	show, err := bookings.CreateShow(ctx, db, "race", seats)
	if err != nil {
		log.Fatal(err)
	}
	return show
}

// run sends n buyers at once, and prints one row.
func run(ctx context.Context, db *pgxpool.Pool, name string, show bookings.Show, n int,
	buy func(ctx context.Context, buyer int64) (bookings.Ticket, error)) {
	took := make([]time.Duration, n)
	errs := make([]error, n)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			began := time.Now()
			_, errs[i] = buy(ctx, int64(i+1))
			took[i] = time.Since(began)
		}()
	}
	before := statements.Load()
	began := time.Now()
	close(start)
	wg.Wait()
	elapsed := time.Since(began)
	sent := statements.Load() - before

	sold, soldOut, failed := 0, 0, 0
	var firstErr error
	for _, err := range errs {
		switch {
		case err == nil:
			sold++
		case errors.Is(err, bookings.ErrSoldOut):
			soldOut++
		default:
			failed++
			if firstErr == nil {
				firstErr = err
			}
		}
	}
	report, err := bookings.ReportFor(ctx, db, show.ID)
	if err != nil {
		log.Fatal(err)
	}
	slices.Sort(took)
	fmt.Printf("%-24s %8s %8s %8s %11d %6d %9d %7d %8d %8d %14d\n", name,
		round(elapsed), round(took[n/2]), round(took[n*99/100]), sent, sold, soldOut, failed, report.Tickets, report.Counter, report.DoubleBooked)
	if firstErr != nil {
		fmt.Printf("%24s first error: %v\n", "", firstErr)
	}
}

func round(d time.Duration) string {
	switch {
	case d >= time.Second:
		return d.Round(10 * time.Millisecond).String()
	case d >= time.Millisecond:
		return d.Round(100 * time.Microsecond).String()
	default:
		return d.Round(time.Microsecond).String()
	}
}

// ensureDatabase creates the database DATABASE_URL names, through the server's postgres database,
// if it doesn't exist.
func ensureDatabase(ctx context.Context, dbURL string) error {
	u, err := url.Parse(dbURL)
	if err != nil {
		return err
	}
	name := strings.TrimPrefix(u.Path, "/")
	u.Path = "/postgres"
	admin, err := pgx.Connect(ctx, u.String())
	if err != nil {
		return err
	}
	defer admin.Close(ctx)
	var exists bool
	if err := admin.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)`, name).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	_, err = admin.Exec(ctx, "CREATE DATABASE "+pgx.Identifier{name}.Sanitize())
	return err
}
