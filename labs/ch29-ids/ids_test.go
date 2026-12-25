package ids

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

// at is a time this many milliseconds after the epoch.
func at(ms int64) time.Time { return Epoch.Add(time.Duration(ms) * time.Millisecond) }

func mustNext(t *testing.T, g *Generator) ID {
	t.Helper()
	id, err := g.Next()
	if err != nil {
		t.Fatalf("Next: %v", err)
	}
	return id
}

func TestIDLayout(t *testing.T) {
	clock := NewFakeClock(at(1234).Add(700 * time.Microsecond)) // still millisecond 1,234
	g, err := NewGenerator(7, WithClock(clock))
	if err != nil {
		t.Fatal(err)
	}
	first := mustNext(t, g)
	if want := ID(1234<<22 | 7<<12); first != want {
		t.Fatalf("first ID, 0.7 ms into millisecond 1,234 = %d, want %d: 41 bits of whole milliseconds, 10 of worker, 12 of sequence", first, want)
	}
	if p := Decode(first); !p.Time.Equal(at(1234)) || p.Worker != 7 || p.Sequence != 0 {
		t.Fatalf("Decode(first) = %+v", p)
	}
	if p := Decode(mustNext(t, g)); p.Sequence != 1 || !p.Time.Equal(at(1234)) {
		t.Fatalf("the second ID in the same millisecond has sequence %d, want 1", p.Sequence)
	}
	clock.Advance(time.Millisecond)
	if p := Decode(mustNext(t, g)); p.Sequence != 0 || !p.Time.Equal(at(1235)) {
		t.Fatalf("a new millisecond starts the sequence again at 0, got %+v", p)
	}
	far := int64(1<<40 + 123) // about 35 years after the epoch
	p := Decode(ID(far<<22 | MaxWorker<<12 | MaxSequence))
	if p.Worker != MaxWorker || p.Sequence != MaxSequence {
		t.Fatalf("Decode of the largest worker and sequence = %+v", p)
	}
	if !p.Time.Equal(at(far)) {
		t.Fatalf("Decode of an ID made %d ms after the epoch: time %v, want %v exactly: count in whole numbers, not in floats", far, p.Time, at(far))
	}
}

func TestWorkerRange(t *testing.T) {
	for _, worker := range []int64{-1, MaxWorker + 1} {
		if _, err := NewGenerator(worker); err == nil {
			t.Errorf("NewGenerator(%d) should fail: 10 bits hold 0 to %d", worker, MaxWorker)
		}
	}
	if _, err := NewGenerator(MaxWorker); err != nil {
		t.Errorf("NewGenerator(%d): %v", MaxWorker, err)
	}
}

func TestIDsIncreaseOnTheRealClock(t *testing.T) {
	g, _ := NewGenerator(1)
	prev := ID(-1)
	for i := 0; i < 200_000; i++ {
		id := mustNext(t, g)
		if id <= prev {
			t.Fatalf("ID %d after %d: IDs from one generator must increase", id, prev)
		}
		prev = id
	}
}

// countingClock counts Sleep calls, to tell one wait from many small ones. The first Sleep after a
// test sets stepsBackTo ends with the clock stepping back to that time, as NTP can do during a wait.
type countingClock struct {
	*FakeClock
	sleeps      int
	stepsBackTo time.Time
}

func (c *countingClock) Sleep(d time.Duration) {
	c.sleeps++
	c.FakeClock.Sleep(d)
	if !c.stepsBackTo.IsZero() {
		c.Set(c.stepsBackTo)
		c.stepsBackTo = time.Time{}
	}
}

// tickingClock moves on 1 ms each time it's read, as if the process paused after every reading.
type tickingClock struct{ *FakeClock }

func (c tickingClock) Now() time.Time {
	defer c.Advance(time.Millisecond)
	return c.FakeClock.Now()
}

