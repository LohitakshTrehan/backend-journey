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
	go func() {
		if err := lease.KeepAlive(ctx, ttl/3); err != nil {
			log.Printf("lost worker ID %d: %v", lease.ID, err)
			stop() // a process without a worker ID can't make IDs: stop, and let the supervisor restart it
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
			log.Fatal(err)
		}
	}()
	<-ctx.Done() // SIGINT, SIGTERM, or a lost lease
	shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	srv.Shutdown(shutdown) // finish the requests in flight
	if err := lease.Release(shutdown); err != nil {
		log.Printf("release: %v", err)
	}
	log.Printf("stopped; worker ID %d is free again, unless it was already lost", lease.ID)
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
