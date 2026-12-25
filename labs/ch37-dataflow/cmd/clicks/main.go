// Command clicks makes a stream of page clicks, out of order as a real one would be, writes it to
// out/clicks.jsonl in the order the events arrive, and counts it two ways: with your stream
// processor, which drops what arrives too late, and with a batch recompute, which sees everything.
//
//	go run ./cmd/clicks -n 100000 -late 2 -stragglers 5
//
// Then load out/clicks.jsonl into Kafka and run the same count in Flink (see the chapter).
package main

import (
	"bufio"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"math/rand/v2"
	"os"
	"sort"
	"time"

	"dataflow/stream"
)

func main() {
	n := flag.Int("n", 100_000, "events")
	late := flag.Int("late", 2, "percent of events that arrive minutes late")
	stragglers := flag.Int("stragglers", 5, "percent of events that arrive 5 to 59 seconds late")
	seed := flag.Uint64("seed", 37, "random seed")
	flag.Parse()
	if *n < 1 {
		log.Fatalf("-n %d: a stream needs at least one event", *n)
	}
	if err := os.MkdirAll("out", 0o755); err != nil {
		log.Fatal(err)
	}
	events := generate(*seed, *n, *late, *stragglers)
	if err := writeJSONL("out/clicks.jsonl", events); err != nil {
		log.Fatal(err)
	}
	cfg := stream.Config{Size: time.Minute, MaxDelay: 10 * time.Second}
	counts := map[stream.Window]int{}
	p := stream.New(cfg, func(r stream.Result) {
		if r.Late == nil { // a late event, dropped, is only counted
			counts[r.Window] = r.Count
		}
	})
	start := time.Now()
	for _, e := range events {
		p.Process(e)
	}
	p.Flush()
	took := time.Since(start)
	dropped := p.Dropped()
	batch := stream.Batch(cfg, events)
	if err := writeCSV("out/go-clicks.csv", counts); err != nil {
		log.Fatal(err)
	}
	if err := writeCSV("out/batch-clicks.csv", batch); err != nil {
		log.Fatal(err)
	}
	fmt.Printf("%d events, %s to %s, in %v: %d windows, %d events dropped as too late\n",
		len(events), events[0].Time.Format("15:04"), lastTime(events).Format("15:04"), took.Round(time.Millisecond), len(counts), dropped)
	fmt.Println("wrote out/clicks.jsonl, out/go-clicks.csv and out/batch-clicks.csv")
}

// generate makes n clicks, about one every 100 ms over four pages, in arrival order: most arrive
// within 3 seconds of their time, stragglers% within a minute, and late% several minutes late.
func generate(seed uint64, n, late, stragglers int) []stream.Event {
	r := rand.New(rand.NewPCG(seed, 37))
	t0 := time.Date(2027, 10, 1, 9, 0, 0, 0, time.UTC)
	type pending struct {
		e       stream.Event
		arrives time.Time
	}
	ps := make([]pending, n)
	for i := range ps {
		t := t0.Add(time.Duration(i)*100*time.Millisecond + time.Duration(r.IntN(100))*time.Millisecond)
		delay := time.Duration(r.IntN(3000)) * time.Millisecond
		switch x := r.IntN(100); {
		case x < late:
			delay = time.Duration(2+r.IntN(5)) * time.Minute
		case x < late+stragglers:
			delay = time.Duration(5+r.IntN(55)) * time.Second
		}
		ps[i] = pending{stream.Event{Time: t, Key: []string{"home", "search", "cart", "checkout"}[r.IntN(4)]}, t.Add(delay)}
	}
	sort.SliceStable(ps, func(i, j int) bool { return ps[i].arrives.Before(ps[j].arrives) })
	events := make([]stream.Event, n)
	for i, p := range ps {
		events[i] = p.e
		events[i].Offset = int64(i)
	}
	return events
}

func lastTime(events []stream.Event) time.Time {
	var last time.Time
	for _, e := range events {
		if e.Time.After(last) {
			last = e.Time
		}
	}
	return last
}

// writeJSONL writes one event per line, its time as an ISO-8601 string with milliseconds, as Flink's
// JSON format reads it.
func writeJSONL(path string, events []stream.Event) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	w := bufio.NewWriter(f)
	for _, e := range events {
		line, _ := json.Marshal(map[string]any{"offset": e.Offset, "time": e.Time.UTC().Format("2006-01-02T15:04:05.000Z"), "key": e.Key})
		w.Write(line)
		w.WriteByte('\n')
	}
	return w.Flush()
}

// writeCSV writes "window start,key,count" lines, sorted, as Flink's CSV sink does.
func writeCSV(path string, counts map[stream.Window]int) error {
	var lines []string
	for w, n := range counts {
		lines = append(lines, fmt.Sprintf("%s,%s,%d", w.Start.UTC().Format("2006-01-02 15:04:05"), w.Key, n))
	}
	sort.Strings(lines)
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	for _, l := range lines {
		fmt.Fprintln(f, l)
	}
	return nil
}
