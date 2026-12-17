package consensus

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/hashicorp/raft"
)

// t0 is long past, so an FSM that reads its own clock instead of the command's Now decides wrongly.
var t0 = time.Date(2001, 1, 1, 0, 0, 0, 0, time.UTC)

// apply hands f one log entry, at index, holding c.
func apply(t *testing.T, f *FSM, index uint64, c Command) Result {
	t.Helper()
	data, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	res, ok := f.Apply(&raft.Log{Index: index, Term: 1, Type: raft.LogCommand, Data: data}).(Result)
	if !ok {
		t.Fatalf("Apply must return a Result")
	}
	return res
}

func checkLease(t *testing.T, what string, res Result, owner string, token uint64, expires time.Time) {
	t.Helper()
	if res.Err != nil {
		t.Fatalf("%s: got error %v, want a lease for %s", what, res.Err, owner)
	}
	if l := res.Lease; l.Owner != owner || l.Token != token || !l.Expires.Equal(expires) {
		t.Fatalf("%s: got lease %+v, want owner %s, token %d, expiring at %v", what, l, owner, token, expires)
	}
}

// TestApplyUsesCommandTime checks that an FSM decides from the time in the command, which the leader
// wrote, and uses the entry's log index as the fencing token.
func TestApplyUsesCommandTime(t *testing.T) {
	f := NewFSM()
	res := apply(t, f, 5, Command{Op: "acquire", Name: "job", Owner: "a", TTL: 10 * time.Second, Now: t0})
	checkLease(t, "a's acquire, at log index 5", res, "a", 5, t0.Add(10*time.Second))

	res = apply(t, f, 6, Command{Op: "acquire", Name: "job", Owner: "b", TTL: 10 * time.Second, Now: t0.Add(5 * time.Second)})
	if !errors.Is(res.Err, ErrHeld) {
		t.Fatalf("b's acquire 5 s into a's 10 s lease: got %+v, want ErrHeld. Decide with the command's Now, not time.Now(): replicas apply the same entry at different moments, and must all decide the same way", res)
	}
	if res.Lease.Owner != "a" {
		t.Fatalf("an ErrHeld result should carry the holder's lease, a's; got %+v", res.Lease)
	}

	res = apply(t, f, 7, Command{Op: "acquire", Name: "job", Owner: "b", TTL: 10 * time.Second, Now: t0.Add(11 * time.Second)})
	checkLease(t, "b's acquire after a's lease expired, at log index 7", res, "b", 7, t0.Add(21*time.Second))

	// Another lock is independent.
	res = apply(t, f, 8, Command{Op: "acquire", Name: "other", Owner: "a", TTL: time.Second, Now: t0.Add(11 * time.Second)})
	checkLease(t, "a's acquire of another lock", res, "a", 8, t0.Add(12*time.Second))
}

// TestRenewAndRelease checks that the holder's second acquire renews its lease with the same token,
// and that only the holder, with its token, can release.
func TestRenewAndRelease(t *testing.T) {
	f := NewFSM()
	apply(t, f, 5, Command{Op: "acquire", Name: "job", Owner: "a", TTL: 10 * time.Second, Now: t0})
	res := apply(t, f, 9, Command{Op: "acquire", Name: "job", Owner: "a", TTL: 10 * time.Second, Now: t0.Add(5 * time.Second)})
	checkLease(t, "a's second acquire, 5 s in, which renews", res, "a", 5, t0.Add(15*time.Second))

	for _, c := range []Command{
		{Op: "release", Name: "job", Owner: "b", Token: 5, Now: t0.Add(6 * time.Second)},
		{Op: "release", Name: "job", Owner: "a", Token: 4, Now: t0.Add(6 * time.Second)},
		{Op: "release", Name: "nothing", Owner: "a", Token: 5, Now: t0.Add(6 * time.Second)},
	} {
		if res := apply(t, f, 10, c); !errors.Is(res.Err, ErrNotHolder) {
			t.Fatalf("release by %s with token %d of %q: got %+v, want ErrNotHolder", c.Owner, c.Token, c.Name, res)
		}
	}
	if res := apply(t, f, 11, Command{Op: "release", Name: "job", Owner: "a", Token: 5, Now: t0.Add(7 * time.Second)}); res.Err != nil {
		t.Fatalf("a's release with its token: got %v, want no error", res.Err)
	}
	res = apply(t, f, 12, Command{Op: "acquire", Name: "job", Owner: "b", TTL: 10 * time.Second, Now: t0.Add(8 * time.Second)})
	checkLease(t, "b's acquire after a released", res, "b", 12, t0.Add(18*time.Second))
	if res := apply(t, f, 13, Command{Op: "release", Name: "job", Owner: "a", Token: 5, Now: t0.Add(9 * time.Second)}); !errors.Is(res.Err, ErrNotHolder) {
		t.Fatalf("a's late second release, while b holds the lock: got %+v, want ErrNotHolder", res)
	}
	// b's lease expired before b asked again, so someone else could have held the lock in between:
	// that's a new grant, with a new token.
	res = apply(t, f, 20, Command{Op: "acquire", Name: "job", Owner: "b", TTL: 10 * time.Second, Now: t0.Add(30 * time.Second)})
	checkLease(t, "b's acquire after its own lease expired, at log index 20", res, "b", 20, t0.Add(40*time.Second))
}

