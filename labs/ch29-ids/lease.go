package ids

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

// Leasing a worker ID from Redis (Chapter 29). Every running generator needs a worker ID that no
// other running generator holds. Acquire claims a free one with SET NX and a TTL; KeepAlive renews it
// long before the TTL runs out. ValidAt turns false a margin before the TTL ends, or as soon as a
// renewal finds the key gone or taken, and the generator then refuses to make IDs: after the TTL,
// another process may hold the same worker ID. Release leaves the key in place for the same margin,
// so the next holder's clock is past this one's last ID, even if the two clocks disagree a little.

var (
	ErrNoWorkerID = errors.New("ids: every worker ID is leased")
	ErrLeaseLost  = errors.New("ids: the worker ID's lease was lost")
)

// renewScript extends the key's TTL only if it still holds this lease's token.
// KEYS[1]: the worker ID's key. ARGV: the token, the TTL in milliseconds. Returns 1, or 0 if lost.
var renewScript = redis.NewScript(`
-- TODO (Chapter 29): if GET KEYS[1] equals ARGV[1], return the result of PEXPIRE KEYS[1] ARGV[2];
-- otherwise return 0. One script, so nothing can change the key between the check and the update.
return 0
`)

// releaseScript gives the worker ID back only if the key still holds this lease's token. It doesn't
// delete the key: 'released' replaces the token, so no renewal can extend the key any more, and the
// key lives on for a margin before anyone else can take the ID.
// KEYS[1]: the worker ID's key. ARGV: the token, the margin in milliseconds. Returns 1, or 0 if lost.
var releaseScript = redis.NewScript(`
-- TODO (Chapter 29): if GET KEYS[1] equals ARGV[1], SET KEYS[1] to 'released' with PX ARGV[2], the
-- margin, and return 1; otherwise return 0. Don't delete the key: the ID has to rest for the margin.
return 0
`)

type Lease struct {
	ID    int64
	rdb   redis.UniversalClient
	key   string
	token string
	ttl   time.Duration
	clock Clock

	mu         sync.Mutex
	validUntil time.Time
	ended      bool // lost or released, for good: a renewal's late answer must not make it valid again
}

type leaseConfig struct {
	workers int64
	clock   Clock
}

type LeaseOption func(*leaseConfig)

// LeaseWorkers sets how many worker IDs to choose from; the default is all 1,024.
func LeaseWorkers(n int64) LeaseOption { return func(c *leaseConfig) { c.workers = n } }

// LeaseClock sets the clock ValidAt's deadline is measured with; the default is the system clock.
func LeaseClock(clock Clock) LeaseOption { return func(c *leaseConfig) { c.clock = clock } }

func workerKey(prefix string, id int64) string { return fmt.Sprintf("%sworker:%d", prefix, id) }

// Acquire leases a free worker ID: it tries them from a random start, so processes starting
// together don't all race for worker 0, and claims the first with SET NX and the TTL. When Redis's
// answer gets lost, go-redis sends the command again, which then finds this process's own key, so the
// search goes on: that worker ID is wasted until its TTL ends, but nobody else gets it.
func Acquire(ctx context.Context, rdb redis.UniversalClient, prefix string, ttl time.Duration, opts ...LeaseOption) (*Lease, error) {
	cfg := leaseConfig{workers: MaxWorker + 1, clock: SystemClock{}}
	for _, opt := range opts {
		opt(&cfg)
	}
	// TODO (Chapter 29):
	// 1. Make a token with newToken(), and pick a random start from 0 to cfg.workers - 1
	//    (crypto/rand's rand.Int, with big.NewInt(cfg.workers) from math/big, which you import).
	// 2. Try the worker IDs from start, wrapping around: for each, note began := cfg.clock.Now(),
	//    then rdb.SetNX(ctx, workerKey(prefix, id), token, ttl). On an error, return it. On true,
	//    build the Lease (ID, rdb, key, token, ttl, clock), call l.extend(began), and return it.
	// 3. If every worker ID is taken, return ErrNoWorkerID.
	return nil, ErrNoWorkerID
}

// margin is a fifth of the TTL: for pauses, and for the difference between this machine's clock,
// Redis's and the next holder's.
func (l *Lease) margin() time.Duration { return l.ttl / 5 }

// extend moves the deadline to `began` plus the TTL, less the margin.
func (l *Lease) extend(began time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.validUntil = began.Add(l.ttl - l.margin())
}

func (l *Lease) end() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.ended = true
}

// ValidAt reports whether this process may still use the worker ID at t.
func (l *Lease) ValidAt(t time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.ended {
		return false
	}
	// Both of Go's readings: the monotonic one, which a change to the time of day can't fool, and the
	// time of day, which goes on counting while the machine sleeps, when the monotonic clock may
	// stop. A lease that went past its deadline while the machine slept must not look valid.
	return t.Before(l.validUntil) && t.Round(0).Before(l.validUntil.Round(0))
}

// Renew extends the lease by its TTL, if it still holds the key. If another process holds it, or
// it has expired, Renew returns ErrLeaseLost and the lease is no longer valid.
func (l *Lease) Renew(ctx context.Context) error {
	// TODO (Chapter 29): note began := l.clock.Now(), run renewScript with the key, the token and the
	// TTL in milliseconds, and read its answer with .Int(). On a Redis error, return it. On 0, call
	// l.end() and return ErrLeaseLost. On 1, call l.extend(began) and return nil. Ask Redis even when
	// the lease's own deadline has passed: while the key holds your token, the worker ID is yours.
	return ErrLeaseLost
}

// Release gives the worker ID back, if this lease still holds it. The lease ends at once, and another
// process can take the ID once the margin has passed.
func (l *Lease) Release(ctx context.Context) error {
	l.end()
	return releaseScript.Run(ctx, l.rdb, []string{l.key}, l.token, l.margin().Milliseconds()).Err()
}

// KeepAlive renews the lease every `every` until ctx is done (it returns nil) or the lease can't be
// kept (it returns why). A failed call to Redis is tried again at the next tick, while the lease is
// still valid.
func (l *Lease) KeepAlive(ctx context.Context, every time.Duration) error {
	ticker := time.NewTicker(every)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
		err := l.Renew(ctx)
		if errors.Is(err, ErrLeaseLost) {
			return err
		}
		if err != nil && !l.ValidAt(l.clock.Now()) {
			return fmt.Errorf("%w: %v", ErrLeaseExpired, err)
		}
	}
}

func newToken() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}
