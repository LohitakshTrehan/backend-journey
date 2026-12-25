package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// These tests run on a fake clock. Inside synctest.Test, time stands still while any goroutine can
// run, and jumps to the next timer once they are all waiting. So a wait of 2 seconds takes no time,
// and a test can check when a request gets in to the millisecond. They call the limiter directly,
// with no network in between.

// grace is how late a request may get its slot or its 503.
const grace = 5 * time.Millisecond

// gate is a handler that holds every request until the test lets it go, and records what it sees.
type gate struct {
	release chan struct{} // a value lets one request go, and closing it lets them all go
	once    sync.Once

	mu       sync.Mutex
	ran      []string // the paths of the requests that got in, in order
	inFlight int
	most     int // the most requests the handler ran at once
}

func newGate() *gate { return &gate{release: make(chan struct{})} }

// open lets every request go, now and from now on.
func (g *gate) open() { g.once.Do(func() { close(g.release) }) }

// finish ends a test: it lets every request go, and gives the ones still in line time to give up.
func (g *gate) finish() {
	g.open()
	time.Sleep(2 * time.Hour)
}

// letGo lets n of the requests in the handler finish.
func (g *gate) letGo(n int) {
	for range n {
		select {
		case g.release <- struct{}{}:
		default: // nobody is in the handler
		}
		synctest.Wait()
	}
}

func (g *gate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g.mu.Lock()
	g.ran = append(g.ran, r.URL.Path)
	g.inFlight++
	g.most = max(g.most, g.inFlight)
	g.mu.Unlock()
	defer func() {
		g.mu.Lock()
		g.inFlight--
		g.mu.Unlock()
	}()
	if r.URL.Path == "/panic" {
		panic("the handler crashed")
	}
	<-g.release
	w.WriteHeader(http.StatusOK)
}

// seen returns the paths of the requests that got in so far, in order.
func (g *gate) seen() []string {
	g.mu.Lock()
	defer g.mu.Unlock()
	return slices.Clone(g.ran)
}

// call is one request to the limiter.
type call struct {
	hangUp context.CancelFunc // what net/http does to the request's context when its client goes away
	rec    *httptest.ResponseRecorder

	mu       sync.Mutex
	done     bool // the limiter returned
	took     time.Duration
	panicked any
}

// send starts a request, in a goroutine of its own as net/http does, and returns once it has got as
// far as it can without time passing.
func send(h http.Handler, path string) *call {
	ctx, cancel := context.WithCancel(context.Background())
	c := &call{hangUp: cancel, rec: httptest.NewRecorder()}
	r := httptest.NewRequest(http.MethodGet, path, nil).WithContext(ctx)
	r.RemoteAddr = fmt.Sprintf("192.0.2.%d:1234", len(path)) // each path here has its own length, so its own client
	go func() {
		start := time.Now()
		defer func() {
			c.mu.Lock()
			defer c.mu.Unlock()
			c.done, c.took, c.panicked = true, time.Since(start), recover()
		}()
		h.ServeHTTP(c.rec, r)
	}()
	synctest.Wait()
	return c
}

// answer says what a request got: its status and body, or that it's still waiting.
func (c *call) answer() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.done {
		return "no answer yet"
	}
	if c.panicked != nil {
		return fmt.Sprintf("a panic: %v", c.panicked)
	}
	return fmt.Sprintf("%d %s", c.rec.Code, strings.TrimSpace(c.rec.Body.String()))
}

func (c *call) status() int { // 0 while it has no answer
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.done || c.panicked != nil {
		return 0
	}
	return c.rec.Code
}

func TestLimitTurnsAwayARequestThatFindsNoSlot(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := newGate()
		defer g.finish()
		h := limitInFlight(2, 30*time.Millisecond)(g)
		first, second := send(h, "/1"), send(h, "/22")
		if got := g.seen(); len(got) != 2 {
			t.Fatalf("with a limit of 2, only %d of the first 2 requests reached the handler: the first got %s", len(got), first.answer())
		}
		third := send(h, "/333") // another path and another client: the limit is for the whole service
		time.Sleep(time.Second)
		if third.status() != http.StatusServiceUnavailable {
			t.Fatalf("a third request with 2 slots taken: got %s, want 503", third.answer())
		}
		if third.took < 30*time.Millisecond {
			t.Fatalf("the 503 came after %v: a request should wait maxWait (30ms) for a slot first", third.took)
		}
		if third.took > 30*time.Millisecond+grace {
			t.Fatalf("the 503 came after %v: a request should wait only maxWait (30ms) for a slot", third.took)
		}
		sent := third.rec.Result().Header // the headers as they were when the status went out
		if sent.Get("Retry-After") != "1" {
			t.Fatalf("Retry-After: got %q, want \"1\", set before the status is written", sent.Get("Retry-After"))
		}
		assertJSON(t, "the 503", third.rec.Body.String(), `{"error":{"code":"overloaded","message":"Too many requests in flight. Try again shortly."}}`)
		g.letGo(2)
		if first.status() != 200 || second.status() != 200 {
			t.Fatalf("the two requests that had slots: got %s and %s, want 200. No answer means that a request is stuck giving its slot back: did something else take it out of the channel?", first.answer(), second.answer())
		}
	})
}

func TestLimitLetsAWaitingRequestInWhenASlotFrees(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := newGate()
		defer g.finish()
		h := limitInFlight(1, 2*time.Second)(g)
		first := send(h, "/1")
		if len(g.seen()) != 1 {
			t.Fatalf("the first request, with a slot free, got %s", first.answer())
		}
		second := send(h, "/22")
		time.Sleep(1010 * time.Millisecond)
		if len(g.seen()) != 1 {
			t.Fatalf("the second request ran while the only slot was taken")
		}
		g.letGo(1)
		time.Sleep(grace)
		if len(g.seen()) != 2 {
			t.Fatalf("%v after the slot freed, the waiting request had %s: it should get the slot as soon as it frees", grace, second.answer())
		}
		g.letGo(1)
		if first.status() != 200 || second.status() != 200 {
			t.Fatalf("got %s and %s, want 200", first.answer(), second.answer())
		}
	})
}