func TestFullSequenceWaitsForTheNextMillisecond(t *testing.T) {
	clock := &countingClock{FakeClock: NewFakeClock(at(5_000).Add(300 * time.Microsecond))} // 0.3 ms into a millisecond
	g, _ := NewGenerator(3, WithClock(clock))
	for i := 0; i <= MaxSequence; i++ {
		if p := Decode(mustNext(t, g)); p.Sequence != int64(i) || !p.Time.Equal(at(5_000)) {
			t.Fatalf("ID %d of the millisecond = %+v", i, p)
		}
	}
	p := Decode(mustNext(t, g))
	if !p.Time.Equal(at(5_001)) || p.Sequence != 0 {
		t.Fatalf("the 4,097th ID = %+v, want the next millisecond with sequence 0", p)
	}
	if clock.Slept() != 700*time.Microsecond {
		t.Fatalf("slept %v, want 700µs: until the next millisecond starts, no longer", clock.Slept())
	}
	if clock.sleeps != 1 {
		t.Fatalf("slept in %d waits, want one: sleep until the next millisecond starts, not in small steps", clock.sleeps)
	}

	// The clock steps back 2 ms while Next waits for a full millisecond to end.
	clock = &countingClock{FakeClock: NewFakeClock(at(5_000))}
	g, _ = NewGenerator(3, WithClock(clock))
	var last ID
	for range MaxSequence + 1 {
		last = mustNext(t, g)
	}
	clock.stepsBackTo = at(4_999)
	for range 3 {
		id := mustNext(t, g)
		if id <= last {
			t.Fatalf("the clock stepped back during the wait for a full millisecond: got %+v after %+v. Read the clock again after every wait, and start the sequence again only in a new millisecond", Decode(id), Decode(last))
		}
		last = id
	}
}

func TestSmallStepBackIsWaitedOut(t *testing.T) {
	clock := &countingClock{FakeClock: NewFakeClock(at(9_000))}
	g, _ := NewGenerator(3, WithClock(clock))
	first := mustNext(t, g)
	clock.Set(at(8_995)) // NTP steps a fast clock back 5 ms
	second := mustNext(t, g)
	if second <= first {
		t.Fatalf("after a 5 ms step back, got %d, not above %d", second, first)
	}
	if clock.Slept() != 5*time.Millisecond {
		t.Fatalf("slept %v, want 5ms: wait until the clock is back where it was", clock.Slept())
	}
	clock.Set(at(8_990)) // a step back of exactly the 10 ms limit is still waited out
	if third, err := g.Next(); err != nil || third <= second {
		t.Fatalf("after a step back of exactly the 10 ms limit: %d, %v; want a wait, then an ID above %d", third, err, second)
	}
	clock.Set(at(8_995)) // 5 ms back, and during that wait the clock steps back a whole second
	clock.stepsBackTo = at(8_000)
	if id, err := g.Next(); !errors.Is(err, ErrClockMovedBackwards) {
		t.Fatalf("the clock stepped back 1 s during a 5 ms wait: ID %d, err = %v, want ErrClockMovedBackwards: go round the loop again after a wait, and read the clock again", id, err)
	}
}

func TestLargeStepBackIsRefused(t *testing.T) {
	clock := NewFakeClock(at(9_000))
	g, _ := NewGenerator(3, WithClock(clock))
	first := mustNext(t, g)
	clock.Set(at(8_000)) // a 1-second step back
	if _, err := g.Next(); !errors.Is(err, ErrClockMovedBackwards) {
		t.Fatalf("Next after a 1 s step back: err = %v, want ErrClockMovedBackwards", err)
	}
	if _, err := g.Next(); !errors.Is(err, ErrClockMovedBackwards) {
		t.Fatalf("a second Next at the same time: err = %v, want ErrClockMovedBackwards: a refusal must not forget the last ID's time", err)
	}
	if clock.Slept() != 0 {
		t.Fatalf("slept %v: a big step back is refused at once, not waited out", clock.Slept())
	}
	clock.Set(at(9_001))
	if id := mustNext(t, g); id <= first {
		t.Fatalf("once the clock passes the last ID's time, IDs work again and increase: %d after %d", id, first)
	}

	// The limit is an option: with one of 2 seconds, the same step back is waited out.
	clock.Set(at(9_000))
	g, _ = NewGenerator(3, WithClock(clock), WithMaxBackward(2*time.Second))
	first = mustNext(t, g)
	clock.Set(at(8_000))
	if id, err := g.Next(); err != nil || id <= first {
		t.Fatalf("a 1 s step back with WithMaxBackward(2*time.Second): %d, %v; want a wait, then an ID above %d: compare with g.maxBackward", id, err, first)
	}
}

