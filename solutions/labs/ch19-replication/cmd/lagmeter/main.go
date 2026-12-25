// Command lagmeter writes to the primary at a steady rate and, about every second, prints how far each
// replica is behind, with your Lag and MeasureLag. Measuring replica2 takes its 2-second delay, so
// each line comes about 3 seconds after the last:
//
//	go run ./cmd/lagmeter                     100 writes a second, of 100 bytes each, for 10 seconds
//	go run ./cmd/lagmeter -rate 0 -batch 200000 -seconds 15    one big write of 200,000 rows a second
//
// It uses the cluster's postgres database, and the same PRIMARY_URL, REPLICA1_URL and REPLICA2_URL
// as the tests.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"replication"

	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	rate := flag.Int("rate", 100, "single-row writes a second")
	batch := flag.Int("batch", 0, "rows in one big INSERT, once a second (0: none)")
	size := flag.Int("size", 100, "bytes in each row")
	seconds := flag.Int("seconds", 10, "how long to run")
	flag.Parse()
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(*seconds+30)*time.Second)
	defer cancel()

	primary := connect(ctx, "PRIMARY_URL", "postgres://postgres@127.0.0.1:5433/postgres")
	replicas := []*pgxpool.Pool{
		connect(ctx, "REPLICA1_URL", "postgres://postgres@127.0.0.1:5434/postgres"),
		connect(ctx, "REPLICA2_URL", "postgres://postgres@127.0.0.1:5435/postgres"),
	}
	names := []string{"replica1", "replica2"}
	_, err := primary.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS heartbeats (id text PRIMARY KEY, sent_at timestamptz NOT NULL DEFAULT now());
		CREATE TABLE IF NOT EXISTS load (id bigserial PRIMARY KEY, payload text NOT NULL);
		TRUNCATE heartbeats, load;`)
	check(err)
	for _, r := range replicas { // wait for the tables to reach both replicas
		for r.QueryRow(ctx, `SELECT 1 FROM pg_class WHERE relname = 'load'`).Scan(new(int)) != nil {
			time.Sleep(100 * time.Millisecond)
		}
	}

	payload := strings.Repeat("x", *size)
	stop := time.After(time.Duration(*seconds) * time.Second)
	if *rate > 0 {
		go func() {
			for tick := time.NewTicker(time.Second / time.Duration(*rate)); ; <-tick.C {
				primary.Exec(ctx, `INSERT INTO load (payload) VALUES ($1)`, payload)
			}
		}()
	}
	if *batch > 0 {
		go func() {
			for tick := time.NewTicker(time.Second); ; <-tick.C {
				primary.Exec(ctx, `INSERT INTO load (payload) SELECT $1 FROM generate_series(1, $2)`, payload, *batch)
			}
		}()
	}

	fmt.Printf("%-7s  %-40s  %-40s\n", "", "replica1", "replica2")
	fmt.Printf("%-7s  %-40s  %-40s\n", "time", "bytes behind / replay lag / measured", "bytes behind / replay lag / measured")
	start := time.Now()
	for {
		select {
		case <-stop:
			primary.Exec(ctx, `TRUNCATE heartbeats, load`) // give the disk space back
			return
		case <-time.After(time.Second):
		}
		lags, err := replication.Lag(ctx, primary)
		check(err)
		line := fmt.Sprintf("%-7v", time.Since(start).Round(100*time.Millisecond))
		for i, r := range replicas {
			measured, err := replication.MeasureLag(ctx, primary, r)
			check(err)
			// By name: others can be connected too, such as Hard problem 5's subscriber.
			seen := "not connected"
			for _, l := range lags {
				if l.Name == names[i] {
					seen = fmt.Sprintf("%d B / %v", l.BytesBehind, l.ReplayLag.Round(100*time.Microsecond))
				}
			}
			line += fmt.Sprintf("  %-40s", fmt.Sprintf("%s / %v", seen, measured.Round(100*time.Microsecond)))
		}
		fmt.Println(line)
	}
}

func connect(ctx context.Context, env, def string) *pgxpool.Pool {
	url := os.Getenv(env)
	if url == "" {
		url = def
	}
	p, err := pgxpool.New(ctx, url)
	check(err)
	check(p.Ping(ctx))
	return p
}

func check(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
