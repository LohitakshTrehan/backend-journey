package bookings

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgxpool"
)

// errNotWritten is what each function here returns until you write it.
var errNotWritten = errors.New("not written yet")

// BuyLocked sells the next seat as BuyNaive does, but locks the show's row first, so buyers take
// turns: the next one reads the counter only after this one commits.
//
// TODO (Step 1): start from BuyNaive's body. Call testHook("chose") where it does.
func BuyLocked(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	return Ticket{}, errNotWritten
}

// BuyConditional sells the next seat in one statement: the UPDATE adds one to the counter only
// while seats are left, and the INSERT writes the ticket for the seat it returns.
//
// TODO (Step 2): one statement, so the show's row stays locked only while it runs. Return
// ErrSoldOut when it writes nothing.
func BuyConditional(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	return Ticket{}, errNotWritten
}

// AddSeatConstraint makes Postgres refuse a second ticket for any seat. Running it again changes
// nothing, except to replace an index a failed CREATE INDEX CONCURRENTLY left invalid. It fails if a
// seat already has two tickets.
//
// TODO (Step 3): one transaction that takes an advisory lock first, as Migrate does. Every copy of
// the app runs this when it starts, and without the lock, one of two that start at once would fail.
func AddSeatConstraint(ctx context.Context, db *pgxpool.Pool) error {
	return errNotWritten
}

// BuyUnique sells the lowest free seat with no lock and no counter: it chooses a seat with no
// ticket, and writes a ticket for it. If another buyer wrote one first, the constraint refuses this
// one, and the buyer chooses again, as often as it takes.
//
// TODO (Step 3): call testHook("chose") after each choice, before the INSERT.
func BuyUnique(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	return Ticket{}, errNotWritten
}