func TestConcurrentCallersGetUniqueIDs(t *testing.T) {
	g, _ := NewGenerator(9)
	const goroutines, each = 8, 20_000
	results := make([][]ID, goroutines)
	var wg sync.WaitGroup
	for i := range goroutines {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range each {
				id, err := g.Next()
				if err != nil {
					t.Error(err)
					return
				}
				results[i] = append(results[i], id)
			}
		}()
	}
	wg.Wait()
	seen := make(map[ID]bool, goroutines*each)
	for _, ids := range results {
		for _, id := range ids {
			if seen[id] {
				t.Fatalf("ID %d was returned twice", id)
			}
			seen[id] = true
		}
	}
	if len(seen) != goroutines*each {
		t.Fatalf("%d IDs, want %d", len(seen), goroutines*each)
	}
}

func TestTwoWorkersNeverCollide(t *testing.T) {
	clock := NewFakeClock(at(7_000))
	a, _ := NewGenerator(1, WithClock(clock))
	b, _ := NewGenerator(2, WithClock(clock))
	madeBy := map[ID]int64{}
	for i := 0; i < 2*(MaxSequence+1); i++ {
		for _, g := range []*Generator{a, b} {
			id := mustNext(t, g)
			if first, ok := madeBy[id]; ok {
				t.Fatalf("ID %d was made twice: first by worker %d, then by worker %d", id, first, g.worker)
			}
			madeBy[id] = g.worker
		}
	}
}

func TestTimeOutsideTheEpochIsRefused(t *testing.T) {
	g, _ := NewGenerator(1, WithClock(NewFakeClock(Epoch.Add(-time.Second))))
	if _, err := g.Next(); !errors.Is(err, ErrTimeOutOfRange) {
		t.Errorf("before the epoch: err = %v, want ErrTimeOutOfRange", err)
	}
	g, _ = NewGenerator(1, WithClock(NewFakeClock(Epoch)))
	if id, err := g.Next(); err != nil || id != 1<<12 {
		t.Errorf("at the epoch itself: %d, %v; want ID %d: millisecond 0 is the first one the layout holds", id, err, 1<<12)
	}
	g, _ = NewGenerator(1, WithClock(NewFakeClock(at(1<<41))))
	if _, err := g.Next(); !errors.Is(err, ErrTimeOutOfRange) {
		t.Errorf("past 41 bits of milliseconds: err = %v, want ErrTimeOutOfRange", err)
	}
	g, _ = NewGenerator(1, WithClock(NewFakeClock(at(1<<41-1))))
	if _, err := g.Next(); err != nil {
		t.Errorf("in the last millisecond 41 bits can hold: err = %v, want an ID", err)
	}
}

func TestIDsTravelAsJSONStrings(t *testing.T) {
	clock := NewFakeClock(Epoch.Add(30 * 24 * time.Hour)) // 30 days after the epoch
	g, _ := NewGenerator(1, WithClock(clock))
	mustNext(t, g)
	id := mustNext(t, g) // sequence 1: an odd number, which a float64 can't hold this high
	if int64(float64(id)) == int64(id) {
		t.Fatalf("ID %d survives as a float64; this test expects one that JavaScript would round", id)
	}
	b, err := json.Marshal(map[string]ID{"id": id})
	if err != nil {
		t.Fatal(err)
	}
	if want := `{"id":"` + id.String() + `"}`; string(b) != want {
		t.Fatalf("JSON = %s, want %s: as a string, so a browser can't round it", b, want)
	}
	var back map[string]ID
	if err := json.Unmarshal(b, &back); err != nil || back["id"] != id {
		t.Fatalf("round trip: %v, %v", back, err)
	}
}

