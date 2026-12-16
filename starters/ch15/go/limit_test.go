package main

import (
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// gate is a handler that holds every request until open() is called, and counts what it sees.
type gate struct {
	release  chan struct{}
	once     sync.Once
	calls    atomic.Int32 // requests the handler ran
	inFlight atomic.Int32
	most     atomic.Int32 // the most requests the handler ran at once
}

func newGate() *gate { return &gate{release: make(chan struct{})} }

func (g *gate) open() { g.once.Do(func() { close(g.release) }) }

func (g *gate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g.calls.Add(1)
	now := g.inFlight.Add(1)
	for {
		most := g.most.Load()
		if now <= most || g.most.CompareAndSwap(most, now) {
			break
		}
	}
	defer g.inFlight.Add(-1)
	if r.URL.Path == "/panic" {
		panic("the handler crashed")
	}
	<-g.release
	w.WriteHeader(http.StatusOK)
}

// limited starts a test server whose only handler is h behind limitInFlight(max, wait).
func limited(t *testing.T, max int, wait time.Duration, h http.Handler) string {
	t.Helper()
	srv := httptest.NewUnstartedServer(limitInFlight(max, wait)(h))
	srv.Config.ErrorLog = log.New(io.Discard, "", 0) // the panic test's stack trace isn't news
	srv.Start()
	t.Cleanup(func() {
		closed := make(chan struct{})
		go func() { srv.Close(); close(closed) }() // Close waits for every request to finish
		select {
		case <-closed:
		case <-time.After(10 * time.Second):
			t.Errorf("10 s after the test ended, a request was still in the limiter or the handler: is a slot given back before it was taken?")
		}
	})
	return srv.URL
}

// async sends GET base+path in a goroutine, and returns a channel with the result.
func async(base, path string) chan reply {
	ch := make(chan reply, 1)
	go func() {
		r, err := fetch(base, path, "")
		if err != nil {
			r = reply{status: -1, body: err.Error()}
		}
		ch <- r
	}()
	return ch
}

// waitFor polls cond for up to 2 seconds.
func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	for deadline := time.Now().Add(2 * time.Second); time.Now().Before(deadline); time.Sleep(time.Millisecond) {
		if cond() {
			return
		}
	}
	t.Fatalf("timed out waiting for %s", what)
}

func TestLimitTurnsAwayARequestThatFindsNoSlot(t *testing.T) {
	g := newGate()
	defer g.open()
	base := limited(t, 2, 30*time.Millisecond, g)
	first, second := async(base, "/"), async(base, "/")
	waitFor(t, "two requests in the handler", func() bool { return g.inFlight.Load() == 2 })
	start := time.Now()
	r := get(t, base, "/", "")
	waited := time.Since(start)
	if r.status != http.StatusServiceUnavailable {
		t.Fatalf("a third request with 2 slots taken: got %d, want 503", r.status)
	}
	if waited < 25*time.Millisecond {
		t.Fatalf("the 503 came after %v: a request should wait up to maxWait (30ms) for a slot first", waited)
	}
	if waited > 90*time.Millisecond {
		t.Fatalf("the 503 came after %v: a request should wait only maxWait (30ms) for a slot", waited)
	}
	if r.header.Get("Retry-After") != "1" {
		t.Fatalf("Retry-After: got %q, want \"1\"", r.header.Get("Retry-After"))
	}
	assertJSON(t, "the 503", r.body, `{"error":{"code":"overloaded","message":"Too many requests in flight. Try again shortly."}}`)
	g.open()
	if a, b := <-first, <-second; a.status != 200 || b.status != 200 {
		t.Fatalf("the two requests that had slots: got %d and %d, want 200", a.status, b.status)
	}
}

func TestLimitLetsAWaitingRequestInWhenASlotFrees(t *testing.T) {
	g := newGate()
	defer g.open()
	base := limited(t, 1, 2*time.Second, g)
	first := async(base, "/")
	waitFor(t, "the first request in the handler", func() bool { return g.inFlight.Load() == 1 })
	second := async(base, "/")
	time.Sleep(50 * time.Millisecond)
	if g.calls.Load() != 1 {
		t.Fatalf("the second request ran while the only slot was taken")
	}
	g.open()
	if a, b := <-first, <-second; a.status != 200 || b.status != 200 {
		t.Fatalf("got %d and %d: a request waiting for a slot should get one as soon as it frees, well within maxWait", a.status, b.status)
	}
}

func TestLimitGivesTheSlotBackWhenTheHandlerPanics(t *testing.T) {
	g := newGate()
	g.open()
	base := limited(t, 1, 50*time.Millisecond, g)
	if r, err := fetch(base, "/panic", ""); err == nil && r.status == http.StatusOK {
		t.Fatalf("the panicking handler answered 200")
	}
	if r := get(t, base, "/", ""); r.status != http.StatusOK {
		t.Fatalf("after a handler panicked, the next request got %d: the panic skipped the code that gives the slot back. Use defer", r.status)
	}
}

func TestLimitDoesNotRunARequestWhoseClientGaveUp(t *testing.T) {
	g := newGate()
	defer g.open()
	base := limited(t, 1, 2*time.Second, g)
	first := async(base, "/")
	waitFor(t, "the first request in the handler", func() bool { return g.inFlight.Load() == 1 })
	impatient := &http.Client{Timeout: 50 * time.Millisecond}
	if _, err := impatient.Get(base + "/"); err == nil {
		t.Fatalf("the impatient client got an answer while the only slot was taken")
	}
	// The server learns that a client hung up only when its read of the connection sees it close.
	// Give it a moment, then free the slot.
	time.Sleep(100 * time.Millisecond)
	g.open()
	<-first
	time.Sleep(100 * time.Millisecond) // time for a stray waiter to take the slot, if it's going to
	if r := get(t, base, "/", ""); r.status != http.StatusOK {
		t.Fatalf("got %d after the slot freed", r.status)
	}
	if calls := g.calls.Load(); calls != 2 {
		t.Fatalf("the handler ran %d times, want 2: a request whose client gave up while waiting still took a slot and ran. Wait on r.Context().Done() too", calls)
	}
}

func TestLimitTakesAFreeSlotWithoutWaiting(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })
	base := limited(t, 4, 0, ok) // maxWait 0: a request that finds no free slot is refused at once
	for i := range 200 {         // one at a time, so a slot is always free
		if r := get(t, base, "/", ""); r.status != http.StatusOK {
			t.Fatalf("request %d of 200, sent one at a time, got %d: with a free slot, take it before you start the timer, because select picks at random among ready cases", i+1, r.status)
		}
	}
}

func TestLimitNeverLetsMoreThanMaxIn(t *testing.T) {
	g := newGate()
	defer g.open()
	base := limited(t, 4, 5*time.Second, g)
	results := make([]chan reply, 40)
	for i := range results {
		results[i] = async(base, "/")
	}
	waitFor(t, "four requests in the handler", func() bool { return g.inFlight.Load() >= 4 })
	time.Sleep(20 * time.Millisecond)
	g.open()
	for i, ch := range results {
		if r := <-ch; r.status != http.StatusOK {
			t.Fatalf("request %d: got %d %s, want 200", i, r.status, r.body)
		}
	}
	if most := g.most.Load(); most != 4 {
		t.Fatalf("%d requests ran at once with a limit of 4", most)
	}
}
