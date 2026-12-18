package bookings

import (
	"context"
	"time"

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

// HoldSeat holds a seat for a buyer for ttl from now. The seat must be free, or held by a hold
// that has run out. Otherwise it returns ErrSeatTaken.
//
// TODO (Step 4): one conditional UPDATE. The hold's ID comes from the hold_ids sequence.
func HoldSeat(ctx context.Context, db *pgxpool.Pool, showID int64, seatNo int, buyerID int64, now time.Time, ttl time.Duration) (Hold, error) {
	return Hold{}, errNotWritten
}

// Confirm sells a held seat to its buyer, if the hold is still good at now. Confirming a hold
// again returns the same ticket, so a payment that reports success twice sells one seat.
//
// TODO (Step 4): mark the seat sold and write the ticket (with its hold_id) in one transaction.
// Return ErrHoldExpired if the hold is gone and has no ticket.
func Confirm(ctx context.Context, db *pgxpool.Pool, h Hold, now time.Time) (Ticket, error) {
	return Ticket{}, errNotWritten
}

// Release gives a held seat back before its hold runs out, as when the buyer closes the page.
// It changes nothing if the hold is no longer the seat's.
//
// TODO (Step 4).
func Release(ctx context.Context, db *pgxpool.Pool, h Hold) error {
	return errNotWritten
}

// Sweep frees every seat whose hold has run out by now, and returns how many it freed per show.
//
// TODO (Step 4).
func Sweep(ctx context.Context, db *pgxpool.Pool, now time.Time) (map[int64]int, error) {
	return nil, errNotWritten
}
