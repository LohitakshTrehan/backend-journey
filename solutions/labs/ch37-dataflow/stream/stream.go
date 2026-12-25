// Package stream counts events in event-time windows as they arrive, out of order: a small version
// of what Flink and Beam do, with watermarks, late events and checkpoints.
package stream

import (
	"encoding/json"
	"sort"
	"time"
)

// An Event is one record read from a partition of a log, such as a Kafka topic: its offset in the
// partition, when it happened (its event time), and the key it's counted under, such as a page. Keys
// are valid UTF-8, because a checkpoint is JSON, and times are between the years 1678 and 2262, which
// windowStart's nanoseconds can hold.
type Event struct {
	Offset int64     `json:"offset"`
	Time   time.Time `json:"time"`
	Key    string    `json:"key"`
}

// A Window is one key's tumbling window: [Start, Start + Size).
type Window struct {
	Start time.Time `json:"start"`
	Key   string    `json:"key"`
}

// A Result is a window's count. Update is false the first time a window fires, and true when a
// late event changes a window that has already fired. A Result with Late set reports instead one
// event that came too late even for that, and was dropped: like Flink's side output for late data,
// it goes to the sink rather than into the processor's state, which would grow forever. Its Window
// is the event's, and its Count is 0. After a restore, a replayed late event is reported again with
// the same offset, so a sink can keep each once.
type Result struct {
	Window Window
	Count  int
	Update bool
	Late   *Event
}

// Config sets the windows and how long to wait for stragglers.
type Config struct {
	Size            time.Duration // each window's length
	MaxDelay        time.Duration // the watermark trails the newest event time seen by this much
	AllowedLateness time.Duration // keep a window open this long after the watermark reaches its end
}

// Processor counts events per key per window. A window fires when the watermark reaches its end.
// An event for a window whose end is less than AllowedLateness behind the watermark is counted: it
// updates the window if it has fired. An event for a window whose end is AllowedLateness or more
// behind the watermark is dropped: it's reported to the sink as Late, and counted in Dropped. Not
// safe for concurrent use: a partition is read by one processor.
type Processor struct {
	cfg  Config
	emit func(Result)
	st   state
}

// state is everything a checkpoint must hold to resume exactly where the processor was.
type state struct {
	Counts    map[string]int    `json:"counts"`    // windowKey(w) -> count, for open windows
	Windows   map[string]Window `json:"windows"`   // windowKey(w) -> w
	Fired     map[string]bool   `json:"fired"`     // windows that have fired and are still open
	MaxSeen   time.Time         `json:"maxSeen"`   // the newest event time so far
	Watermark time.Time         `json:"watermark"` // no event older than this is expected
	Next      int64             `json:"next"`      // the offset to read next
	Dropped   int64             `json:"dropped"`   // how many events were dropped as too late
}

func windowKey(w Window) string { return w.Start.UTC().Format(time.RFC3339Nano) + "|" + w.Key }

// New returns a processor that sends each result to emit.
func New(cfg Config, emit func(Result)) *Processor {
	return &Processor{cfg: cfg, emit: emit, st: state{Counts: map[string]int{}, Windows: map[string]Window{}, Fired: map[string]bool{}}}
}

// WindowOf returns the window an event belongs to: its time rounded down to a multiple of Size,
// counted from the Unix epoch, as Flink aligns its windows.
func (p *Processor) WindowOf(e Event) Window {
	return Window{Start: windowStart(e.Time, p.cfg.Size), Key: e.Key}
}

func windowStart(t time.Time, size time.Duration) time.Time {
	ns, n := t.UnixNano(), int64(size)
	return time.Unix(0, ns-((ns%n)+n)%n).UTC()
}

