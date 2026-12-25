// Command simulate runs a day of the wallet app against the fake provider: top-ups whose answers
// get lost, webhooks that come twice, out of order or never, transfers that clients send twice,
// and refunds. Then it reconciles the provider's settlement file and checks the ledger.
//
//	go run ./cmd/simulate
//	go run ./cmd/simulate -users 200 -topups 2000 -transfers 10000 -drop 0.1
//
// DATABASE_URL (default postgres://localhost/ledger_sim) names a database it may empty: it creates
// it if it's missing.
package main

import (
	"bytes"
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"math/rand/v2"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"ledger"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	users := flag.Int("users", 50, "wallets")
	topups := flag.Int("topups", 500, "card top-ups")
	transfers := flag.Int("transfers", 2000, "transfers between wallets")
	drop := flag.Float64("drop", 0.05, "share of webhooks never delivered")
	dup := flag.Float64("dup", 0.2, "share of webhooks delivered twice")
	conns := flag.Int("conns", 20, "Postgres connections")
	seed := flag.Uint64("seed", 1, "random seed")
	flag.Parse()
	ctx := context.Background()
	rng := rand.New(rand.NewPCG(*seed, *seed))

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		dbURL = "postgres://localhost/ledger_sim"
	}
	if err := ensureDatabase(ctx, dbURL); err != nil {
		log.Fatalf("creating the database: %v", err)
	}
	cfg, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		log.Fatal(err)
	}
	cfg.MaxConns = int32(*conns)
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	must(fresh(ctx, db))
	wallets := make([]string, *users)
	for i := range wallets {
		wallets[i], err = ledger.CreateWallet(ctx, db, fmt.Sprintf("user%d", i))
		must(err)
	}
	fmt.Printf("%d wallets, %d top-ups, %d transfers (seed %d)\n", *users, *topups, *transfers, *seed)

	// Top-ups: a tenth of the provider's answers are lost, and the client tries again.
	p := ledger.NewProvider(time.Now)
	var events []ledger.Event
	var succeeded []ledger.Payment
	failed, lost := 0, 0
	for i := range *topups {
		key := fmt.Sprintf("topup-%d", i)
		wallet, amount := wallets[rng.IntN(len(wallets))], int64(500+rng.IntN(20_000))
		if rng.Float64() < 0.1 {
			p.LoseNextResponse()
			lost++
		}
		pay, err := ledger.StartTopUp(ctx, db, p, wallet, amount, key)
		if errors.Is(err, ledger.ErrProviderTimeout) {
			pay, err = ledger.StartTopUp(ctx, db, p, wallet, amount, key)
		}
		must(err)
		if rng.Float64() < 0.1 {
			events = append(events, p.Fail(pay.ChargeID))
			failed++
		} else {
			events = append(events, p.Succeed(pay.ChargeID))
			succeeded = append(succeeded, pay)
		}
	}
	delivered, dropped, repeats := deliver(ctx, db, rng, events, *drop, *dup)
	fmt.Printf("top-ups: %d succeeded, %d failed; %d answers lost and retried; %d charges at the provider\n",
		len(succeeded), failed, lost, p.Charges())
	fmt.Printf("webhooks: %d deliveries, %d of them repeats, %d never delivered\n", delivered, repeats, dropped)

	// Transfers: a tenth are sent twice, as a client that timed out would.
	var posted, refused, replayed atomic.Int64
	began := time.Now()
	work := make(chan int)
	var wg sync.WaitGroup
	for range *conns {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range work {
				r := rand.New(rand.NewPCG(*seed, uint64(i)))
				from, to := wallets[r.IntN(len(wallets))], wallets[r.IntN(len(wallets))]
				if from == to {
					continue
				}
				postings := []ledger.Posting{{Account: from, Amount: int64(100 + r.IntN(15_000))}}
				postings = append(postings, ledger.Posting{Account: to, Amount: -postings[0].Amount})
				sends := 1
				if r.Float64() < 0.1 {
					sends = 2
				}
				for range sends {
					t, err := ledger.Post(ctx, db, fmt.Sprintf("transfer-%d", i), postings)
					switch {
					case errors.Is(err, ledger.ErrInsufficientFunds):
						refused.Add(1)
					case err != nil:
						log.Fatal(err)
					case t.Replayed:
						replayed.Add(1)
					default:
						posted.Add(1)
					}
				}
			}
		}()
	}
	for i := range *transfers {
		work <- i
	}
	close(work)
	wg.Wait()
	took := time.Since(began)
	fmt.Printf("transfers: %d posted, %d refused for insufficient funds, %d repeats replayed, in %s (%.0f a second)\n",
		posted.Load(), refused.Load(), replayed.Load(), took.Round(time.Millisecond), float64(*transfers)/took.Seconds())

	// Refunds: one top-up in twenty, if the wallet still holds the money.
	var refunds []ledger.Event
	reserved := map[string]int64{}
	for _, pay := range succeeded {
		if rng.Float64() >= 0.05 {
			continue
		}
		have, err := ledger.Balance(ctx, db, pay.Wallet)
		must(err)
		if have-reserved[pay.Wallet] >= pay.Amount && status(ctx, db, pay.Key) == "succeeded" {
			reserved[pay.Wallet] += pay.Amount
			refunds = append(refunds, p.Refund(pay.ChargeID))
		}
	}
	d, dr, rp := deliver(ctx, db, rng, refunds, *drop, *dup)
	fmt.Printf("refunds: %d, in %d deliveries (%d repeats, %d never delivered)\n", len(refunds), d, rp, dr)

	// The provider's settlement for the day, reconciled.
	var file bytes.Buffer
	must(p.Settle("day-1", &file))
	s, err := ledger.ParseSettlement(&file)
	must(err)
	report, err := ledger.Reconcile(ctx, db, s)
	must(err)
	fmt.Printf("settlement %s: %d lines, payout %s\n", s.Batch, len(s.Lines), cents(s.Payout()))
	fmt.Printf("reconcile: %d matched, %d recovered, %d mismatched, %d unknown, %d blocked, %d unsettled\n",
		report.Matched, len(report.Recovered), len(report.Mismatched), len(report.Unknown), len(report.Blocked), len(report.Unsettled))

	var pending int
	must(db.QueryRow(ctx, `SELECT count(*) FROM payments WHERE status IN ('created', 'pending')`).Scan(&pending))
	fmt.Printf("still pending: %d payments, whose failure never arrived and isn't in a settlement: ask the provider\n", pending)

	if err := ledger.Check(ctx, db); err != nil {
		fmt.Println("ledger check FAILED:", err)
		os.Exit(1)
	}
	var owed int64
	for _, w := range wallets {
		b, err := ledger.Balance(ctx, db, w)
		must(err)
		owed += b
	}
	bal := func(a string) int64 { b, err := ledger.Balance(ctx, db, a); must(err); return b }
	fmt.Printf("ledger check: ok. Provider owes %s; bank %s + fees %s = %s; wallets hold %s\n",
		cents(bal(ledger.ProviderAccount)), cents(bal(ledger.BankAccount)), cents(bal(ledger.FeesAccount)),
		cents(bal(ledger.BankAccount)+bal(ledger.FeesAccount)), cents(owed))
}

