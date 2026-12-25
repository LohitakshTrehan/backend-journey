// idgen serves IDs over HTTP (Chapter 29). GET /id returns a new ID with its parts, and GET /decode/{id}
// splits any ID into its parts. It leases a worker ID from Redis when it starts, renews the lease
// every third of its TTL, and gives it back when it stops. Usage, from labs/ch29-ids/:
//
//	REDIS_URL=redis://localhost:6379 PORT=8089 go run ./cmd/idgen
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"

	"ids"
)

const ttl = 10 * time.Second

type answer struct {
	ID       ids.ID    `json:"id"`
	Time     time.Time `json:"time"`
	Worker   int64     `json:"worker"`
	Sequence int64     `json:"sequence"`
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	opts, err := redis.ParseURL(env("REDIS_URL", "redis://localhost:6379"))
	if err != nil {
		log.Fatal(err)
	}
	rdb := redis.NewClient(opts)
	lease, err := ids.Acquire(ctx, rdb, "ids:", ttl)
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("leased worker ID %d", lease.ID)
	gen, err := ids.NewGenerator(lease.ID, ids.WithLease(lease))
	if err != nil {
		log.Fatal(err)
	}
	failed := make(chan error, 2) // why the service must stop, when it isn't a signal
	go func() {
		if err := lease.KeepAlive(ctx, ttl/3); err != nil {
			failed <- fmt.Errorf("lost worker ID %d: %w", lease.ID, err) // without one, it can't make IDs
		}
	}()

	mux := http.NewServeMux()
	mux.HandleFunc("GET /id", func(w http.ResponseWriter, r *http.Request) {
		id, err := gen.Next()
		if err != nil {
			w.Header().Set("Retry-After", "1")
			http.Error(w, err.Error(), http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Cache-Control", "no-store") // a cache that kept this answer would hand out one ID twice
		writeJSON(w, id)
	})
	mux.HandleFunc("GET /decode/{id}", func(w http.ResponseWriter, r *http.Request) {
		n, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || n < 0 {
			http.Error(w, "an ID is a decimal number, 0 or more", http.StatusBadRequest)
			return
		}
		writeJSON(w, ids.ID(n))
	})
	srv := &http.Server{Addr: ":" + env("PORT", "8089"), Handler: mux}
	go func() {
		log.Printf("listening on %s", srv.Addr)
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			failed <- err // such as a port in use
		}
	}()

	status := 0
	select {
	case <-ctx.Done(): // SIGINT or SIGTERM
	case err := <-failed:
		log.Print(err)
		status = 1 // so that a supervisor which restarts only failed processes restarts this one
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	srv.Shutdown(shutdown) // finish the requests in flight
	// A deadline of its own: one connection that never sends a request can use up all of Shutdown's.
	release, cancelRelease := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelRelease()
	if err := lease.Release(release); err != nil {
		log.Printf("stopped, but couldn't give worker ID %d back: %v", lease.ID, err)
	} else {
		log.Printf("stopped; worker ID %d is free again in %v, unless it was already lost", lease.ID, ttl/5)
	}
	os.Exit(status)
}

func writeJSON(w http.ResponseWriter, id ids.ID) {
	p := ids.Decode(id)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(answer{ID: id, Time: p.Time, Worker: p.Worker, Sequence: p.Sequence})
}

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}
