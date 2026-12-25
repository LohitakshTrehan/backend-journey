package bookings

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// BuyLocked sells the next seat as BuyNaive does, but locks the show's row first, so buyers take
// turns: the next one reads the counter only after this one commits.
func BuyLocked(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	t := Ticket{ShowID: showID, BuyerID: buyerID}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var sold, capacity int
		err := tx.QueryRow(ctx, `SELECT sold, capacity FROM shows WHERE id = $1 FOR UPDATE`, showID).Scan(&sold, &capacity)
		if err != nil {
			return err
		}
		if sold >= capacity {
			return ErrSoldOut
		}
		t.SeatNo = sold + 1
		testHook("chose")
		if _, err := tx.Exec(ctx, `UPDATE shows SET sold = $2 WHERE id = $1`, showID, t.SeatNo); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `
			INSERT INTO tickets (show_id, seat_no, buyer_id) VALUES ($1, $2, $3) RETURNING id`,
			showID, t.SeatNo, buyerID).Scan(&t.ID)
	})
	if err != nil {
		return Ticket{}, err
	}
	return t, nil
}

// BuyConditional sells the next seat in one statement: the UPDATE adds one to the counter only
// while seats are left, and the INSERT writes the ticket for the seat it returns.
func BuyConditional(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	t := Ticket{ShowID: showID, BuyerID: buyerID}
	err := db.QueryRow(ctx, `
		WITH seat AS (
		  UPDATE shows SET sold = sold + 1 WHERE id = $1 AND sold < capacity RETURNING sold
		)
		INSERT INTO tickets (show_id, seat_no, buyer_id)
		SELECT $1, sold, $2 FROM seat
		RETURNING id, seat_no`, showID, buyerID).Scan(&t.ID, &t.SeatNo)
	if errors.Is(err, pgx.ErrNoRows) {
		return Ticket{}, ErrSoldOut
	}
	if err != nil {
		return Ticket{}, err
	}
	return t, nil
}

// AddSeatConstraint makes Postgres refuse a second ticket for any seat. Running it again changes
// nothing, except to replace an index a failed CREATE INDEX CONCURRENTLY left invalid. It fails if a
// seat already has two tickets.
func AddSeatConstraint(ctx context.Context, db *pgxpool.Pool) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		// Every copy of the app runs this when it starts. Without a lock, two of them can both find no
		// index, and the second to create it gets an error. They take turns on Migrate's lock.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(33033)`); err != nil {
			return err
		}
		var valid bool
		err := tx.QueryRow(ctx, `
			SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass('tickets_one_per_seat')`).Scan(&valid)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if err == nil && !valid {
			// IF NOT EXISTS would skip an invalid index, and it enforces nothing.
			if _, err := tx.Exec(ctx, `DROP INDEX tickets_one_per_seat`); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `CREATE UNIQUE INDEX IF NOT EXISTS tickets_one_per_seat ON tickets (show_id, seat_no)`)
		return err
	})
}

// BuyUnique sells the lowest free seat with no lock and no counter: it chooses a seat with no
// ticket, and writes a ticket for it. If another buyer wrote one first, the constraint refuses this
// one, and the buyer chooses again, as often as it takes.
func BuyUnique(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	t := Ticket{ShowID: showID, BuyerID: buyerID}
	for {
		err := db.QueryRow(ctx, `
			SELECT seat_no FROM seats s
			WHERE s.show_id = $1
			  AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.show_id = s.show_id AND t.seat_no = s.seat_no)
			ORDER BY seat_no LIMIT 1`, showID).Scan(&t.SeatNo)
		if errors.Is(err, pgx.ErrNoRows) {
			return Ticket{}, ErrSoldOut
		}
		if err != nil {
			return Ticket{}, err
		}
		testHook("chose")
		err = db.QueryRow(ctx, `
			INSERT INTO tickets (show_id, seat_no, buyer_id) VALUES ($1, $2, $3)
			ON CONFLICT (show_id, seat_no) DO NOTHING
			RETURNING id`, showID, t.SeatNo, buyerID).Scan(&t.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			continue // another buyer got this seat first: choose again
		}
		if err != nil {
			return Ticket{}, err
		}
		return t, nil
	}
}
