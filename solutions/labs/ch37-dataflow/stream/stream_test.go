package stream

import (
	"fmt"
	"math/rand/v2"
	"reflect"
	"sort"
	"testing"
	"time"
)

var t0 = time.Date(2027, 10, 1, 9, 0, 0, 0, time.UTC)

func at(sec int) time.Time { return t0.Add(time.Duration(sec) * time.Second) }

// sink keeps the newest count of each window, as an upsert into a table would.
type sink struct {
	counts  map[Window]int
	results []Result
}

func newSink() *sink { return &sink{counts: map[Window]int{}} }
func (s *sink) emit(r Result) {
	s.results = append(s.results, r)
	s.counts[norm(r.Window)] = r.Count
}

// norm gives a window one representation, whatever its time's location, for use as a map key.
func norm(w Window) Window { return Window{Start: w.Start.UTC(), Key: w.Key} }

func feed(p *Processor, events []Event) {
	for _, e := range events {
		p.Process(e)
	}
}

// numbered gives events offsets 0, 1, 2... in the order they arrive.
func numbered(events ...Event) []Event {
	for i := range events {
		events[i].Offset = int64(i)
	}
	return events
}

func ev(sec int, key string) Event { return Event{Time: at(sec), Key: key} }

func win(sec int, key string) Window { return Window{Start: at(sec), Key: key} }

func brief(rs []Result) string {
	var out string
	for _, r := range rs {
		u := ""
		if r.Update {
			u = " (update)"
		}
		out += fmt.Sprintf("[%s %s %d%s] ", r.Window.Start.Format("15:04:05"), r.Window.Key, r.Count, u)
	}
	return out
}

// --- Step 4: windows and watermarks --------------------------------------------------------------

func TestWindowsFireWhenTheWatermarkPasses(t *testing.T) {
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 10 * time.Second}, s.emit)
	feed(p, numbered(ev(5, "home"), ev(20, "cart"), ev(50, "home"), ev(65, "home")))
	if len(s.results) != 0 {
		t.Fatalf("the watermark is 9:00:55, before the first window ends at 9:01:00, but these fired: %s", brief(s.results))
	}
	if got := p.Watermark(); !got.Equal(at(55)) {
		t.Fatalf("Watermark() = %v, want 9:00:55: the newest event time, 9:01:05, minus MaxDelay", got)
	}
	feed(p, []Event{{Offset: 4, Time: at(72), Key: "cart"}})
	want := []Result{{Window: win(0, "cart"), Count: 1}, {Window: win(0, "home"), Count: 2}}
	if !reflect.DeepEqual(s.results, want) {
		t.Fatalf("at watermark 9:01:02, results %s; want the 9:00 windows, cart then home", brief(s.results))
	}
	p.Flush()
	if got := s.counts[win(60, "home")]; got != 1 || s.counts[win(60, "cart")] != 1 {
		t.Fatalf("after Flush, the 9:01 window: home %d, cart %d; want 1 and 1", got, s.counts[win(60, "cart")])
	}
}

func TestOutOfOrderWithinTheDelay(t *testing.T) {
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 30 * time.Second}, s.emit)
	events := numbered(ev(10, "a"), ev(70, "a"), ev(40, "a"), ev(55, "b"), ev(85, "a"), ev(59, "a"), ev(130, "b"))
	feed(p, events)
	p.Flush()
	want := Batch(p.cfg, events)
	if !reflect.DeepEqual(s.counts, want) {
		t.Fatalf("counts %v, want %v: every event was within MaxDelay, so nothing is late", s.counts, want)
	}
	for _, r := range s.results {
		if r.Update {
			t.Fatalf("an update %s, though no event came after its window fired", brief([]Result{r}))
		}
	}
}

// --- Step 5: late events -----------------------------------------------------------------------

func TestLateEventsUpdateOrAreDropped(t *testing.T) {
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 5 * time.Second, AllowedLateness: 60 * time.Second}, s.emit)
	feed(p, numbered(ev(10, "a"), ev(30, "a"), ev(70, "b"), // watermark 9:01:05: the 9:00 window fires with a=2
		ev(50, "a"),   // late, within the lateness: an update, a=3
		ev(130, "b"),  // watermark 9:02:05: the 9:01 window fires; the 9:00 window, ended 9:01:00, is kept until 9:02:00 + ...
		ev(20, "a"),   // its end, 9:01:00, is 65 s behind the watermark: more than AllowedLateness, dropped
		ev(100, "b"))) // late for 9:01, within the lateness: update b=2
	want := []Result{
		{Window: win(0, "a"), Count: 2},
		{Window: win(0, "a"), Count: 3, Update: true},
		{Window: win(60, "b"), Count: 1},
		{Window: win(60, "b"), Count: 2, Update: true},
	}
	if !reflect.DeepEqual(s.results, want) {
		t.Fatalf("results %s\nwant    %s", brief(s.results), brief(want))
	}
	if got := p.Dropped(); !reflect.DeepEqual(got, map[Window]int{win(0, "a"): 1}) {
		t.Fatalf("Dropped() = %v, want the one event too late for the 9:00 window", got)
	}
}

