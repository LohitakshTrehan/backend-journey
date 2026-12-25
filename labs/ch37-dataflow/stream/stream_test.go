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

// watchdog ends the run if t takes longer than a minute, saying why. Without it, a call that never
// returns hangs until go test's own 10 minutes.
func watchdog(t *testing.T) {
	timer := time.AfterFunc(time.Minute, func() {
		panic(t.Name() + " is still running after a minute: Process or fire never returned. Look for a loop that never ends")
	})
	t.Cleanup(func() { timer.Stop() })
}

func at(sec int) time.Time { return t0.Add(time.Duration(sec) * time.Second) }

// sink keeps the newest count of each window, as an upsert into a table would, and each late
// event once, by its offset. It stops recording, and says why, if a window fires twice or the
// results far outnumber the events: a processor that never marks its windows fired would
// otherwise make the tests run for minutes.
type sink struct {
	counts  map[Window]int
	late    map[int64]Window
	fired   map[Window]bool
	results []Result
	broken  string
	replays bool // a sink that sees a log replayed after a restore gets first results again
}

func newSink() *sink {
	return &sink{counts: map[Window]int{}, late: map[int64]Window{}, fired: map[Window]bool{}}
}

func (s *sink) emit(r Result) {
	if s.broken != "" {
		return
	}
	if len(s.results) > 1_000_000 {
		s.broken = "over a million results: are windows marked fired, and forgotten?"
		return
	}
	s.results = append(s.results, r)
	w := norm(r.Window)
	switch {
	case r.Late != nil:
		s.late[r.Late.Offset] = w
	case !r.Update && s.fired[w] && !s.replays:
		s.broken = fmt.Sprintf("the %s window for %s fired twice: mark a window fired, and fire it once", w.Start.Format("15:04:05"), w.Key)
	default:
		s.fired[w] = true
		s.counts[w] = r.Count
	}
}

// check fails the test if the sink stopped recording.
func (s *sink) check(t *testing.T) {
	t.Helper()
	if s.broken != "" {
		t.Fatal(s.broken)
	}
}

// dropped returns the late events the sink was told of, by window.
func (s *sink) dropped() map[Window]int {
	out := map[Window]int{}
	for _, w := range s.late {
		out[w]++
	}
	return out
}

// norm gives a window one representation, whatever its time's location, for use as a map key.
func norm(w Window) Window { return Window{Start: w.Start.UTC(), Key: w.Key} }

// feed processes events in order, and fails fast if the processor keeps far more windows open
// than the test's stream needs.
func feed(t *testing.T, p *Processor, events []Event) {
	t.Helper()
	for i, e := range events {
		p.Process(e)
		if p.OpenWindows() > 2000 {
			t.Fatalf("after %d events, %d windows are open: forget a window once it's past its allowed lateness", i+1, p.OpenWindows())
		}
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
		if r.Late != nil {
			u = fmt.Sprintf(" (late, offset %d)", r.Late.Offset)
		}
		out += fmt.Sprintf("[%s %s %d%s] ", r.Window.Start.Format("15:04:05"), r.Window.Key, r.Count, u)
	}
	return out
}

// --- Step 4: windows and watermarks --------------------------------------------------------------

