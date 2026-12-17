package truetime

import (
	"fmt"
	"testing"
	"time"
)

var start = time.Date(2027, 6, 21, 9, 0, 0, 0, time.UTC)

// Spanner's settings: 1 ms of error right after a sync, and 200 µs of assumed drift per second.
const (
	base  = time.Millisecond
	drift = 200e-6
)

func newNode(sim *Sim, store *Store, name string, actualDrift float64, syncError time.Duration) *Node {
	return &Node{Name: name, Store: store, TT: &TrueTime{Clock: NewLocalClock(sim, actualDrift, syncError), Base: base, Drift: drift}}
}

// TestReadAt checks the store's reads as of a timestamp.
func TestReadAt(t *testing.T) {
	s := NewStore()
	at := func(ms int) time.Time { return start.Add(time.Duration(ms) * time.Millisecond) }
	s.Put("x", at(30), "x3")
	s.Put("x", at(10), "x1")
	s.Put("x", at(20), "x2")
	s.Put("y", at(15), "y1")
	for _, c := range []struct {
		key  string
		ms   int
		want string
	}{
		{"x", 5, ""}, {"x", 10, "x1"}, {"x", 19, "x1"}, {"x", 20, "x2"}, {"x", 25, "x2"},
		{"x", 30, "x3"}, {"x", 3_600_000, "x3"}, {"y", 14, ""}, {"y", 15, "y1"}, {"z", 50, ""},
	} {
		got, ok := s.ReadAt(c.key, at(c.ms))
		if got != c.want || ok != (c.want != "") {
			t.Errorf("ReadAt(%q, start+%d ms) = %q, %v; want %q, %v", c.key, c.ms, got, ok, c.want, c.want != "")
		}
	}
}

// TestIntervalHoldsTrueTime runs five machines for two minutes, whose clocks drift by up to 150 µs a
// second and sync every 30 seconds with up to 0.9 ms of error. Every interval must hold true time,
// and its ε must stay within Spanner's sawtooth: Base right after a sync, at most 7 ms just before
// the next.
func TestIntervalHoldsTrueTime(t *testing.T) {
	sim := NewSim(start)
	drifts := []float64{-150e-6, -60e-6, 0, 80e-6, 150e-6}
	syncErrors := []time.Duration{-900 * time.Microsecond, 500 * time.Microsecond, 0, -300 * time.Microsecond, 900 * time.Microsecond}
	var nodes []*Node
	for i := range drifts {
		nodes = append(nodes, newNode(sim, NewStore(), fmt.Sprintf("m%d", i+1), drifts[i], syncErrors[i]))
	}
	const step, syncEvery = 10 * time.Millisecond, 30 * time.Second
	for elapsed := time.Duration(0); elapsed <= 2*time.Minute; elapsed += step {
		since := elapsed % syncEvery
		if since == 0 && elapsed > 0 {
			for i, n := range nodes {
				n.TT.Clock.Sync(syncErrors[(i+int(elapsed/syncEvery))%len(syncErrors)])
			}
		}
		now := sim.Now()
		for _, n := range nodes {
			iv := n.TT.Now()
			if iv.Earliest.After(now) || iv.Latest.Before(now) {
				t.Fatalf("%s, %v after its last sync: interval [%v, %v] doesn't hold true time, %v. Its error grows with the time since the sync", n.Name, since, iv.Earliest.Format("15:04:05.000000"), iv.Latest.Format("15:04:05.000000"), now.Format("15:04:05.000000"))
			}
			eps := iv.Epsilon()
			if since == 0 && eps > base+10*time.Microsecond {
				t.Fatalf("%s, just synced: ε is %v, want Base, %v", n.Name, eps, base)
			}
			if eps > 7*time.Millisecond+10*time.Microsecond {
				t.Fatalf("%s, %v after its last sync: ε is %v, more than Base plus Drift times 30 s, 7 ms. A wider interval is safe, but every commit waits 2ε", n.Name, since, eps)
			}
		}
		sim.Advance(step)
	}
}

