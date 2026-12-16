// The notes service's GET /notes/{id}, in Go. It reads the same Postgres tables and the same session
// cookie as the Node app, and answers with the same JSON. Run it from notes-app/go/:
//   DATABASE_URL=postgres://localhost/notes go run .
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		log.Error("DATABASE_URL is required")
		os.Exit(1)
	}
	port := envOr("PORT", "8090")
	maxInFlight, err := strconv.Atoi(envOr("MAX_IN_FLIGHT", "64"))
	if err != nil || maxInFlight < 1 {
		log.Error("MAX_IN_FLIGHT must be a whole number, 1 or more")
		os.Exit(1)
	}

	// ctx is cancelled on SIGTERM or Ctrl-C: the signal to shut down.
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()

	db, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		log.Error("bad DATABASE_URL", "error", err.Error())
		os.Exit(1)
	}
	defer db.Close()

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           newServer(db, Options{MaxInFlight: maxInFlight, MaxWait: 100 * time.Millisecond, Logger: log}),
		ReadHeaderTimeout: 5 * time.Second, // a client that sends headers slowly can't hold a connection forever
	}
	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("server failed", "error", err.Error())
			stop()
		}
	}()
	log.Info("listening", "port", port, "max_in_flight", maxInFlight)

	<-ctx.Done()
	// Stop accepting connections, and wait up to 10 seconds for requests in flight, as Chapter 5's
	// graceful shutdown does.
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil {
		log.Error("shutdown timed out", "error", err.Error())
	}
	log.Info("shutdown complete")
}

func envOr(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}