func TestWindowsFireWhenTheWatermarkPasses(t *testing.T) {
	watchdog(t)
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 10 * time.Second}, s.emit)
	feed(t, p, numbered(ev(5, "home"), ev(20, "cart"), ev(50, "home"), ev(65, "home")))
	if len(s.results) != 0 {
		t.Fatalf("the watermark is 9:00:55, before the first window ends at 9:01:00, but these fired: %s", brief(s.results))
	}
	if got := p.Watermark(); !got.Equal(at(55)) {
		t.Fatalf("Watermark() = %v, want 9:00:55: the newest event time, 9:01:05, minus MaxDelay", got)
	}
	feed(t, p, []Event{{Offset: 4, Time: at(72), Key: "cart"}})
	want := []Result{{Window: win(0, "cart"), Count: 1}, {Window: win(0, "home"), Count: 2}}
	if !reflect.DeepEqual(s.results, want) {
		t.Fatalf("at watermark 9:01:02, results %s; want the 9:00 windows, cart then home", brief(s.results))
	}
	p.Flush()
	if got := s.counts[win(60, "home")]; got != 1 || s.counts[win(60, "cart")] != 1 {
		t.Fatalf("after Flush, the 9:01 window: home %d, cart %d; want 1 and 1", got, s.counts[win(60, "cart")])
	}

	s = newSink()
	p = New(Config{Size: time.Minute, MaxDelay: 10 * time.Second}, s.emit)
	feed(t, p, numbered(ev(5, "a"), ev(70, "a"))) // the watermark is exactly 9:01:00
	if want := []Result{{Window: win(0, "a"), Count: 1}}; !reflect.DeepEqual(s.results, want) {
		t.Fatalf("at watermark 9:01:00, results %s; want the 9:00 window fired: the watermark has reached its end", brief(s.results))
	}

	s = newSink()
	p = New(Config{Size: time.Minute, MaxDelay: 10 * time.Second}, s.emit)
	feed(t, p, numbered(ev(5, "b"), ev(6, "a"), ev(65, "b"), ev(66, "a"), ev(150, "c")))
	want = []Result{{Window: win(0, "a"), Count: 1}, {Window: win(0, "b"), Count: 1}, {Window: win(60, "a"), Count: 1}, {Window: win(60, "b"), Count: 1}}
	if !reflect.DeepEqual(s.results, want) {
		t.Fatalf("when windows of two starts fire at once, results %s; want them by start, then key", brief(s.results))
	}

	// Windows of half a second, and a watermark in milliseconds.
	ms := func(n int) time.Time { return t0.Add(time.Duration(n) * time.Millisecond) }
	s = newSink()
	p = New(Config{Size: 500 * time.Millisecond, MaxDelay: 250 * time.Millisecond}, s.emit)
	feed(t, p, []Event{{0, ms(0), "a"}, {1, ms(500), "a"}, {2, ms(740), "a"}})
	if len(s.results) != 0 || !p.Watermark().Equal(ms(490)) {
		t.Fatalf("half-second windows, a delay of 250 ms, an event from 9:00:00.740: Watermark() %v and results %s; want 9:00:00.490 and none: keep the milliseconds", p.Watermark(), brief(s.results))
	}
	feed(t, p, []Event{{3, ms(1400), "a"}})
	want = []Result{{Window: Window{ms(0), "a"}, Count: 1}, {Window: Window{ms(500), "a"}, Count: 2}}
	if !reflect.DeepEqual(s.results, want) {
		t.Fatalf("at watermark 9:00:01.150, windows starting at %v; want 9:00:00 with 1 event, then 9:00:00.5 with 2: a window lasts p.cfg.Size, and windows fire in order of start", s.results)
	}

	// Before 1970, and exactly on a window's edge.
	s = newSink()
	p = New(Config{Size: time.Minute}, s.emit)
	feed(t, p, []Event{{0, time.Unix(-30, 0), "a"}, {1, time.Unix(0, 0), "a"}, {2, time.Unix(60, 0), "a"}})
	want = []Result{{Window: Window{time.Unix(-60, 0).UTC(), "a"}, Count: 1}, {Window: Window{time.Unix(0, 0).UTC(), "a"}, Count: 1}}
	if !reflect.DeepEqual(s.results, want) {
		t.Fatalf("events at 23:59:30, 00:00:00 and 00:01:00 around 1970: results %s; want one event in the 23:59 window and one in the 00:00 window", brief(s.results))
	}
}