// TestIntervalAfterMissedSync runs one machine for 90 seconds without a sync, as if it couldn't reach
// the time masters. Its interval must still hold true time, growing past 7 ms as its error does.
func TestIntervalAfterMissedSync(t *testing.T) {
	sim := NewSim(start)
	n := newNode(sim, NewStore(), "m", -150e-6, -900*time.Microsecond)
	for range 9000 {
		sim.Advance(10 * time.Millisecond)
		now := sim.Now()
		if iv := n.TT.Now(); iv.Earliest.After(now) || iv.Latest.Before(now) {
			t.Fatalf("%v without a sync: interval [%v, %v] doesn't hold true time, %v. Don't cap the error: it keeps growing until the next sync", now.Sub(start), iv.Earliest.Format("15:04:05.000000"), iv.Latest.Format("15:04:05.000000"), now.Format("15:04:05.000000"))
		}
	}
}

// fastAndSlow returns two nodes 25 s after their last sync: fast reads about 4.65 ms ahead of true
// time, slow about 4.65 ms behind.
func fastAndSlow(sim *Sim, store *Store) (fast, slow *Node) {
	fast = newNode(sim, store, "fast", 150e-6, 900*time.Microsecond)
	slow = newNode(sim, store, "slow", -150e-6, -900*time.Microsecond)
	sim.Advance(25 * time.Second)
	return fast, slow
}

// TestCommitOrder commits ten transactions in turn on a fast and a slow node; each starts 1 ms after
// the one before was acknowledged. Their timestamps must follow that order.
func TestCommitOrder(t *testing.T) {
	sim, store := NewSim(start), NewStore()
	fast, slow := fastAndSlow(sim, store)
	var prev time.Time
	for i := range 10 {
		n := []*Node{fast, slow}[i%2]
		s := n.Commit(map[string]string{"x": fmt.Sprint(i)})
		if i > 0 && !s.After(prev) {
			t.Fatalf("commit %d, on %s, started after commit %d was acknowledged, but got timestamp %v, not after %v. The store orders them backward: a read as of any later timestamp returns commit %d's value, though commit %d came after it", i, n.Name, i-1, s.Format("15:04:05.000000"), prev.Format("15:04:05.000000"), i-1, i)
		}
		prev = s
		sim.Advance(time.Millisecond)
	}
	if v, _ := store.ReadAt("x", prev); v != "9" {
		t.Fatalf("after ten commits, x as of the last one's timestamp is %q, want \"9\"", v)
	}
}

// TestCommitWaitIsShort checks that a commit waits out its uncertainty, about 2ε, and not much more.
func TestCommitWaitIsShort(t *testing.T) {
	sim := NewSim(start)
	n := newNode(sim, NewStore(), "n", 100e-6, 0)
	sim.Advance(10 * time.Second)
	// ε is now 3 ms: Base, 1 ms, plus 200 µs for each of the 10.001 s the clock counted.
	eps := base + time.Duration(drift*float64(10*time.Second)*(1+100e-6))
	before := sim.Now()
	n.Commit(map[string]string{"x": "1"})
	took := sim.Now().Sub(before)
	if took < 2*eps-10*time.Microsecond {
		t.Fatalf("Commit returned after %v of true time; with ε at %v, it must wait until its timestamp has certainly passed, about 2ε, %v", took, eps, 2*eps)
	}
	if took > 2*eps+time.Millisecond {
		t.Fatalf("Commit took %v of true time; 2ε is %v, so it waited longer than it needed", took, 2*eps)
	}
}

