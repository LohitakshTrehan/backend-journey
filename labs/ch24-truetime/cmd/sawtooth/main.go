// Command sawtooth prints one machine's TrueTime error bound, ε, every 5 seconds for two minutes,
// with its clock's real error, so you can see Spanner's sawtooth: ε grows between syncs, which come
// every 30 seconds, and the real error always stays inside it.
package main

import (
	"fmt"
	"time"

	"truetime"
)

func main() {
	sim := truetime.NewSim(time.Date(2027, 6, 21, 9, 0, 0, 0, time.UTC))
	clock := truetime.NewLocalClock(sim, 150e-6, 800*time.Microsecond)
	tt := &truetime.TrueTime{Clock: clock, Base: time.Millisecond, Drift: 200e-6}
	fmt.Println("elapsed   ε         real error   inside?")
	for elapsed := time.Duration(0); elapsed <= 2*time.Minute; elapsed += 5 * time.Second {
		if elapsed > 0 && elapsed%(30*time.Second) == 0 {
			clock.Sync(800 * time.Microsecond)
		}
		iv := tt.Now()
		local, _ := clock.Read()
		inside := !iv.Earliest.After(sim.Now()) && !iv.Latest.Before(sim.Now())
		fmt.Printf("%-9v %-9v %-12v %v\n", elapsed, iv.Epsilon().Round(10*time.Microsecond), local.Sub(sim.Now()).Round(10*time.Microsecond), inside)
		sim.Advance(5 * time.Second)
	}
}
