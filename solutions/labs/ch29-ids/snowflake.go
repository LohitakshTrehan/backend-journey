// Package ids makes Snowflake-style IDs (Chapter 29): 64-bit numbers built from 41 bits of
// milliseconds since an epoch, 10 bits of worker ID and 12 bits of sequence. Each worker makes up to
// 4,096 IDs a millisecond without asking anyone, and IDs sort roughly by when they were made.
package ids

import (
	"errors"
	"fmt"
	"strconv"
	"sync"
	"time"
)

const (
	TimeBits     = 41
	WorkerBits   = 10
	SequenceBits = 12
	MaxWorker    = 1<<WorkerBits - 1   // 1,023
	MaxSequence  = 1<<SequenceBits - 1 // 4,095
	maxMillis    = 1<<TimeBits - 1     // about 69.7 years of milliseconds
)

// Epoch is time zero for these IDs. 41 bits of milliseconds from it last until the year 2095.
var Epoch = time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC)

var (
	ErrClockMovedBackwards = errors.New("ids: the clock moved backwards too far to wait")
	ErrLeaseExpired        = errors.New("ids: the worker ID's lease has expired")
	ErrTimeOutOfRange      = errors.New("ids: the time is outside the 41 bits after the epoch")
)

// ID is one generated ID.
type ID int64

func (id ID) String() string { return strconv.FormatInt(int64(id), 10) }

// MarshalJSON writes the ID as a string. JavaScript's numbers hold integers exactly only up to 2^53,
// and these IDs pass that about 25 days after the epoch, so a browser would round them.
func (id ID) MarshalJSON() ([]byte, error) { return []byte(strconv.Quote(id.String())), nil }

func (id *ID) UnmarshalJSON(b []byte) error {
	s, err := strconv.Unquote(string(b))
	if err != nil {
		return fmt.Errorf("ids: an ID must be a JSON string: %w", err)
	}
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		return fmt.Errorf("ids: %w", err)
	}
	*id = ID(n)
	return nil
}

// Parts are what an ID is made of.
type Parts struct {
	Time     time.Time
	Worker   int64
	Sequence int64
}

// Decode splits an ID into its time, worker and sequence.
func Decode(id ID) Parts {
	n := int64(id)
	ms := n >> (WorkerBits + SequenceBits)
	return Parts{
		Time:     Epoch.Add(time.Duration(ms) * time.Millisecond),
		Worker:   (n >> SequenceBits) & MaxWorker,
		Sequence: n & MaxSequence,
	}
}

// Validity is anything that says whether this process may still use its worker ID, such as a Lease.
type Validity interface {
	ValidAt(t time.Time) bool
}

// Generator makes IDs for one worker ID. It's safe for many goroutines at once.
type Generator struct {
	mu          sync.Mutex
	worker      int64
	clock       Clock
	maxBackward time.Duration
	lease       Validity
	last        int64 // the millisecond of the last ID, since the epoch; -1 before the first
	seq         int64 // the sequence of the last ID
}

type Option func(*Generator)

// WithClock sets the clock; the default is the system clock.
func WithClock(c Clock) Option { return func(g *Generator) { g.clock = c } }

// WithMaxBackward sets how far the clock may step back and still be waited out; the default is 10 ms.
// A bigger step back makes Next refuse.
func WithMaxBackward(d time.Duration) Option { return func(g *Generator) { g.maxBackward = d } }

// WithLease makes Next refuse once the lease on the worker ID is no longer valid.
func WithLease(v Validity) Option { return func(g *Generator) { g.lease = v } }

func NewGenerator(worker int64, opts ...Option) (*Generator, error) {
	if worker < 0 || worker > MaxWorker {
		return nil, fmt.Errorf("ids: worker %d is outside 0 to %d", worker, MaxWorker)
	}
	g := &Generator{worker: worker, clock: SystemClock{}, maxBackward: 10 * time.Millisecond, last: -1}
	for _, opt := range opts {
		opt(g)
	}
	return g, nil
}

// Next returns a new ID, larger than every ID this generator has returned before.
func (g *Generator) Next() (ID, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	for {
		now := g.clock.Now()
		if g.lease != nil && !g.lease.ValidAt(now) {
			return 0, ErrLeaseExpired
		}
		ms := now.Sub(Epoch).Milliseconds()
		if ms < 0 || ms > maxMillis {
			return 0, ErrTimeOutOfRange
		}
		if ms < g.last {
			// The clock stepped back: NTP corrected a clock that ran fast. Wait out a small step,
			// so IDs keep increasing; refuse a big one rather than stall every caller for that long.
			back := time.Duration(g.last-ms) * time.Millisecond
			if back > g.maxBackward {
				return 0, fmt.Errorf("%w: by %v", ErrClockMovedBackwards, back)
			}
			g.clock.Sleep(back)
			continue
		}
		if ms == g.last {
			if g.seq == MaxSequence {
				// 4,096 IDs in this millisecond already: wait for the next one.
				g.clock.Sleep(Epoch.Add(time.Duration(g.last+1) * time.Millisecond).Sub(now))
				continue
			}
			g.seq++
		} else {
			g.last = ms
			g.seq = 0
		}
		return ID(ms<<(WorkerBits+SequenceBits) | g.worker<<SequenceBits | g.seq), nil
	}
}