// TestCommitWritesAtItsTimestamp commits three keys at once. All three must sit at the timestamp Commit
// returns, and nowhere before it, and that timestamp must have certainly passed when Commit returns.
func TestCommitWritesAtItsTimestamp(t *testing.T) {
	sim := NewSim(start)
	n := newNode(sim, NewStore(), "n", 100e-6, 0)
	sim.Advance(10 * time.Second)
	writes := map[string]string{"x": "1", "y": "2", "z": "3"}
	s := n.Commit(writes)
	if !n.TT.After(s) {
		t.Fatalf("Commit returned timestamp %v before it had certainly passed: wait until TT.After(s), not for a fixed time", s.Format("15:04:05.000000"))
	}
	for k, want := range writes {
		if v, ok := n.Store.ReadAt(k, s); !ok || v != want {
			t.Fatalf("ReadAt(%q) at the commit's timestamp = %q, %v; want %q. Put every write at the timestamp Commit returns", k, v, ok, want)
		}
		if v, ok := n.Store.ReadAt(k, s.Add(-time.Nanosecond)); ok {
			t.Fatalf("%q has the version %q before the commit's timestamp: one transaction's writes share one timestamp", k, v)
		}
	}
}

// TestReadWaitIsShort reads a key nobody wrote. Read must say so, return only once its timestamp has
// certainly passed, and wait about 2ε, not much more.
func TestReadWaitIsShort(t *testing.T) {
	sim := NewSim(start)
	n := newNode(sim, NewStore(), "n", 100e-6, 0)
	sim.Advance(10 * time.Second)
	eps := base + time.Duration(drift*float64(10*time.Second)*(1+100e-6))
	before := sim.Now()
	v, ok, at := n.Read("missing")
	took := sim.Now().Sub(before)
	if ok {
		t.Fatalf("Read of a key nobody wrote returned %q, true; want false", v)
	}
	if !n.TT.After(at) {
		t.Fatalf("Read returned before its timestamp, %v, had certainly passed", at.Format("15:04:05.000000"))
	}
	if took > 2*eps+time.Millisecond {
		t.Fatalf("Read took %v of true time; 2ε is %v, so it waited longer than it needed", took, 2*eps)
	}
}

// TestReadSeesEarlierCommit commits on the fast node, then reads 1 ms later on the slow one, whose
// clock is about 9 ms behind the fast one's. The read must see the commit.
func TestReadSeesEarlierCommit(t *testing.T) {
	sim, store := NewSim(start), NewStore()
	fast, slow := fastAndSlow(sim, store)
	s := fast.Commit(map[string]string{"x": "new"})
	sim.Advance(time.Millisecond)
	v, ok, at := slow.Read("x")
	if !ok || v != "new" {
		t.Fatalf("a read on slow, after the commit at %v was acknowledged, read at %v and got %q, %v; want \"new\"", s.Format("15:04:05.000000"), at.Format("15:04:05.000000"), v, ok)
	}
}

// TestReadIsRepeatable reads on the fast node, then commits a new value on the slow one 1 ms later.
// The commit must get a later timestamp than the read, so the read's snapshot never changes.
func TestReadIsRepeatable(t *testing.T) {
	sim, store := NewSim(start), NewStore()
	store.Put("x", start, "old")
	fast, slow := fastAndSlow(sim, store)
	v, ok, at := fast.Read("x")
	if !ok || v != "old" {
		t.Fatalf("fast.Read(\"x\") = %q, %v; want \"old\"", v, ok)
	}
	sim.Advance(time.Millisecond)
	s := slow.Commit(map[string]string{"x": "new"})
	if !s.After(at) {
		t.Fatalf("a commit that started after the read finished got timestamp %v, not after the read's, %v. Reading x again at %v now returns a different value: before returning, wait until the read's timestamp has certainly passed", s.Format("15:04:05.000000"), at.Format("15:04:05.000000"), at.Format("15:04:05.000000"))
	}
	if again, _ := store.ReadAt("x", at); again != v {
		t.Fatalf("x as of the read's timestamp was %q, and is now %q", v, again)
	}
}