func TestOutOfOrderWithinTheDelay(t *testing.T) {
	watchdog(t)
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 30 * time.Second}, s.emit)
	events := numbered(ev(10, "a"), ev(70, "a"), ev(40, "a"), ev(55, "b"), ev(85, "a"), ev(59, "a"), ev(130, "b"))
	feed(t, p, events)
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
	watchdog(t)
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 5 * time.Second, AllowedLateness: 60 * time.Second}, s.emit)
	feed(t, p, numbered(ev(10, "a"), ev(30, "a"), ev(70, "b"), // watermark 9:01:05: the 9:00 window fires with a=2
		ev(50, "a"),   // late, within the lateness: an update, a=3
		ev(130, "b"),  // watermark 9:02:05: the 9:01 window fires; the 9:00 window, ended 9:01:00, is kept until 9:02:00 + ...
		ev(20, "a"),   // its end, 9:01:00, is 65 s behind the watermark: more than AllowedLateness, dropped
		ev(100, "b"))) // late for 9:01, within the lateness: update b=2
	want := []Result{
		{Window: win(0, "a"), Count: 2},
		{Window: win(0, "a"), Count: 3, Update: true},
		{Window: win(60, "b"), Count: 1},
		{Window: win(0, "a"), Late: &Event{Offset: 5, Time: at(20), Key: "a"}},
		{Window: win(60, "b"), Count: 2, Update: true},
	}
	if !reflect.DeepEqual(s.results, want) {
		t.Fatalf("results %s\nwant    %s", brief(s.results), brief(want))
	}
	if got := p.Dropped(); got != 1 {
		t.Fatalf("Dropped() = %d, want 1: the event too late for the 9:00 window", got)
	}

	// The window's end decides, not the event's time: an event far behind the watermark still counts
	// while its window is open.
	for _, lateness := range []time.Duration{0, 30 * time.Second} {
		s = newSink()
		p = New(Config{Size: time.Minute, MaxDelay: 10 * time.Second, AllowedLateness: lateness}, s.emit)
		feed(t, p, numbered(ev(5, "a"), ev(65, "a"), ev(1, "a"))) // watermark 9:00:55
		p.Flush()
		if s.counts[win(0, "a")] != 2 || p.Dropped() != 0 {
			t.Fatalf("AllowedLateness %v: an event from 9:00:01 at watermark 9:00:55 gave count %d and %d dropped, want 2 and none: its window ends at 9:01:00, so it's still open", lateness, s.counts[win(0, "a")], p.Dropped())
		}
	}
	s = newSink()
	p = New(Config{Size: time.Minute, AllowedLateness: 30 * time.Second}, s.emit)
	feed(t, p, numbered(ev(5, "a"), ev(80, "a"), ev(1, "a"))) // watermark 9:01:20
	if s.counts[win(0, "a")] != 2 || p.Dropped() != 0 {
		t.Fatalf("an event from 9:00:01 at watermark 9:01:20, with 30 s of lateness, gave count %d and %d dropped, want 2 and none: its window ended only 20 s before the watermark", s.counts[win(0, "a")], p.Dropped())
	}

	// A window whose end is exactly AllowedLateness behind the watermark is closed.
	s = newSink()
	p = New(Config{Size: time.Minute, MaxDelay: 10 * time.Second, AllowedLateness: 30 * time.Second}, s.emit)
	feed(t, p, numbered(ev(5, "a"), ev(100, "a"), ev(6, "a"), ev(7, "b"))) // watermark 9:01:30; the 9:00 window ended 30 s before
	if p.Dropped() != 2 || !reflect.DeepEqual(s.dropped(), map[Window]int{win(0, "a"): 1, win(0, "b"): 1}) {
		t.Fatalf("Dropped() = %d, late events %v, want 2: an event for a window that ended AllowedLateness ago or more is dropped", p.Dropped(), s.dropped())
	}
	if a, b := s.results[1].Late, s.results[2].Late; a.Offset != 2 || b.Offset != 3 {
		t.Fatalf("the two Late results now say offsets %d and %d, want 2 and 3: give each its own copy of the event, since a sink may keep it", a.Offset, b.Offset)
	}

	// A late event for a window that had no event yet, within the lateness, is counted, and fires
	// at once as a first result.
	s = newSink()
	p = New(Config{Size: time.Minute, MaxDelay: 5 * time.Second, AllowedLateness: time.Minute}, s.emit)
	feed(t, p, numbered(ev(10, "a"), ev(70, "a"), ev(30, "b")))
	want = []Result{{Window: win(0, "a"), Count: 1}, {Window: win(0, "b"), Count: 1}}
	if !reflect.DeepEqual(s.results, want) || p.Dropped() != 0 {
		t.Fatalf("results %s, dropped %d; want b's 9:00 window counted and fired once, as a first result", brief(s.results), p.Dropped())
	}
}

