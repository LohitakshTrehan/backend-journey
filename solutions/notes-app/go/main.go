// The notes service's GET /notes/{id}, in Go. It reads the same Postgres tables and the same session
// cookie as the Node app, and answers with the same JSON. Run it from notes-app/go/:
//
//	DATABASE_URL=postgres://localhost/notes_dev go run .
package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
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
	if err != nil || maxInFlight < 0 {
		log.Error("MAX_IN_FLIGHT must be a whole number: 0 means no limit")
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

	// Listen before saying so, and fail loudly, with exit code 1, if the port is taken.
	ln, err := net.Listen("tcp", ":"+port)
	if err != nil {
		log.Error("can't listen", "port", port, "error", err.Error())
		os.Exit(1)
	}
	srv := &http.Server{
		Handler:           newServer(db, Options{MaxInFlight: maxInFlight, MaxWait: 100 * time.Millisecond, Logger: log}),
		ReadHeaderTimeout: 5 * time.Second, // a client that sends headers slowly can't hold a connection forever
		IdleTimeout:       2 * time.Minute, // nor can one that asks for nothing more
		// What net/http itself logs, such as a handler's panic and its stack, as JSON lines too.
		ErrorLog: slog.NewLogLogger(log.Handler(), slog.LevelError),
	}
	served := make(chan error, 1)
	go func() { served <- srv.Serve(ln) }()
	log.Info("listening", "port", port, "max_in_flight", maxInFlight)

	select {
	case <-ctx.Done():
	case err := <-served:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Error("server failed", "error", err.Error())
			os.Exit(1)
		}
	}
	// Stop accepting connections, and wait up to 10 seconds for requests in flight, as Chapter 5's
	// graceful shutdown does.
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil {
		// Exit now, as Chapter 5's does: db.Close, which main defers, would wait for the stuck requests.
		log.Error("shutdown timed out", "error", err.Error())
		os.Exit(1)
	}
	log.Info("shutdown complete")
}

func envOr(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}