// Redis tests: each run uses a key prefix of its own, so runs can't see each other's leases.
var rdb *redis.Client

func TestMain(m *testing.M) {
	url := os.Getenv("TEST_REDIS_URL")
	if url == "" {
		url = "redis://localhost:6379"
	}
	opts, err := redis.ParseURL(url)
	if err != nil {
		panic(err)
	}
	rdb = redis.NewClient(opts)
	code := m.Run()
	rdb.Close()
	os.Exit(code)
}

func prefix(t *testing.T) string {
	t.Helper()
	b := make([]byte, 6)
	rand.Read(b)
	p := "test:ids:" + hex.EncodeToString(b) + ":"
	t.Cleanup(func() {
		ctx := context.Background()
		keys, _ := rdb.Keys(ctx, p+"*").Result()
		if len(keys) > 0 {
			rdb.Del(ctx, keys...)
		}
	})
	return p
}

// around runs the test's functions around each Redis command: before it's sent, and once its answer
// is in. Either may be nil.
type around struct{ before, after func() }

func (h around) DialHook(next redis.DialHook) redis.DialHook { return next }
func (h around) ProcessHook(next redis.ProcessHook) redis.ProcessHook {
	return func(ctx context.Context, cmd redis.Cmder) error {
		if h.before != nil {
			h.before()
		}
		err := next(ctx, cmd)
		if h.after != nil {
			h.after()
		}
		return err
	}
}
func (h around) ProcessPipelineHook(next redis.ProcessPipelineHook) redis.ProcessPipelineHook {
	return next
}

// clientWith is a Redis client that runs before and after around each command.
func clientWith(t *testing.T, before, after func()) *redis.Client {
	t.Helper()
	c := redis.NewClient(rdb.Options())
	t.Cleanup(func() { c.Close() })
	c.Ping(context.Background()) // connect first, so the hooks see only the test's commands
	c.AddHook(around{before, after})
	return c
}

func TestAcquireGivesEachProcessItsOwnWorkerID(t *testing.T) {
	ctx, p := context.Background(), prefix(t)
	const n = 20
	got := make(chan int64, n)
	var wg sync.WaitGroup
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			l, err := Acquire(ctx, rdb, p, time.Minute)
			if err != nil {
				t.Error(err)
				return
			}
			got <- l.ID
		}()
	}
	wg.Wait()
	close(got)
	seen := map[int64]bool{}
	for id := range got {
		if seen[id] || id < 0 || id > MaxWorker {
			t.Fatalf("worker ID %d leased twice, or out of range", id)
		}
		seen[id] = true
	}
	if len(seen) != n {
		t.Fatalf("%d distinct worker IDs, want %d", len(seen), n)
	}
	low := 0
	for id := range seen {
		if id < n {
			low++
		}
	}
	if low == n {
		t.Fatalf("the worker IDs are 0 to %d: start each search at a random worker ID, so processes that start together don't all race for the same ones", n-1)
	}

	// Another process claims the only worker ID right after Acquire's first command, whatever it was.
	p = prefix(t)
	key, commands, claimed := workerKey(p, 0), 0, false
	c := clientWith(t, nil, func() {
		if commands++; commands == 1 {
			claimed = rdb.SetNX(ctx, key, "someone-else", time.Minute).Val()
		}
		if rdb.PTTL(ctx, key).Val() == -1 { // Redis's answer for a key that never expires
			t.Errorf("after command %d, the key has no TTL: a crash now would hold the worker ID for ever. Claim it and set its TTL in one command", commands)
		}
	})
	if _, err := Acquire(ctx, c, p, time.Minute, LeaseWorkers(1)); claimed && err == nil {
		t.Fatal("Acquire looked first and claimed later, and another process claimed the worker ID in between: now both hold it. Look and claim in one command: SET with NX")
	}
}