// TestSnapshotIsACopy takes a snapshot, changes the FSM, and only then writes the snapshot out, as
// Raft does while Apply goes on. The snapshot must hold the leases as they were, and restoring it
// must replace whatever the FSM held before.
func TestSnapshotIsACopy(t *testing.T) {
	f := NewFSM()
	apply(t, f, 5, Command{Op: "acquire", Name: "job", Owner: "a", TTL: 10 * time.Second, Now: t0})
	snap, err := f.Snapshot()
	if err != nil {
		t.Fatalf("Snapshot: %v", err)
	}
	apply(t, f, 6, Command{Op: "release", Name: "job", Owner: "a", Token: 5, Now: t0.Add(time.Second)})
	apply(t, f, 7, Command{Op: "acquire", Name: "later", Owner: "b", TTL: 10 * time.Second, Now: t0.Add(time.Second)})

	store := raft.NewInmemSnapshotStore()
	sink, err := store.Create(1, 5, 1, raft.Configuration{}, 1, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := snap.Persist(sink); err != nil {
		t.Fatalf("Persist: %v", err)
	}
	snap.Release()
	_, rc, err := store.Open(sink.ID())
	if err != nil {
		t.Fatal(err)
	}

	g := NewFSM()
	apply(t, g, 1, Command{Op: "acquire", Name: "stale", Owner: "c", TTL: time.Hour, Now: t0})
	if err := g.Restore(rc); err != nil {
		t.Fatalf("Restore: %v", err)
	}
	if l, ok := g.Lease("job"); !ok || l.Owner != "a" || l.Token != 5 {
		t.Fatalf("the snapshot, taken while a held \"job\", restored as %+v, %v. Copy the leases in Snapshot: Raft writes the copy out later, while Apply keeps changing the FSM", l, ok)
	}
	if l, ok := g.Lease("later"); ok {
		t.Fatalf("the snapshot holds %+v, granted after it was taken. Copy the leases in Snapshot", l)
	}
	if l, ok := g.Lease("stale"); ok {
		t.Fatalf("after Restore, the FSM still holds %+v, which the snapshot doesn't. Restore replaces the leases, it doesn't add to them", l)
	}
}

// newCluster starts a cluster for one test, and stops it when the test ends.
func newCluster(t *testing.T, n int, clock Clock, tweak func(i int, c *raft.Config)) *Cluster {
	t.Helper()
	c, err := NewCluster(n, clock, tweak)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Shutdown)
	return c
}

func leader(t *testing.T, c *Cluster) *Node {
	t.Helper()
	l, err := c.Leader(5 * time.Second)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

// waitFor polls cond until it's true, or fails the test after 3 seconds.
func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	for deadline := time.Now().Add(3 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if cond() {
			return
		}
	}
	t.Fatalf("timed out waiting until %s", what)
}

func acquire(t *testing.T, n *Node, owner string) Lease {
	t.Helper()
	l, err := n.Service.Acquire("job", owner, 10*time.Second)
	if err != nil {
		t.Fatalf("%s's Acquire on the leader, %s: %v", owner, n.ID, err)
	}
	if l.Owner != owner || l.Token == 0 {
		t.Fatalf("%s's Acquire returned lease %+v, want owner %s and a token", owner, l, owner)
	}
	return l
}

