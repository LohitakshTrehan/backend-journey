// Package truetime simulates Spanner's TrueTime and commit wait: machines whose clocks drift, a
// clock API that returns an interval instead of an instant, and a multi-version store whose commit
// timestamps follow the real order of transactions, however wrong each machine's clock is.
//
// Everything runs in one goroutine, on simulated time, so a test can run minutes of it in an instant.
package truetime

import "time"

// Sim is the simulation's true time. Only the test can read it; machines read their own clocks.
type Sim struct {
	now       time.Time
	onAdvance func() // if a test sets it, it runs each time true time moves: what other nodes do meanwhile
}

// NewSim starts true time at start.
func NewSim(start time.Time) *Sim {
	return &Sim{now: start}
}

// Now returns true time.
func (s *Sim) Now() time.Time {
	return s.now
}

// Advance lets d of true time pass.
func (s *Sim) Advance(d time.Duration) {
	s.now = s.now.Add(d)
	if s.onAdvance != nil {
		s.onAdvance()
	}
}

// LocalClock is one machine's own clock. It runs fast or slow at a steady rate, its drift: +150e-6
// gains 150 µs every second. Sync sets it close to true time again, as a poll of the time masters
// would, off by the error passed in.
type LocalClock struct {
	sim      *Sim
	drift    float64
	syncTrue time.Time // true time at the last sync
	syncRead time.Time // what this clock read at that moment
}

// NewLocalClock returns a clock with this drift, just synced with this error.
func NewLocalClock(sim *Sim, drift float64, syncError time.Duration) *LocalClock {
	c := &LocalClock{sim: sim, drift: drift}
	c.Sync(syncError)
	return c
}

// Sync sets the clock to true time plus syncError.
func (c *LocalClock) Sync(syncError time.Duration) {
	c.syncTrue = c.sim.Now()
	c.syncRead = c.syncTrue.Add(syncError)
}

// Read returns what the clock reads now, and how much time it has counted since its last sync.
func (c *LocalClock) Read() (now time.Time, sinceSync time.Duration) {
	counted := time.Duration(float64(c.sim.Now().Sub(c.syncTrue)) * (1 + c.drift))
	return c.syncRead.Add(counted), counted
}

// Sleep lets d of true time pass. In the simulation it returns at once.
func (c *LocalClock) Sleep(d time.Duration) {
	c.sim.Advance(d)
}