func TestAcquireRunsOutOfWorkerIDs(t *testing.T) {
	ctx := context.Background()
	// Of ten worker IDs, only 0 is free: wherever a search starts, it must go on, and wrap around, to
	// find it. Ten tries, so the searches start in different places. Redis takes 3 s to answer, on the
	// lease's fake clock, so a search that tries three worker IDs outlasts the lease's 8 good seconds.
	for range 10 {
		p := prefix(t)
		for id := int64(1); id < 10; id++ {
			rdb.Set(ctx, workerKey(p, id), "someone-else", time.Minute)
		}
		clock := NewFakeClock(at(60_000))
		slow := clientWith(t, nil, func() { clock.Advance(3 * time.Second) })
		l, err := Acquire(ctx, slow, p, 10*time.Second, LeaseWorkers(10), LeaseClock(clock))
		if err != nil {
			t.Fatalf("with worker ID 0 free: %v", err)
		}
		if l.ID != 0 {
			t.Fatalf("leased worker ID %d, which another process holds; only 0 was free", l.ID)
		}
		if !l.ValidAt(clock.Now()) {
			t.Fatal("the lease had run out before Acquire returned it: note began just before each SET NX, not once before the search, because the key's TTL only starts with the SET NX that claims it")
		}
		if _, err := Acquire(ctx, rdb, p, time.Minute, LeaseWorkers(10)); !errors.Is(err, ErrNoWorkerID) {
			t.Fatalf("an eleventh lease of ten worker IDs: err = %v, want ErrNoWorkerID", err)
		}
	}
}

func TestRenewKeepsTheLeaseAndExpiryFreesIt(t *testing.T) {
	ctx, p := context.Background(), prefix(t)
	const ttl = 400 * time.Millisecond
	a, err := Acquire(ctx, rdb, p, ttl, LeaseWorkers(1))
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(250 * time.Millisecond)
	if err := a.Renew(ctx); err != nil {
		t.Fatalf("Renew within the TTL: %v", err)
	}
	time.Sleep(250 * time.Millisecond) // 500 ms after Acquire: alive only because of the renewal
	if _, err := Acquire(ctx, rdb, p, ttl, LeaseWorkers(1)); !errors.Is(err, ErrNoWorkerID) {
		t.Fatalf("while A's lease is renewed, B must not get the worker ID: err = %v", err)
	}
	time.Sleep(ttl + 100*time.Millisecond) // no more renewals: the key expires
	if left := rdb.PTTL(ctx, workerKey(p, a.ID)).Val(); left > 0 {
		t.Fatalf("A's key still has %v to live, 750 ms after a renewal with a TTL of %v: renew with the TTL in milliseconds", left, ttl)
	}
	if err := a.Renew(ctx); !errors.Is(err, ErrLeaseLost) {
		t.Fatalf("A renewing after its key expired: err = %v, want ErrLeaseLost: the key is gone, so the lease is too", err)
	}
	if rdb.Exists(ctx, workerKey(p, a.ID)).Val() != 0 {
		t.Fatal("A's Renew after its key expired made the key again: a renewal only extends a key that still holds its token")
	}
	b, err := Acquire(ctx, rdb, p, ttl, LeaseWorkers(1))
	if err != nil {
		t.Fatalf("after A's lease expired, B should get the worker ID: %v", err)
	}
	if err := a.Renew(ctx); !errors.Is(err, ErrLeaseLost) {
		t.Fatalf("A renewing after B took the worker ID: err = %v, want ErrLeaseLost", err)
	}
	if a.ValidAt(time.Now()) {
		t.Fatal("A's lease must not be valid once it's lost")
	}
	if ttlLeft := rdb.PTTL(ctx, workerKey(p, b.ID)).Val(); ttlLeft <= 0 || ttlLeft > ttl {
		t.Fatalf("B's key has %v left: A's failed renewal must not touch it", ttlLeft)
	}
}