// TestFollowerRedirects checks that only the leader grants: a follower names the leader instead.
func TestFollowerRedirects(t *testing.T) {
	c := newCluster(t, 3, NewFakeClock(t0), nil)
	l := leader(t, c)
	waitFor(t, "every follower knows the leader", func() bool {
		for _, f := range c.Followers(l) {
			if addr, _ := f.Raft.LeaderWithID(); addr != l.Addr {
				return false
			}
		}
		return true
	})
	for _, f := range c.Followers(l) {
		_, err := f.Service.Acquire("job", "a", 10*time.Second)
		var nl *NotLeaderError
		if !errors.As(err, &nl) || nl.Leader != string(l.Addr) {
			t.Fatalf("Acquire on follower %s: got %v, want a *NotLeaderError naming the leader, %s", f.ID, err, l.Addr)
		}
		if _, err := f.Service.Holder("job"); !errors.As(err, &nl) {
			t.Fatalf("Holder on follower %s: got %v, want a *NotLeaderError", f.ID, err)
		}
	}
	lease := acquire(t, l, "a")
	waitFor(t, "every node's FSM has a's lease", func() bool {
		for _, n := range c.Nodes {
			if got, ok := n.FSM.Lease("job"); !ok || got.Owner != "a" || got.Token != lease.Token {
				return false
			}
		}
		return true
	})
}

// TestAcquireRelease checks the lock on a healthy cluster.
func TestAcquireRelease(t *testing.T) {
	c := newCluster(t, 3, NewFakeClock(t0), nil)
	l := leader(t, c)
	a := acquire(t, l, "a")
	if _, err := l.Service.Acquire("job", "b", 10*time.Second); !errors.Is(err, ErrHeld) {
		t.Fatalf("b's Acquire while a holds the lock: got %v, want ErrHeld", err)
	}
	if again := acquire(t, l, "a"); again.Token != a.Token {
		t.Fatalf("a's second Acquire returned token %d, want its first token, %d", again.Token, a.Token)
	}
	if got, err := l.Service.Holder("job"); err != nil || got.Owner != "a" {
		t.Fatalf("Holder while a holds the lock: got %+v, %v", got, err)
	}
	if err := l.Service.Release("job", "b", a.Token); !errors.Is(err, ErrNotHolder) {
		t.Fatalf("b's Release of a's lock: got %v, want ErrNotHolder. Return the Result's error", err)
	}
	if err := l.Service.Release("job", "a", a.Token); err != nil {
		t.Fatalf("a's Release: %v", err)
	}
	if _, err := l.Service.Holder("job"); !errors.Is(err, ErrNotHeld) {
		t.Fatalf("Holder after a's release: got %v, want ErrNotHeld", err)
	}
	b := acquire(t, l, "b")
	if b.Token <= a.Token {
		t.Fatalf("b's token %d isn't above a's, %d", b.Token, a.Token)
	}
}

// TestFailover crashes the leader while a holds the lock. The lease must survive on the new leader,
// and when it expires, b's write with its higher token must win over a's late write.
func TestFailover(t *testing.T) {
	clock := NewFakeClock(t0)
	c := newCluster(t, 3, clock, nil)
	old := leader(t, c)
	a := acquire(t, old, "a")
	c.Stop(old)
	l := leader(t, c)
	if got, err := l.Service.Holder("job"); err != nil || got.Owner != "a" || got.Token != a.Token {
		t.Fatalf("Holder on the new leader, %s, right after the failover: got %+v, %v; want a's lease. Its FSM may not have applied every committed entry yet: read through the log", l.ID, got, err)
	}
	if _, err := l.Service.Acquire("job", "b", 10*time.Second); !errors.Is(err, ErrHeld) {
		t.Fatalf("b's Acquire on the new leader, %s, while a's lease lasts: got %v, want ErrHeld", l.ID, err)
	}

	clock.Advance(11 * time.Second) // a pauses past its lease
	if got, err := l.Service.Holder("job"); !errors.Is(err, ErrNotHeld) {
		t.Fatalf("Holder after a's lease expired: got %+v, %v; want ErrNotHeld", got, err)
	}
	b := acquire(t, l, "b")
	if b.Token <= a.Token {
		t.Fatalf("b's token %d, from the new leader, isn't above a's, %d", b.Token, a.Token)
	}
	store := NewStore()
	if err := store.Write(b.Token, "report", "from b"); err != nil {
		t.Fatal(err)
	}
	if err := store.Write(a.Token, "report", "from a"); !errors.Is(err, ErrStaleToken) {
		t.Fatalf("a's late write with token %d after b's with %d: got %v, want ErrStaleToken", a.Token, b.Token, err)
	}
}

