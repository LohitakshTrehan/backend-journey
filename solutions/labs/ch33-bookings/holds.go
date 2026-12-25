package bookings

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Hold keeps one seat for one buyer while they pay, until ExpiresAt.
type Hold struct {
	ID        int64
	ShowID    int64
	SeatNo    int
	BuyerID   int64
	ExpiresAt time.Time
}

// HoldSeat holds a free seat for a buyer for ttl from now. A held or sold seat returns
// ErrSeatTaken, even when its hold has run out: such a seat stays held until Sweep frees it.
func HoldSeat(ctx context.Context, db *pgxpool.Pool, showID int64, seatNo int, buyerID int64, now time.Time, ttl time.Duration) (Hold, error) {
	h := Hold{ShowID: showID, SeatNo: seatNo, BuyerID: buyerID}
	err := db.QueryRow(ctx, `
		UPDATE seats SET status = 'held', hold_id = nextval('hold_ids'), held_by = $3, held_until = $4
		WHERE show_id = $1 AND seat_no = $2 AND status = 'free'
		RETURNING hold_id, held_until`,
		showID, seatNo, buyerID, now.Add(ttl)).Scan(&h.ID, &h.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Hold{}, ErrSeatTaken
	}
	if err != nil {
		return Hold{}, err
	}
	return h, nil
}

// Confirm sells a held seat to the buyer who holds it, whatever h.BuyerID says, if the hold is still
// good at now. Confirming a hold again returns the ticket as it was sold, so a payment that reports
// success twice sells one seat.
func Confirm(ctx context.Context, db *pgxpool.Pool, h Hold, now time.Time) (Ticket, error) {
	t := Ticket{ShowID: h.ShowID, SeatNo: h.SeatNo}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		// The seat's row says whose hold it is. h came from the caller, who could name anyone.
		err := tx.QueryRow(ctx, `
			UPDATE seats SET status = 'sold', held_until = NULL
			WHERE show_id = $1 AND seat_no = $2 AND status = 'held' AND hold_id = $3 AND held_until > $4
			RETURNING held_by`,
			h.ShowID, h.SeatNo, h.ID, now).Scan(&t.BuyerID)
		if errors.Is(err, pgx.ErrNoRows) {
			// Not held any more: confirmed already, or expired, or released.
			err := tx.QueryRow(ctx, `SELECT id, show_id, seat_no, buyer_id FROM tickets WHERE hold_id = $1`, h.ID).
				Scan(&t.ID, &t.ShowID, &t.SeatNo, &t.BuyerID)
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrHoldExpired
			}
			return err
		}
		if err != nil {
			return err
		}
		return tx.QueryRow(ctx, `
			INSERT INTO tickets (show_id, seat_no, buyer_id, hold_id) VALUES ($1, $2, $3, $4) RETURNING id`,
			t.ShowID, t.SeatNo, t.BuyerID, h.ID).Scan(&t.ID)
	})
	if err != nil {
		return Ticket{}, err
	}
	return t, nil
}

// Release ends a hold at once, as when the buyer closes the page: it can no longer be confirmed,
// and the next Sweep frees the seat, whose token ReturnExpired then gives back to the gate. It
// changes nothing if the hold is no longer the seat's, or was confirmed.
func Release(ctx context.Context, db *pgxpool.Pool, h Hold) error {
	// -infinity is past on every clock, however slow the server's that tries to confirm.
	_, err := db.Exec(ctx, `
		UPDATE seats SET held_until = '-infinity'
		WHERE show_id = $1 AND seat_no = $2 AND status = 'held' AND hold_id = $3`,
		h.ShowID, h.SeatNo, h.ID)
	return err
}

// Sweep frees every seat whose hold has ended by now, run out or released, and returns how many
// it freed per show.
func Sweep(ctx context.Context, db *pgxpool.Pool, now time.Time) (map[int64]int, error) {
	rows, err := db.Query(ctx, `
		WITH freed AS (
		  UPDATE seats SET status = 'free', hold_id = NULL, held_by = NULL, held_until = NULL
		  WHERE status = 'held' AND held_until <= $1
		  RETURNING show_id
		)
		SELECT show_id, count(*) FROM freed GROUP BY show_id`, now)
	if err != nil {
		return nil, err
	}
	freed := map[int64]int{}
	var showID int64
	var n int
	_, err = pgx.ForEachRow(rows, []any{&showID, &n}, func() error {
		freed[showID] = n
		return nil
	})
	return freed, err
}