func TestReleaseOnlyGivesBackYourOwnLease(t *testing.T) {
	ctx, p := context.Background(), prefix(t)
	const ttl = 200 * time.Millisecond
	a, err := Acquire(ctx, rdb, p, ttl, LeaseWorkers(1))
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(ttl + 100*time.Millisecond)
	b, err := Acquire(ctx, rdb, p, time.Minute, LeaseWorkers(1))
	if err != nil {
		t.Fatal(err)
	}
	if err := a.Release(ctx); err != nil {
		t.Fatal(err)
	}
	if err := b.Renew(ctx); err != nil {
		t.Fatalf("A's late Release gave B's worker ID away: %v", err)
	}

	// B gives its worker ID back. The lease ends first, then the key keeps the ID for a margin.
	validWhenSent := false
	b.rdb = clientWith(t, func() { validWhenSent = validWhenSent || b.ValidAt(time.Now()) }, nil)
	if err := b.Release(ctx); err != nil {
		t.Fatal(err)
	}
	if validWhenSent || b.ValidAt(time.Now()) {
		t.Fatal("B could still make IDs after it asked Redis to give the worker ID away: end the lease before the script runs")
	}
	if _, err := Acquire(ctx, rdb, p, time.Minute, LeaseWorkers(1)); !errors.Is(err, ErrNoWorkerID) {
		t.Fatalf("C took B's worker ID the moment B released it (err = %v): in that millisecond, or with a slower clock, C would repeat B's IDs. Release must leave the key for the margin, not delete it", err)
	}
	if left := rdb.PTTL(ctx, workerKey(p, b.ID)).Val(); left <= 0 || left > time.Minute/5 {
		t.Fatalf("after B's Release, its key has %v left, want at most the margin, 12s: SET it with PX and ARGV[2]", left)
	}
	if err := b.Renew(ctx); !errors.Is(err, ErrLeaseLost) || b.ValidAt(time.Now()) {
		t.Fatalf("B renewed a lease it had released: err = %v, want ErrLeaseLost: Release must replace the token with 'released'", err)
	}

	// After the margin, 40 ms here, the worker ID is free again.
	p = prefix(t)
	c, err := Acquire(ctx, rdb, p, ttl, LeaseWorkers(1))
	if err != nil {
		t.Fatal(err)
	}
	c.Release(ctx)
	time.Sleep(ttl/5 + 20*time.Millisecond)
	d, err := Acquire(ctx, rdb, p, time.Minute, LeaseWorkers(1))
	if err != nil {
		t.Fatalf("60 ms after a Release with a margin of 40 ms: %v, want the worker ID", err)
	}

	// Redis renews D's lease, then D is released, and only then does the renewal's answer arrive.
	released := false
	d.rdb = clientWith(t, nil, func() {
		if !released {
			released, d.rdb = true, rdb
			d.Release(ctx)
		}
	})
	d.Renew(ctx)
	if d.ValidAt(time.Now()) {
		t.Fatal("a renewal's late answer made a released lease valid again: once a lease has ended, it must stay ended")
	}
}

