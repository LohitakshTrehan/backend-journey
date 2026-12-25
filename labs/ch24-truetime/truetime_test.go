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

// newSim starts a simulation, and ends the run with a message if this test is still going after 10
// seconds: a wait that never moves simulated time would otherwise hang it for 10 minutes.
func newSim(t *testing.T) *Sim {
	timer := time.AfterFunc(10*time.Second, func() {
		panic(t.Name() + " is still running after 10 seconds: a wait never ends. Wait for one timestamp, picked before the loop, and sleep with n.TT.Clock.Sleep: time.Sleep doesn't move simulated time")
	})
	t.Cleanup(func() { timer.Stop() })
	return NewSim(start)
}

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
	s.Put("tie", at(20), "first")
	s.Put("tie", at(20), "second")
	s.Put("empty", at(10), "")
	for _, again := range []string{"", ", read a second time"} { // a read must not change the store
		for _, c := range []struct {
			key  string
			ms   int
			want string
			ok   bool
		}{
			{"x", 5, "", false}, {"x", 10, "x1", true}, {"x", 19, "x1", true}, {"x", 20, "x2", true}, {"x", 25, "x2", true},
			{"x", 30, "x3", true}, {"x", 3_600_000, "x3", true}, {"y", 14, "", false}, {"y", 15, "y1", true}, {"z", 50, "", false},
			{"tie", 20, "second", true}, {"tie", 19, "", false}, {"empty", 10, "", true}, {"empty", 9, "", false},
		} {
			got, ok := s.ReadAt(c.key, at(c.ms))
			if got != c.want || ok != c.ok {
				t.Errorf("ReadAt(%q, start+%d ms)%s = %q, %v; want %q, %v", c.key, c.ms, again, got, ok, c.want, c.ok)
			}
		}
		if t.Failed() {
			return
		}
	}
}

// TestIntervalHoldsTrueTime runs five machines for two minutes, whose clocks drift by up to 150 µs a
// second and sync every 30 seconds with up to 0.9 ms of error. Every interval must hold true time,
// and its ε must be Spanner's sawtooth: Base right after a sync, 7 ms just before the next. A sixth
// machine has a worse time source and a better clock: Base is 3 ms and Drift 50e-6.
func TestIntervalHoldsTrueTime(t *testing.T) {
	sim := newSim(t)
	drifts := []float64{-150e-6, -60e-6, 0, 80e-6, 150e-6}
	syncErrors := []time.Duration{-900 * time.Microsecond, 500 * time.Microsecond, 0, -300 * time.Microsecond, 900 * time.Microsecond}
	var nodes []*Node
	for i := range drifts {
		nodes = append(nodes, newNode(sim, NewStore(), fmt.Sprintf("m%d", i+1), drifts[i], syncErrors[i]))
	}
	m6 := newNode(sim, NewStore(), "m6", -40e-6, 0)
	m6.TT.Base, m6.TT.Drift = 3*time.Millisecond, 50e-6
	nodes = append(nodes, m6)
	wrong := "" // the first interval that holds true time, but isn't the reading plus and minus ε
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
			local, counted := n.TT.Clock.Read()
			want := n.TT.Base + time.Duration(n.TT.Drift*float64(counted))
			if eps := iv.Epsilon(); wrong == "" && (eps-want).Abs() > time.Microsecond {
				wrong = fmt.Sprintf("%s, %v after its last sync: ε is %v, want %v: this machine's Base, %v, plus its Drift, %.0f µs a second, times the time its clock has counted. A wider interval is safe, but every commit waits 2ε", n.Name, since, eps, want, n.TT.Base, n.TT.Drift*1e6)
			}
			if off := iv.Earliest.Add(want).Sub(local); wrong == "" && off.Abs() > time.Microsecond {
				wrong = fmt.Sprintf("%s, %v after its last sync: the middle of the interval is %v away from the clock's reading. A machine can read only its own clock: Earliest is the reading minus ε, and Latest plus ε", n.Name, since, off)
			}
		}
		sim.Advance(step)
	}
	if wrong != "" {
		t.Fatal(wrong)
	}
}

// TestIntervalAfterMissedSync runs one machine for 90 seconds without a sync, as if it couldn't reach
// the time masters. Its interval must still hold true time, growing past 7 ms as its error does.
func TestIntervalAfterMissedSync(t *testing.T) {
	sim := newSim(t)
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
	sim, store := newSim(t), NewStore()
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
	sim := newSim(t)
	n := newNode(sim, NewStore(), "n", 100e-6, 0)
	sim.Advance(10 * time.Second)
	// ε is now 3 ms: Base, 1 ms, plus 200 µs for each of the 10.001 s the clock counted.
	eps := base + time.Duration(drift*float64(10*time.Second)*(1+100e-6))
	before, latest := sim.Now(), n.TT.Now().Latest
	s := n.Commit(map[string]string{"x": "1"})
	if !s.Equal(latest) {
		t.Fatalf("Commit's timestamp is %v away from TT.Now().Latest when it began: below it, it can be before the true time of the commit, and above it, the wait is longer than it needs", s.Sub(latest))
	}
	took := sim.Now().Sub(before)
	if took < 2*eps-10*time.Microsecond {
		t.Fatalf("Commit returned after %v of true time; with ε at %v, it must wait until its timestamp has certainly passed, about 2ε, %v", took, eps, 2*eps)
	}
	if took > 2*eps+500*time.Microsecond {
		t.Fatalf("Commit took %v of true time; 2ε is %v, so it waited longer than it needed", took, 2*eps)
	}
}

