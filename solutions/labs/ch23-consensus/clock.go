package consensus

import (
	"sync"
	"time"
)

// Clock tells the time. The lock service reads it only on the leader, when it proposes a command.
type Clock interface {
	Now() time.Time
}

// FakeClock is a Clock that only moves when a test moves it, so a test can let a lease expire
// without waiting.
type FakeClock struct {
	mu  sync.Mutex
	now time.Time
}

// NewFakeClock returns a FakeClock that reads start.
func NewFakeClock(start time.Time) *FakeClock {
	return &FakeClock{now: start}
}

// Now returns the clock's time.
func (c *FakeClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

// Advance moves the clock forward by d.
func (c *FakeClock) Advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
}
