// Package bookings sells a show's seats to many buyers at once without selling any seat twice
// (Chapter 33).
package bookings

import (
	"context"
	_ "embed"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schema string

var (
	// ErrSoldOut means every seat is taken: the buyer gets no ticket.
	ErrSoldOut = errors.New("sold out")
	// ErrSeatTaken means someone else holds or has bought the seat.
	ErrSeatTaken = errors.New("seat taken")
	// ErrHoldExpired means the hold ran out, or was released, before it was confirmed.
	ErrHoldExpired = errors.New("hold expired")
)

// testHook lets the tests pause a buyer at a chosen point. Buyers call testHook("chose") after
// they choose a seat and before they write it down.
var testHook = func(string) {}

// Show is something with a fixed number of seats to sell.
type Show struct {
	ID       int64
	Name     string
	Capacity int
}

// Ticket is one seat sold to one buyer.
type Ticket struct {
	ID      int64
	ShowID  int64
	SeatNo  int
	BuyerID int64
}

// Migrate creates the tables, if they're missing.
func Migrate(ctx context.Context, db *pgxpool.Pool) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	// Two programs that start at once would race to create the same tables.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(33033)`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, schema); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// CreateShow adds a show and its seats, numbered 1 to capacity, all free.
func CreateShow(ctx context.Context, db *pgxpool.Pool, name string, capacity int) (Show, error) {
	show := Show{Name: name, Capacity: capacity}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `INSERT INTO shows (name, capacity) VALUES ($1, $2) RETURNING id`,
			name, capacity).Scan(&show.ID)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO seats (show_id, seat_no) SELECT $1, n FROM generate_series(1, $2::int) AS n`,
			show.ID, capacity)
		return err
	})
	return show, err
}

// TicketsFor returns every ticket sold for a show, by seat and then by ticket.
func TicketsFor(ctx context.Context, db *pgxpool.Pool, showID int64) ([]Ticket, error) {
	rows, err := db.Query(ctx, `
		SELECT id, show_id, seat_no, buyer_id FROM tickets WHERE show_id = $1 ORDER BY seat_no, id`, showID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Ticket, error) {
		var t Ticket
		err := row.Scan(&t.ID, &t.ShowID, &t.SeatNo, &t.BuyerID)
		return t, err
	})
}

// Report counts what happened to a show: tickets sold, seats with more than one ticket, and the
// counter's value.
type Report struct {
	Tickets      int
	DoubleBooked int
	Counter      int
}

func (r Report) String() string {
	return fmt.Sprintf("%d tickets, %d seats sold twice or more, counter at %d", r.Tickets, r.DoubleBooked, r.Counter)
}

// ReportFor counts a show's tickets and double-booked seats.
func ReportFor(ctx context.Context, db *pgxpool.Pool, showID int64) (Report, error) {
	var r Report
	err := db.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM tickets WHERE show_id = $1),
		       (SELECT count(*) FROM (SELECT seat_no FROM tickets WHERE show_id = $1
		                              GROUP BY seat_no HAVING count(*) > 1) AS d),
		       (SELECT sold FROM shows WHERE id = $1)`, showID).Scan(&r.Tickets, &r.DoubleBooked, &r.Counter)
	return r, err
}