func TestLimitGivesTheSlotBackWhenTheHandlerPanics(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := newGate()
		defer g.finish()
		h := limitInFlight(1, 50*time.Millisecond)(g)
		crashed := send(h, "/panic")
		if len(g.seen()) != 1 {
			t.Fatalf("the first request, with a slot free, got %s", crashed.answer())
		}
		if crashed.panicked == nil {
			t.Fatalf("the handler panicked, but its request got %s: let the panic through, so that net/http logs it and closes the connection", crashed.answer())
		}
		next := send(h, "/22")
		time.Sleep(time.Second)
		if len(g.seen()) != 2 {
			t.Fatalf("after a handler panicked, the next request got %d: the panic skipped the code that gives the slot back. Use defer", next.status())
		}
		if third := send(h, "/333"); len(g.seen()) != 2 {
			t.Fatalf("after a handler panicked, the limit of 1 let two requests run at once: give the slot back only once")
		} else if time.Sleep(time.Second); third.status() != http.StatusServiceUnavailable {
			t.Fatalf("after a handler panicked, a request that found the only slot taken got %s, want 503", third.answer())
		}
	})
}

func TestLimitDoesNotRunARequestWhoseClientGaveUp(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := newGate()
		defer g.finish()
		h := limitInFlight(1, 2*time.Second)(g)
		first := send(h, "/1")
		if len(g.seen()) != 1 {
			t.Fatalf("the first request, with a slot free, got %s", first.answer())
		}
		gone := send(h, "/gone")
		third := send(h, "/333")
		time.Sleep(500 * time.Microsecond)
		fourth := send(h, "/4444444")
		time.Sleep(100*time.Millisecond + 200*time.Microsecond)
		gone.hangUp()
		time.Sleep(grace)
		gone.mu.Lock()
		left := gone.done
		gone.mu.Unlock()
		if !left {
			t.Fatalf("%v after its client gave up, a request was still waiting for a slot. Wait on r.Context().Done() too", grace)
		}
		for range 3 { // one after another, the first, third and fourth finish
			g.letGo(1)
			time.Sleep(grace)
		}
		if got, want := g.seen(), []string{"/1", "/333", "/4444444"}; !slices.Equal(got, want) {
			t.Fatalf("the handler ran %v, want %v: a request whose client gave up while waiting must not run, and the others get their slots in the order they came", got, want)
		}
		for _, c := range []*call{first, third, fourth} {
			if c.status() != 200 {
				t.Fatalf("a request that got a slot answered %s, want 200", c.answer())
			}
		}
	})
}

func TestLimitTakesAFreeSlotWithoutWaiting(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })
	h := limitInFlight(4, 0)(ok) // maxWait 0: a request that finds no free slot is refused at once
	for i := range 200 {         // one at a time, so a slot is always free
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("request %d of 200, sent one at a time, got %d %s: with a free slot, take it before you start the timer, because select picks at random among ready cases", i+1, rec.Code, strings.TrimSpace(rec.Body.String()))
		}
	}
}

func TestLimitNeverLetsMoreThanMaxIn(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := newGate()
		defer g.finish()
		h := limitInFlight(4, 5*time.Second)(g)
		recs := make([]*httptest.ResponseRecorder, 40)
		var wg sync.WaitGroup
		for i := range recs {
			recs[i] = httptest.NewRecorder()
			wg.Add(1)
			go func() {
				defer wg.Done()
				h.ServeHTTP(recs[i], httptest.NewRequest(http.MethodGet, "/", nil))
			}()
		}
		synctest.Wait()
		if in := len(g.seen()); in != 4 {
			t.Fatalf("with a limit of 4, %d of 40 requests sent at once got in, and the first of them got %d %s", in, recs[0].Code, strings.TrimSpace(recs[0].Body.String()))
		}
		g.open()
		wg.Wait()
		for i, rec := range recs {
			if rec.Code != http.StatusOK {
				t.Fatalf("request %d: got %d %s, want 200", i, rec.Code, rec.Body)
			}
		}
		if g.most != 4 {
			t.Fatalf("%d requests ran at once with a limit of 4", g.most)
		}
	})
	if t.Failed() {
		return
	}
	// Then two requests at the same instant, 20,000 times, for one slot, in real time. A limiter that
	// checks a count and then adds to it lets both in when their checks fall together, atomics or not.
	var inside, arrived, both atomic.Int64
	h := limitInFlight(1, 0)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		if inside.Add(1) > 1 {
			both.Add(1)
		}
		for range 100 { // stay a moment
			inside.Load()
		}
		inside.Add(-1)
	}))
	const rounds = 20_000
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r := httptest.NewRequest(http.MethodGet, "/", nil)
			for i := range int64(rounds) {
				arrived.Add(1)
				for spins := 1; arrived.Load() < 2*(i+1); spins++ { // wait for the other one
					if spins%1000 == 0 {
						runtime.Gosched()
					}
				}
				h.ServeHTTP(httptest.NewRecorder(), r)
			}
		}()
	}
	wg.Wait()
	if n := both.Load(); n > 0 {
		t.Fatalf("a limit of 1 let two requests in at once, %d times in %d: they both found the slot free before either took it. Checking and taking must be one step, as a send on a channel is", n, rounds)
	}
}