// TestIsolatedLeaderCannotGrant cuts the leader off. It can't reach a majority, so it must not grant
// the lock; the other two elect a leader that can.
func TestIsolatedLeaderCannotGrant(t *testing.T) {
	c := newCluster(t, 3, NewFakeClock(t0), nil)
	old := leader(t, c)
	c.Isolate(old)
	if l, err := old.Service.Acquire("job", "a", 10*time.Second); err == nil {
		t.Fatalf("the isolated leader, %s, granted %+v. It can't reach a majority, so nothing it proposes can commit: wait for the Apply future", old.ID, l)
	}
	if l, ok := old.FSM.Lease("job"); ok {
		t.Fatalf("the isolated leader's FSM applied %+v, which no majority accepted", l)
	}
	l := leader(t, c)
	b := acquire(t, l, "b")
	c.Heal()
	waitFor(t, "the old leader, back in the cluster, has b's lease", func() bool {
		got, ok := old.FSM.Lease("job")
		return ok && got.Owner == "b" && got.Token == b.Token
	})
}

// TestHolderIsLinearizable keeps an isolated leader believing it leads for a second, while the others
// move the lock from a to b. Its Holder must not report a, which is no longer true.
func TestHolderIsLinearizable(t *testing.T) {
	slow := func(i int, c *raft.Config) {
		if i == 0 { // n1 notices it lost the others only after a second
			c.HeartbeatTimeout, c.ElectionTimeout, c.LeaderLeaseTimeout = time.Second, time.Second, time.Second
		}
	}
	c := newCluster(t, 3, NewFakeClock(t0), slow)
	n1 := c.Nodes[0]
	if l := leader(t, c); l != n1 {
		if err := l.Raft.LeadershipTransferToServer(raft.ServerID(n1.ID), n1.Addr).Error(); err != nil {
			t.Fatal(err)
		}
		if l := leader(t, c); l != n1 {
			t.Fatalf("leadership moved to %s, not n1", l.ID)
		}
	}
	a := acquire(t, n1, "a")
	c.Isolate(n1)
	l := leader(t, c)
	if err := l.Service.Release("job", "a", a.Token); err != nil {
		t.Fatalf("a's Release on the new leader, %s: %v", l.ID, err)
	}
	acquire(t, l, "b")
	if n1.Raft.State() != raft.Leader {
		t.Logf("n1 already knows it lost the leadership; the check below is weaker")
	}
	if got, err := n1.Service.Holder("job"); err == nil {
		t.Fatalf("the isolated n1 answered Holder with %+v, but b holds the lock now. Its FSM is out of date: confirm the leadership through the log (Raft.Barrier) before reading it", got)
	}
}

// TestNewNodeCatchesUpFromSnapshot compacts the leader's log, then adds a fourth node. The log it
// would need is gone, so the leader sends a snapshot of its FSM, which the new node restores.
func TestNewNodeCatchesUpFromSnapshot(t *testing.T) {
	keep := func(i int, c *raft.Config) {
		c.TrailingLogs = 0 // keep no log entries behind a snapshot
		c.SnapshotThreshold = 1 << 20
	}
	c := newCluster(t, 3, NewFakeClock(t0), keep)
	l := leader(t, c)
	want := map[string]Lease{}
	for _, name := range []string{"job", "report", "backup"} {
		lease, err := l.Service.Acquire(name, "owner-of-"+name, time.Minute)
		if err != nil {
			t.Fatalf("Acquire %q: %v", name, err)
		}
		want[name] = lease
	}
	if err := l.Service.Release("backup", "owner-of-backup", want["backup"].Token); err != nil {
		t.Fatal(err)
	}
	delete(want, "backup")
	if err := l.Raft.Snapshot().Error(); err != nil {
		t.Fatalf("the leader couldn't take a snapshot: %v", err)
	}
	n4, err := c.AddNode(keep)
	if err != nil {
		t.Fatal(err)
	}
	if err := l.Raft.AddVoter(raft.ServerID(n4.ID), n4.Addr, 0, 2*time.Second).Error(); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "n4, restored from the snapshot, has the leases", func() bool {
		for name, w := range want {
			got, ok := n4.FSM.Lease(name)
			if !ok || got.Owner != w.Owner || got.Token != w.Token || !got.Expires.Equal(w.Expires) {
				return false
			}
		}
		_, gone := n4.FSM.Lease("backup")
		return !gone
	})
}
