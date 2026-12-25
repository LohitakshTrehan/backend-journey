package bookings

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

// Gate lets at most a show's number of buyers through to Postgres: one token per seat, kept in
// Redis. A buyer who gets no token is turned away without touching the database.
type Gate struct {
	rdb    *redis.Client
	prefix string
}

// NewGate returns a gate whose keys start with prefix. Give it a client that doesn't send a command
// again by itself (MaxRetries: -1): when only an answer is lost, the command has already run, and
// taking or giving back a token a second time makes the count wrong.
func NewGate(rdb *redis.Client, prefix string) *Gate {
	return &Gate{rdb: rdb, prefix: prefix}
}

func (g *Gate) key(showID int64) string {
	return fmt.Sprintf("%sgate:%d", g.prefix, showID)
}

// Open puts tokens into the gate for a show, replacing any already there.
func (g *Gate) Open(ctx context.Context, showID int64, tokens int) error {
	return g.rdb.Set(ctx, g.key(showID), tokens, 0).Err()
}

// Left returns how many tokens the gate has for a show.
func (g *Gate) Left(ctx context.Context, showID int64) (int, error) {
	n, err := g.rdb.Get(ctx, g.key(showID)).Int()
	if errors.Is(err, redis.Nil) {
		return 0, nil
	}
	return n, err
}

// GiveBack returns n tokens to the gate, for buyers who got in but didn't buy.
func (g *Gate) GiveBack(ctx context.Context, showID int64, n int) error {
	return g.rdb.IncrBy(ctx, g.key(showID), int64(n)).Err()
}

// enter takes one token if there is one, in one step on the Redis server.
var enter = redis.NewScript(`
local left = tonumber(redis.call('GET', KEYS[1]) or '0')
if left > 0 then
  redis.call('DECR', KEYS[1])
  return 1
end
return 0
`)

// Enter takes a token for a show, and reports whether there was one to take.
func (g *Gate) Enter(ctx context.Context, showID int64) (bool, error) {
	n, err := enter.Run(ctx, g.rdb, []string{g.key(showID)}).Int()
	if err != nil {
		return false, err
	}
	return n == 1, nil
}

// BuyThroughGate runs buy only for a buyer who gets a token, and answers ErrSoldOut to the rest.
// A buyer who gets in but fails, for any reason but ErrSoldOut, gives the token back. If Redis
// can't answer, it returns Redis's error: the sale waits, rather than let everyone through.
func BuyThroughGate(ctx context.Context, g *Gate, showID int64, buy func(context.Context) (Ticket, error)) (Ticket, error) {
	ok, err := g.Enter(ctx, showID)
	if err != nil {
		return Ticket{}, err
	}
	if !ok {
		return Ticket{}, ErrSoldOut
	}
	t, err := buy(ctx)
	if err != nil && !errors.Is(err, ErrSoldOut) {
		// Give the token back even if this buyer's context is done.
		if gbErr := g.GiveBack(context.WithoutCancel(ctx), showID, 1); gbErr != nil {
			return Ticket{}, errors.Join(err, gbErr)
		}
	}
	return t, err
}

// ReturnExpired sweeps the holds that have ended by now, and gives their tokens back to the gate.
// Once Sweep has freed the seats, no later sweep will find them, so it tries every show's tokens now,
// even if ctx ends meanwhile or one show's GiveBack fails. It returns how many it gave back, and
// every error.
func ReturnExpired(ctx context.Context, db *pgxpool.Pool, g *Gate, now time.Time) (int, error) {
	freed, err := Sweep(ctx, db, now)
	if err != nil {
		return 0, err
	}
	ctx = context.WithoutCancel(ctx)
	total := 0
	var errs []error
	for showID, n := range freed {
		if err := g.GiveBack(ctx, showID, n); err != nil {
			errs = append(errs, fmt.Errorf("giving %d tokens back to show %d: %w", n, showID, err))
			continue
		}
		total += n
	}
	return total, errors.Join(errs...)
}