// deliver sends each event in a shuffled order, some twice, some never, all at once, and sends
// any that fail again, up to five times.
func deliver(ctx context.Context, db *pgxpool.Pool, rng *rand.Rand, events []ledger.Event, drop, dup float64) (delivered, dropped, repeats int) {
	var queue []ledger.Event
	for _, ev := range events {
		switch r := rng.Float64(); {
		case r < drop:
			dropped++
		case r < drop+dup:
			queue = append(queue, ev, ev)
			repeats++
		default:
			queue = append(queue, ev)
		}
	}
	rng.Shuffle(len(queue), func(i, j int) { queue[i], queue[j] = queue[j], queue[i] })
	for round := 0; len(queue) > 0; round++ {
		if round == 5 {
			log.Fatalf("%d webhooks still failing after 5 rounds", len(queue))
		}
		var mu sync.Mutex
		var retry []ledger.Event
		var wg sync.WaitGroup
		for _, ev := range queue {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if err := ledger.HandleWebhook(ctx, db, ev); err != nil {
					mu.Lock()
					retry = append(retry, ev)
					mu.Unlock()
				}
			}()
		}
		wg.Wait()
		delivered += len(queue)
		queue = retry
	}
	return delivered, dropped, repeats
}

func status(ctx context.Context, db *pgxpool.Pool, key string) string {
	var s string
	must(db.QueryRow(ctx, `SELECT status FROM payments WHERE key = $1`, key).Scan(&s))
	return s
}

// fresh drops the tables and creates them again, with the house accounts.
func fresh(ctx context.Context, db *pgxpool.Pool) error {
	if _, err := db.Exec(ctx, `DROP TABLE IF EXISTS settlement_lines, webhook_events, payments, postings, transfers, accounts`); err != nil {
		return err
	}
	if err := ledger.Migrate(ctx, db); err != nil {
		return err
	}
	return ledger.CreateHouseAccounts(ctx, db)
}

func cents(n int64) string {
	sign := ""
	if n < 0 {
		sign, n = "-", -n
	}
	whole := fmt.Sprint(n / 100)
	var b strings.Builder
	for i, c := range whole {
		if i > 0 && (len(whole)-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(c)
	}
	return fmt.Sprintf("%s$%s.%02d", sign, b.String(), n%100)
}

func must(err error) {
	if err != nil {
		log.Fatal(err)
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