func TestStateIsBounded(t *testing.T) {
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 10 * time.Second, AllowedLateness: 2 * time.Minute}, s.emit)
	r := rand.New(rand.NewPCG(1, 2))
	for i := range 20_000 {
		p.Process(Event{Offset: int64(i), Time: at(i*3 + r.IntN(8)), Key: fmt.Sprintf("page-%d", r.IntN(5))})
		if p.OpenWindows() > 30 {
			t.Fatalf("after %d events, %d windows are open: forget a window once it's past its allowed lateness", i+1, p.OpenWindows())
		}
	}
	if len(s.results) < 4000 {
		t.Fatalf("only %d results from 1,000 minutes of events on 5 pages: every window should fire", len(s.results))
	}
}

// clicks makes a stream of n events over about n/10 minutes, out of order: most arrive within a few
// seconds of their time, some within a minute, and a few much later.
func clicks(seed uint64, n int) []Event {
	r := rand.New(rand.NewPCG(seed, 37))
	type pending struct {
		e       Event
		arrives time.Time
	}
	var ps []pending
	for i := range n {
		t := at(i*6 + r.IntN(6))
		delay := time.Duration(r.IntN(5)) * time.Second
		switch x := r.IntN(100); {
		case x < 5:
			delay = time.Duration(30+r.IntN(60)) * time.Second
		case x < 7:
			delay = time.Duration(4+r.IntN(10)) * time.Minute
		}
		ps = append(ps, pending{Event{Time: t, Key: []string{"home", "search", "cart", "checkout"}[r.IntN(4)]}, t.Add(delay)})
	}
	sort.SliceStable(ps, func(i, j int) bool { return ps[i].arrives.Before(ps[j].arrives) })
	events := make([]Event, n)
	for i, p := range ps {
		events[i] = p.e
		events[i].Offset = int64(i)
	}
	return events
}

func TestStreamPlusDroppedEqualsBatch(t *testing.T) {
	cfg := Config{Size: time.Minute, MaxDelay: 10 * time.Second, AllowedLateness: 2 * time.Minute}
	for seed := range uint64(5) {
		events := clicks(seed, 5000)
		s := newSink()
		p := New(cfg, s.emit)
		feed(p, events)
		p.Flush()
		got := map[Window]int{}
		for w, n := range s.counts {
			got[w] += n
		}
		dropped := 0
		for w, n := range p.Dropped() {
			got[norm(w)] += n
			dropped += n
		}
		if dropped == 0 {
			t.Fatalf("seed %d: no event was dropped; the test stream should have some too late", seed)
		}
		if want := Batch(cfg, events); !reflect.DeepEqual(got, want) {
			t.Fatalf("seed %d: the stream's counts plus the dropped events differ from the batch recompute", seed)
		}
	}
}

// --- Step 6: checkpoints -----------------------------------------------------------------------

func TestRestoreFromCheckpoint(t *testing.T) {
	cfg := Config{Size: time.Minute, MaxDelay: 10 * time.Second, AllowedLateness: 2 * time.Minute}
	events := clicks(9, 4000)
	clean := newSink()
	p := New(cfg, clean.emit)
	feed(p, events)
	p.Flush()
	if len(clean.counts) < 1000 {
		t.Fatalf("a run without a crash gave only %d windows: windows and late events come first (Steps 4 and 5)", len(clean.counts))
	}
	for _, crashAt := range []int{0, 1, 777, 2000, 3999} {
		for _, checkpointAt := range []int{0, crashAt / 2, crashAt} {
			s := newSink()
			p := New(cfg, s.emit)
			var saved []byte
			for i, e := range events[:crashAt] {
				if i == checkpointAt {
					var err error
					if saved, err = p.Checkpoint(); err != nil {
						t.Fatal(err)
					}
				}
				p.Process(e)
			}
			if saved == nil {
				saved, _ = p.Checkpoint()
			}
			// The process dies. Its results so far reached the sink; its state didn't survive.
			q, err := Restore(cfg, s.emit, saved)
			if err != nil {
				t.Fatal(err)
			}
			feed(q, events[q.Next():]) // replay the log from the checkpoint's offset
			q.Flush()
			if !reflect.DeepEqual(s.counts, clean.counts) {
				t.Fatalf("crash after %d events, checkpoint at %d: the sink differs from a run without a crash", crashAt, checkpointAt)
			}
			if !reflect.DeepEqual(q.Dropped(), p0Dropped(cfg, events)) {
				t.Fatalf("crash after %d events, checkpoint at %d: dropped counts differ", crashAt, checkpointAt)
			}
		}
	}
}

func p0Dropped(cfg Config, events []Event) map[Window]int {
	p := New(cfg, func(Result) {})
	feed(p, events)
	return p.Dropped()
}

func TestReplayedEventsAreSkipped(t *testing.T) {
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 5 * time.Second}, s.emit)
	events := numbered(ev(1, "a"), ev(2, "a"), ev(3, "a"))
	feed(p, events)
	feed(p, events[1:]) // a consumer that re-reads from an older offset
	p.Flush()
	if got := s.counts[win(0, "a")]; got != 3 {
		t.Fatalf("count %d after re-reading offsets 1 and 2: an offset below Next() was handled already", got)
	}
}