func TestStateIsBounded(t *testing.T) {
	watchdog(t)
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 10 * time.Second, AllowedLateness: 2 * time.Minute}, s.emit)
	r := rand.New(rand.NewPCG(1, 2))
	for i := range 20_000 {
		late := 0
		if i%50 == 49 {
			late = 600 // now and then an event 10 minutes late, to be dropped
		}
		p.Process(Event{Offset: int64(i), Time: at(i*3 + r.IntN(8) - late), Key: fmt.Sprintf("page-%d", r.IntN(5))})
		if p.OpenWindows() > 30 {
			t.Fatalf("after %d events, %d windows are open: forget a window once it's past its allowed lateness", i+1, p.OpenWindows())
		}
	}
	s.check(t)
	if len(s.results) < 4000 {
		t.Fatalf("only %d results from 1,000 minutes of events on 5 pages: every window should fire", len(s.results))
	}
	if len(p.st.Counts) > 30 || len(p.st.Fired) > 30 {
		t.Fatalf("Counts holds %d windows and Fired %d: forget a window from every map", len(p.st.Counts), len(p.st.Fired))
	}
	if p.Dropped() != 400 {
		t.Fatalf("Dropped() = %d, want the 400 events 10 minutes late", p.Dropped())
	}
	if size, _ := p.Checkpoint(); len(size) > 10_000 {
		t.Fatalf("the checkpoint is %d bytes after 1,000 minutes: keep no state per dropped event", len(size))
	}
}

// clicks makes a stream of n events over about n/10 minutes, out of order: most arrive within a few
// seconds of their time, some within a minute, and a few much later.
func clicks(seed uint64, n int) []Event {
	return clicksEvery(seed, n, time.Second)
}