func TestGeneratorRefusesOnceTheLeaseExpires(t *testing.T) {
	ctx, p := context.Background(), prefix(t)
	clock := NewFakeClock(at(60_000))
	lease, err := Acquire(ctx, rdb, p, 10*time.Second, LeaseClock(clock))
	if err != nil {
		t.Fatal(err)
	}
	g, _ := NewGenerator(lease.ID, WithClock(clock), WithLease(lease))
	mustNext(t, g)
	clock.Advance(7 * time.Second)
	mustNext(t, g)
	// Fill the lease's last millisecond, 7.999 s in, with 4,096 IDs: the next ID waits into 8 s,
	// where the lease has run out, so Next must check the lease again after it waits.
	clock.Set(at(67_999).Add(500 * time.Microsecond))
	for range MaxSequence + 1 {
		mustNext(t, g)
	}
	if _, err := g.Next(); err == nil && !lease.ValidAt(clock.Now()) {
		t.Fatalf("made an ID at %v, after waiting past the lease's end: check the lease after every wait", clock.Now().Sub(at(60_000)))
	}
	clock.Set(at(68_000)) // 8 s: the TTL, less its fifth of margin
	if _, err := g.Next(); !errors.Is(err, ErrLeaseExpired) {
		t.Fatalf("8 s into a 10 s lease that was never renewed: err = %v, want ErrLeaseExpired", err)
	}

	// On a clock that moves 1 ms each time it's read, an ID must carry the time its lease was checked
	// at: a second reading, after a pause, could be past the lease's end.
	lease, err = Acquire(ctx, rdb, prefix(t), 10*time.Second, LeaseClock(clock))
	if err != nil {
		t.Fatal(err)
	}
	g, _ = NewGenerator(lease.ID, WithClock(tickingClock{clock}), WithLease(lease))
	clock.Advance(7_989 * time.Millisecond)
	for id, err := g.Next(); err == nil; id, err = g.Next() {
		if made := Decode(id).Time; !lease.ValidAt(made) {
			t.Fatal("made an ID dated 8 s into the lease, where it has run out: read the clock once, check the lease at that time, and put the same time in the ID")
		}
	}

	// Redis answers 3 s after each command: the lease counts from when the command was sent, because
	// Redis may have started the key's TTL at any moment before its answer arrived.
	var sent time.Time
	slow := clientWith(t, func() { sent = clock.Now() }, func() { clock.Advance(3 * time.Second) })
	lease, err = Acquire(ctx, slow, prefix(t), 10*time.Second, LeaseWorkers(1), LeaseClock(clock))
	if err != nil {
		t.Fatal(err)
	}
	if lease.ValidAt(sent.Add(8 * time.Second)) {
		t.Fatal("Acquire counted the lease from the answer, not from when it sent SET NX")
	}
	if err := lease.Renew(ctx); err != nil {
		t.Fatal(err)
	}
	if lease.ValidAt(sent.Add(8 * time.Second)) {
		t.Fatal("Renew counted the lease from the answer, not from when it sent the script")
	}
}

func TestKeepAliveRenewsUntilStopped(t *testing.T) {
	p := prefix(t)
	const ttl = 300 * time.Millisecond
	lease, err := Acquire(context.Background(), rdb, p, ttl)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- lease.KeepAlive(ctx, ttl/3) }()
	time.Sleep(1 * time.Second) // more than three TTLs
	if !lease.ValidAt(time.Now()) || rdb.Exists(context.Background(), workerKey(p, lease.ID)).Val() != 1 {
		t.Fatal("KeepAlive should keep the lease valid and its key alive")
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("KeepAlive returned %v after its context ended, want nil", err)
		}
	case <-time.After(time.Second):
		t.Fatal("KeepAlive didn't stop when its context ended")
	}

	// It stops by itself only when the worker ID is gone, and says why.
	keepAlive := func(l *Lease) error {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		return l.KeepAlive(ctx, 20*time.Millisecond) // nil if it was still running after 3 s
	}
	rdb.Del(context.Background(), workerKey(p, lease.ID))
	if err := keepAlive(lease); !errors.Is(err, ErrLeaseLost) {
		t.Fatalf("KeepAlive with its key gone: %v, want ErrLeaseLost at the next renewal, so the process can stop", err)
	}
	clock := NewFakeClock(at(60_000))
	lease, err = Acquire(context.Background(), rdb, p, 10*time.Second, LeaseClock(clock))
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	down := unreachable(t)
	down.AddHook(around{after: func() {
		if calls++; calls == 3 {
			clock.Advance(8 * time.Second)
		}
	}})
	lease.rdb = down
	if err := keepAlive(lease); !errors.Is(err, ErrLeaseExpired) || calls != 3 {
		t.Fatalf("KeepAlive with Redis unreachable returned %v after %d calls, want ErrLeaseExpired after 3: it tries again at each tick, and gives up once the lease has run out", err, calls)
	}
}