// TestCommitWritesAtItsTimestamp commits three keys at once. All three must sit at the timestamp Commit
// returns, and nowhere before it, and that timestamp must have certainly passed when Commit returns.
func TestCommitWritesAtItsTimestamp(t *testing.T) {
	sim := newSim(t)
	n := newNode(sim, NewStore(), "n", 100e-6, 0)
	sim.Advance(10 * time.Second)
	writes := map[string]string{"x": "1", "y": "2", "z": "3"}
	latest := n.TT.Now().Latest
	sim.onAdvance = func() { // another client looks at the store while Commit waits
		if n.TT.After(latest) {
			return
		}
		for k := range writes {
			if v, ok := n.Store.ReadAt(k, start.Add(time.Hour)); ok {
				t.Errorf("%q already has the version %q during the commit wait: put the writes in the store after it, so nobody sees a commit whose timestamp may still be in the future", k, v)
				sim.onAdvance = nil
				return
			}
		}
	}
	s := n.Commit(writes)
	sim.onAdvance = nil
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
	if s := n.Commit(nil); !n.TT.After(s) {
		t.Fatalf("a commit with no writes returned timestamp %v before it had certainly passed", s.Format("15:04:05.000000"))
	}
}

// TestReadWaitIsShort reads a key nobody wrote. Read must say so, return only once its timestamp has
// certainly passed, and wait about 2ε, not much more.
func TestReadWaitIsShort(t *testing.T) {
	sim := newSim(t)
	n := newNode(sim, NewStore(), "n", 100e-6, 0)
	sim.Advance(10 * time.Second)
	eps := base + time.Duration(drift*float64(10*time.Second)*(1+100e-6))
	before, latest := sim.Now(), n.TT.Now().Latest
	v, ok, at := n.Read("missing")
	took := sim.Now().Sub(before)
	if ok {
		t.Fatalf("Read of a key nobody wrote returned %q, true; want false", v)
	}
	if !at.Equal(latest) {
		t.Fatalf("Read's timestamp is %v away from TT.Now().Latest when it began: below it, it can miss a commit that was already acknowledged", at.Sub(latest))
	}
	if !n.TT.After(at) {
		t.Fatalf("Read returned before its timestamp, %v, had certainly passed", at.Format("15:04:05.000000"))
	}
	if took > 2*eps+500*time.Microsecond {
		t.Fatalf("Read took %v of true time; 2ε is %v, so it waited longer than it needed", took, 2*eps)
	}
	n.Store.Put("empty", start, "")
	if v, ok, _ := n.Read("empty"); v != "" || !ok {
		t.Fatalf("Read of a key whose value is empty returned %q, %v; want \"\", true: pass on what ReadAt says", v, ok)
	}
}

// TestReadSeesEarlierCommit commits on the fast node, then reads 1 ms later on the slow one, whose
// clock is about 9 ms behind the fast one's. The read must see the commit, and not a later one that
// reaches the store while it waits.
func TestReadSeesEarlierCommit(t *testing.T) {
	sim, store := newSim(t), NewStore()
	fast, slow := fastAndSlow(sim, store)
	s := fast.Commit(map[string]string{"x": "new"})
	sim.Advance(time.Millisecond)
	after := slow.TT.Now().Latest.Add(time.Nanosecond) // just above the read's timestamp
	sim.onAdvance = func() {
		sim.onAdvance = nil
		store.Put("x", after, "later")
	}
	v, ok, at := slow.Read("x")
	sim.onAdvance = nil
	if v == "later" {
		t.Fatalf("a read on slow says it read at %v, but returned a version from %v, which reached the store while the read waited: read as of s, not of the time after the wait", at.Format("15:04:05.000000000"), after.Format("15:04:05.000000000"))
	}
	if !ok || v != "new" {
		t.Fatalf("a read on slow, after the commit at %v was acknowledged, read at %v and got %q, %v; want \"new\"", s.Format("15:04:05.000000"), at.Format("15:04:05.000000"), v, ok)
	}
}

// TestReadIsRepeatable reads on the fast node. If the read waits, the slow node commits meanwhile, at a
// timestamp below the read's, so the read must return that commit's value. Then the slow node commits
// again, 1 ms after the read. That commit must get a later timestamp than the read, so the read's
// snapshot never changes.
func TestReadIsRepeatable(t *testing.T) {
	sim, store := newSim(t), NewStore()
	store.Put("x", start, "old")
	fast, slow := fastAndSlow(sim, store)
	sim.onAdvance = func() {
		sim.onAdvance = nil // only once
		slow.Commit(map[string]string{"x": "meanwhile"})
	}
	v, ok, at := fast.Read("x")
	sim.onAdvance = nil
	if !ok {
		t.Fatalf("fast.Read(\"x\") = %q, false; want true: x has had a value for 25 s", v)
	}
	if now, _ := store.ReadAt("x", at); v != now {
		t.Fatalf("fast.Read(\"x\") returned %q, read at %v, but the state as of that time is %q. Wait first, and then read the store: a commit with a lower timestamp can land during the wait", v, at.Format("15:04:05.000000"), now)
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
