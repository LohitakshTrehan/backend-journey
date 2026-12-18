// Package stream counts events in event-time windows as they arrive, out of order: a small version
// of what Flink and Beam do, with watermarks, late events and checkpoints.
package stream

import (
	"encoding/json"
	"time"
)

// An Event is one record read from a partition of a log, such as a Kafka topic: its offset in the
// partition, when it happened (its event time), and the key it's counted under, such as a page.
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
// late event changes a window that has already fired.
type Result struct {
	Window Window
	Count  int
	Update bool
}

// Config sets the windows and how long to wait for stragglers.
type Config struct {
	Size            time.Duration // each window's length
	MaxDelay        time.Duration // the watermark trails the newest event time seen by this much
	AllowedLateness time.Duration // after a window fires, keep it open this long for late events
}

// Processor counts events per key per window. A window fires when the watermark passes its end;
// an event for a window that has fired, and whose end is no more than AllowedLateness behind the
// watermark, updates it; an event later than that is dropped, and counted in Dropped. Not safe for
// concurrent use: a partition is read by one processor.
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
	Dropped   map[string]int    `json:"dropped"`   // windowKey(w) -> events dropped as too late
	DropWin   map[string]Window `json:"dropWin"`
}

func windowKey(w Window) string { return w.Start.UTC().Format(time.RFC3339Nano) + "|" + w.Key }

// New returns a processor that sends each result to emit.
func New(cfg Config, emit func(Result)) *Processor {
	return &Processor{cfg: cfg, emit: emit, st: state{
		Counts: map[string]int{}, Windows: map[string]Window{}, Fired: map[string]bool{},
		Dropped: map[string]int{}, DropWin: map[string]Window{},
	}}
}

// WindowOf returns the window an event belongs to: its time rounded down to a multiple of Size,
// counted from the Unix epoch.
func (p *Processor) WindowOf(e Event) Window {
	return Window{Start: e.Time.UTC().Truncate(p.cfg.Size), Key: e.Key}
}

// Process handles one event: it counts it in its window (or drops it, or updates a fired window),
// moves the watermark, fires every window whose end the watermark has passed, in order of start
// then key, and forgets windows that are past their allowed lateness. Events must arrive in offset
// order; an event below the next offset was handled before a checkpoint, and is skipped.
//
// TODO (Step 4): count the event in its window, move MaxSeen and the watermark, and call fire.
// TODO (Step 5): drop an event too late for its window, and update a window that has fired.
// TODO (Step 6): skip an event below p.st.Next, and move Next past each one you handle.
func (p *Processor) Process(e Event) {
}

// fire emits every unfired window whose end the watermark has reached, sorted by start then key,
// and drops the state of windows past their allowed lateness.
//
// TODO (Step 4): fire the windows. TODO (Step 5): forget the old ones.
func (p *Processor) fire() {
}

// Flush fires every window still open, as at the end of a bounded input.
func (p *Processor) Flush() {
	p.st.Watermark = time.Unix(1<<40, 0)
	p.fire()
}

// Watermark returns the processor's watermark.
func (p *Processor) Watermark() time.Time { return p.st.Watermark }

// Next returns the offset of the next event the processor expects.
func (p *Processor) Next() int64 { return p.st.Next }

// OpenWindows returns how many windows the processor keeps state for.
func (p *Processor) OpenWindows() int { return len(p.st.Windows) }

// Dropped returns the events dropped as too late, by window.
func (p *Processor) Dropped() map[Window]int {
	out := map[Window]int{}
	for k, n := range p.st.Dropped {
		out[p.st.DropWin[k]] += n
	}
	return out
}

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
		out[Window{Start: e.Time.UTC().Truncate(cfg.Size), Key: e.Key}]++
	}
	return out
}