// unreachable is a client for a Redis that isn't there: every command fails at once.
func unreachable(t *testing.T) *redis.Client {
	t.Helper()
	c := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1", MaxRetries: -1, DialTimeout: 100 * time.Millisecond, DialerRetries: 1})
	t.Cleanup(func() { c.Close() })
	return c
}

func TestLosingTheKeyEndsTheLeaseAtOnce(t *testing.T) {
	ctx, p := context.Background(), prefix(t)
	lease, err := Acquire(ctx, rdb, p, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	g, _ := NewGenerator(lease.ID, WithLease(lease))
	mustNext(t, g)
	// Another process now holds the key: say Redis failed over and lost the write, and a newcomer
	// leased the same worker ID. The lease still has most of a minute to run.
	rdb.Set(ctx, workerKey(p, lease.ID), "someone-else", time.Minute)
	if err := lease.Renew(ctx); !errors.Is(err, ErrLeaseLost) {
		t.Fatalf("Renew with the key taken: err = %v, want ErrLeaseLost", err)
	}
	if _, err := g.Next(); !errors.Is(err, ErrLeaseExpired) {
		t.Fatalf("Next after the lease was lost: err = %v, want ErrLeaseExpired at once, not after the minute", err)
	}
	if got := rdb.Get(ctx, workerKey(p, lease.ID)).Val(); got != "someone-else" {
		t.Fatalf("the lost lease's Renew changed the newcomer's key to %q", got)
	}

	// The same, but the key changes hands during a Renew, right after its first command.
	lease, err = Acquire(ctx, rdb, p, 10*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	taken := false
	lease.rdb = clientWith(t, nil, func() {
		if !taken {
			taken = true
			rdb.Set(ctx, workerKey(p, lease.ID), "someone-else", time.Minute)
		}
	})
	lease.Renew(ctx)
	if left := rdb.PTTL(ctx, workerKey(p, lease.ID)).Val(); left < 50*time.Second {
		t.Fatalf("a newcomer took the key after Renew's first command, and Renew cut its minute to %v: check the token and set the TTL in one script, so nothing comes between them", left)
	}

	// A Renew that can't reach Redis returns the error, extends nothing, and ends nothing: the lease
	// keeps its deadline, so KeepAlive can try again at its next tick.
	clock := NewFakeClock(at(60_000))
	other, err := Acquire(ctx, rdb, p, 10*time.Second, LeaseClock(clock))
	if err != nil {
		t.Fatal(err)
	}
	down := unreachable(t)
	other.rdb = down
	if _, err := Acquire(ctx, down, p, 10*time.Second, LeaseWorkers(2)); err == nil || errors.Is(err, ErrNoWorkerID) {
		t.Fatalf("Acquire with Redis unreachable: err = %v, want the connection error, not ErrNoWorkerID", err)
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := Acquire(canceled, rdb, p, 10*time.Second); err == nil {
		t.Fatal("Acquire leased a worker ID after its context was canceled, as a service that is told to stop while it starts does: pass ctx to Redis")
	}
	clock.Advance(5 * time.Second)
	if err := other.Renew(ctx); err == nil || errors.Is(err, ErrLeaseLost) {
		t.Fatalf("Renew with Redis unreachable: err = %v, want the connection error, not ErrLeaseLost: nobody else has the key", err)
	}
	if !other.ValidAt(clock.Now()) {
		t.Fatal("a Renew that couldn't reach Redis ended the lease: it should keep its deadline, 8 s after Acquire, so KeepAlive can try again")
	}
	if other.ValidAt(at(68_000)) {
		t.Fatal("a Renew that failed extended the lease")
	}

	// Redis is back 9 s after Acquire: the lease ran out at 8 s, but its key has a second left.
	clock.Set(at(69_000))
	other.rdb = rdb
	if err := other.Renew(ctx); err != nil || !other.ValidAt(clock.Now()) {
		t.Fatalf("a late Renew, with the key still there: err = %v, want a valid lease again: ask Redis, which knows who holds the worker ID", err)
	}
}