// Process handles one event: it counts it in its window (or drops it, or updates a fired window),
// moves the watermark, fires every window whose end the watermark has reached, in order of start
// then key, and forgets windows that are past their allowed lateness. Events must arrive in offset
// order; an event below the next offset was handled before a checkpoint, and is skipped. Every other
// event moves the next offset past it, whether it was counted, updated a window or was dropped.
func (p *Processor) Process(e Event) {
	if e.Offset < p.st.Next {
		return
	}
	p.st.Next = e.Offset + 1
	w := p.WindowOf(e)
	k := windowKey(w)
	end := w.Start.Add(p.cfg.Size)
	switch {
	case !end.After(p.st.Watermark.Add(-p.cfg.AllowedLateness)) && !p.st.Watermark.IsZero():
		p.st.Dropped++
		late := e
		p.emit(Result{Window: w, Late: &late})
	case p.st.Fired[k]:
		p.st.Counts[k]++
		p.emit(Result{Window: w, Count: p.st.Counts[k], Update: true})
	default:
		p.st.Counts[k]++
		p.st.Windows[k] = w
	}
	if e.Time.After(p.st.MaxSeen) {
		p.st.MaxSeen = e.Time
	}
	if wm := p.st.MaxSeen.Add(-p.cfg.MaxDelay); wm.After(p.st.Watermark) {
		p.st.Watermark = wm
	}
	p.fire()
}

// fire emits every unfired window whose end the watermark has reached, sorted by start then key,
// and drops the state of windows past their allowed lateness.
func (p *Processor) fire() {
	var ready []Window
	for k, w := range p.st.Windows {
		if !p.st.Fired[k] && !w.Start.Add(p.cfg.Size).After(p.st.Watermark) {
			ready = append(ready, w)
		}
	}
	sort.Slice(ready, func(i, j int) bool {
		if !ready[i].Start.Equal(ready[j].Start) {
			return ready[i].Start.Before(ready[j].Start)
		}
		return ready[i].Key < ready[j].Key
	})
	for _, w := range ready {
		k := windowKey(w)
		p.st.Fired[k] = true
		p.emit(Result{Window: w, Count: p.st.Counts[k]})
	}
	for k, w := range p.st.Windows {
		if p.st.Fired[k] && !w.Start.Add(p.cfg.Size).After(p.st.Watermark.Add(-p.cfg.AllowedLateness)) {
			delete(p.st.Windows, k)
			delete(p.st.Counts, k)
			delete(p.st.Fired, k)
		}
	}
}

// Flush fires every window still open, as at the end of a bounded input. It moves the watermark to the
// end of the year 9999, the last one a checkpoint's JSON can hold, so nothing may follow it: an event
// processed after Flush is dropped as too late.
func (p *Processor) Flush() {
	p.st.Watermark = time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)
	p.fire()
}

// Watermark returns the processor's watermark.
func (p *Processor) Watermark() time.Time { return p.st.Watermark }

// Next returns the offset of the next event the processor expects.
func (p *Processor) Next() int64 { return p.st.Next }

// OpenWindows returns how many windows the processor keeps state for.
func (p *Processor) OpenWindows() int { return len(p.st.Windows) }

// Dropped returns how many events were dropped as too late.
func (p *Processor) Dropped() int64 { return p.st.Dropped }

// Checkpoint returns the processor's state, to restore from after a crash.
func (p *Processor) Checkpoint() ([]byte, error) { return json.Marshal(p.st) }

// Restore returns a processor with a checkpoint's state. Read the log again from its Next offset.
func Restore(cfg Config, emit func(Result), checkpoint []byte) (*Processor, error) {
	p := New(cfg, emit)
	if err := json.Unmarshal(checkpoint, &p.st); err != nil {
		return nil, err
	}
	return p, nil
}

// Batch counts every event by window and key, all at once: what the stream must agree with, once
// the dropped events are added back.
func Batch(cfg Config, events []Event) map[Window]int {
	out := map[Window]int{}
	for _, e := range events {
		out[Window{Start: windowStart(e.Time, cfg.Size), Key: e.Key}]++
	}
	return out
}