// clicksEvery is clicks with its seconds stretched or shrunk to unit.
func clicksEvery(seed uint64, n int, unit time.Duration) []Event {
	r := rand.New(rand.NewPCG(seed, 37))
	type pending struct {
		e       Event
		arrives time.Time
	}
	var ps []pending
	for i := range n {
		t := t0.Add(time.Duration(i*6+r.IntN(6)) * unit)
		delay := time.Duration(r.IntN(5)) * unit
		switch x := r.IntN(100); {
		case x < 5:
			delay = time.Duration(30+r.IntN(60)) * unit
		case x < 7:
			delay = time.Duration(4+r.IntN(10)) * 60 * unit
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
	watchdog(t)
	for seed := range uint64(5) {
		// Windows of a minute, then the same stream at other speeds: windows of 7 minutes, which don't
		// divide a day, so they must be counted from 1970 as Batch does, and of 300 ms.
		unit := []time.Duration{time.Second, time.Second, 7 * time.Second, 5 * time.Millisecond, 9 * time.Second}[seed]
		cfg := Config{Size: 60 * unit, MaxDelay: 10 * unit, AllowedLateness: 120 * unit}
		events := clicksEvery(seed, 5000, unit)
		s := newSink()
		p := New(cfg, s.emit)
		feed(t, p, events)
		p.Flush()
		s.check(t)
		got := map[Window]int{}
		for w, n := range s.counts {
			got[w] += n
		}
		dropped := 0
		for w, n := range s.dropped() {
			got[w] += n
			dropped += n
		}
		if int64(dropped) != p.Dropped() {
			t.Fatalf("seed %d: the sink heard of %d late events, but Dropped() is %d", seed, dropped, p.Dropped())
		}
		if dropped == 0 {
			t.Fatalf("seed %d: no event was dropped; the test stream should have some too late", seed)
		}
		if want := Batch(cfg, events); !reflect.DeepEqual(got, want) {
			t.Fatalf("seed %d, windows of %v: the stream's counts plus the dropped events differ from the batch recompute", seed, cfg.Size)
		}
	}
}

// --- Step 6: checkpoints -----------------------------------------------------------------------

func TestRestoreFromCheckpoint(t *testing.T) {
	watchdog(t)
	cfg := Config{Size: time.Minute, MaxDelay: 10 * time.Second, AllowedLateness: 2 * time.Minute}
	events := clicks(9, 4000)
	clean := newSink()
	marks := map[int]int{} // event index -> results the clean run had emitted before it
	p := New(cfg, clean.emit)
	for i, e := range events {
		marks[i] = len(clean.results)
		p.Process(e)
	}
	marks[len(events)] = len(clean.results)
	p.Flush()
	if _, err := p.Checkpoint(); err != nil {
		t.Fatalf("Checkpoint after Flush: %v", err)
	}
	clean.check(t)
	cleanDropped := p.Dropped()
	if len(clean.counts) < 1000 {
		t.Fatalf("a run without a crash gave only %d windows: windows and late events come first (Steps 4 and 5)", len(clean.counts))
	}
	for _, crashAt := range []int{0, 1, 777, 2000, 3999} {
		for _, checkpointAt := range []int{0, crashAt / 2, crashAt} {
			s := newSink()
			s.replays = true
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
			from := len(s.results)
			feed(t, q, events[q.Next():]) // replay the log from the checkpoint's offset
			q.Flush()
			if !reflect.DeepEqual(s.counts, clean.counts) || !reflect.DeepEqual(s.late, clean.late) {
				t.Fatalf("crash after %d events, checkpoint at %d: the sink differs from a run without a crash", crashAt, checkpointAt)
			}
			if q.Dropped() != cleanDropped {
				t.Fatalf("crash after %d events, checkpoint at %d: Dropped() is %d, a run without a crash says %d", crashAt, checkpointAt, q.Dropped(), cleanDropped)
			}
			if got, want := s.results[from:], clean.results[marks[checkpointAt]:]; !reflect.DeepEqual(got, want) {
				t.Fatalf("checkpoint at %d: after the restore, %d results; a run without a crash emitted %d from there, or different ones (is Fired in the checkpoint?)", checkpointAt, len(got), len(want))
			}
		}
	}
}

func TestReplayedEventsAreSkipped(t *testing.T) {
	watchdog(t)
	s := newSink()
	p := New(Config{Size: time.Minute, MaxDelay: 5 * time.Second}, s.emit)
	events := numbered(ev(1, "a"), ev(2, "a"), ev(3, "a"))
	feed(t, p, events)
	feed(t, p, events[1:]) // a consumer that re-reads from an older offset
	p.Flush()
	if got := s.counts[win(0, "a")]; got != 3 {
		t.Fatalf("count %d after re-reading offsets 1 and 2: an offset below Next() was handled already", got)
	}

	// A real log's offsets can have gaps, after compaction or around transaction markers.
	s = newSink()
	p = New(Config{Size: time.Minute, MaxDelay: 5 * time.Second}, s.emit)
	gaps := []Event{{Offset: 0, Time: at(1), Key: "a"}, {Offset: 5, Time: at(2), Key: "a"}, {Offset: 9, Time: at(3), Key: "a"}}
	feed(t, p, gaps)
	feed(t, p, gaps[1:])
	p.Flush()
	if got := s.counts[win(0, "a")]; got != 3 || p.Next() != 10 {
		t.Fatalf("count %d, Next() %d after re-reading offsets 5 and 9; want 3 and 10: the next offset is the last one plus 1", got, p.Next())
	}

	// Late events move Next too, whether they update a window or are dropped.
	s = newSink()
	p = New(Config{Size: time.Minute, AllowedLateness: 30 * time.Second}, s.emit)
	events = numbered(ev(5, "a"), ev(80, "a"), ev(1, "a"), ev(300, "a"), ev(2, "a"))
	feed(t, p, events[:3]) // the third updates the 9:00 window
	if p.Next() != 3 {
		t.Fatalf("Next() = %d after an update at offset 2, want 3: a checkpoint taken now would count that event twice", p.Next())
	}
	feed(t, p, events[2:]) // the update again, then two more; the last is dropped
	if p.Next() != 5 {
		t.Fatalf("Next() = %d after a dropped event at offset 4, want 5: a checkpoint taken now would drop it twice", p.Next())
	}
	feed(t, p, events[4:])
	if s.counts[win(0, "a")] != 2 || p.Dropped() != 1 {
		t.Fatalf("count %d and %d dropped after re-reading an update and a dropped event; want 2 and 1", s.counts[win(0, "a")], p.Dropped())
	}
}
