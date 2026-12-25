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

// HoldSeat holds a free seat for a buyer for ttl from now. A held or sold seat returns
// ErrSeatTaken, even when its hold has run out: such a seat stays held until Sweep frees it.
//
// TODO (Step 4): one conditional UPDATE. The hold's ID comes from the hold_ids sequence.
func HoldSeat(ctx context.Context, db *pgxpool.Pool, showID int64, seatNo int, buyerID int64, now time.Time, ttl time.Duration) (Hold, error) {
	return Hold{}, errNotWritten
}

// Confirm sells a held seat to the buyer who holds it, whatever h.BuyerID says, if the hold is still
// good at now. Confirming a hold again returns the ticket as it was sold, so a payment that reports
// success twice sells one seat.
//
// TODO (Step 4): mark the seat sold and write the ticket (with its hold_id) in one transaction. The
// ticket's buyer is the seat's held_by. Return ErrHoldExpired if the hold is gone and has no ticket.
func Confirm(ctx context.Context, db *pgxpool.Pool, h Hold, now time.Time) (Ticket, error) {
	return Ticket{}, errNotWritten
}

// Release ends a hold at once, as when the buyer closes the page: it can no longer be confirmed,
// and the next Sweep frees the seat, whose token ReturnExpired then gives back to the gate. It
// changes nothing if the hold is no longer the seat's, or was confirmed.
//
// TODO (Step 4): one UPDATE that sets the hold's end to '-infinity', which is past on every clock.
func Release(ctx context.Context, db *pgxpool.Pool, h Hold) error {
	return errNotWritten
}

// Sweep frees every seat whose hold has ended by now, run out or released, and returns how many
// it freed per show.
//
// TODO (Step 4): free and count in one statement, so two sweepers never free one seat twice.
func Sweep(ctx context.Context, db *pgxpool.Pool, now time.Time) (map[int64]int, error) {
	return nil, errNotWritten
}
