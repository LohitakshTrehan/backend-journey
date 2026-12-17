package truetime

import "time"

// Interval is a TrueTime reading: true time, when Now was called, lies between Earliest and Latest.
// Its error bound, ε (epsilon), is half its width.
type Interval struct {
	Earliest, Latest time.Time
}

// Epsilon returns the interval's error bound: half its width.
func (i Interval) Epsilon() time.Duration {
	return i.Latest.Sub(i.Earliest) / 2
}

// TrueTime is one machine's TrueTime: its local clock, plus what the machine knows about that clock's
// error. As in Spanner, the error starts at Base right after a sync, and grows by Drift, the worst
// drift the machine's clock is allowed, for every second since.
type TrueTime struct {
	Clock *LocalClock
	Base  time.Duration // the error right after a sync: Spanner's is about 1 ms
	Drift float64       // the worst drift assumed: Spanner's is 200 µs per second, 200e-6
}

// Now returns an interval that holds true time.
//
// This starter returns the local clock's reading as both ends, as if the clock were never wrong.
//
// TODO: read tt.Clock, which also tells you how long it has counted since its last sync. The clock's
// error is at most ε = Base plus Drift times that time (Drift is a rate per second; a Duration is a
// count of nanoseconds, so multiply float64(since) by Drift and convert back). Return the reading
// minus ε as Earliest and plus ε as Latest.
func (tt *TrueTime) Now() Interval {
	local, _ := tt.Clock.Read()
	return Interval{Earliest: local, Latest: local}
}

// After reports whether t has certainly passed.
func (tt *TrueTime) After(t time.Time) bool {
	return tt.Now().Earliest.After(t)
}

// Before reports whether t has certainly not arrived yet.
func (tt *TrueTime) Before(t time.Time) bool {
	return tt.Now().Latest.Before(t)
}
