package mapreduce

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// inputs writes n files of random words, with very uneven frequencies, and returns their paths.
func inputs(t *testing.T, n int) []string {
	t.Helper()
	dir := t.TempDir()
	r := rand.New(rand.NewPCG(37, uint64(n)))
	vocab := strings.Fields("the of and a to in is was he it that for his with as had you not be her on at by which have or from this but my all are they she so we one were would there their an what said when no if them more been who will out up into only time very")
	var paths []string
	for i := range n {
		var b strings.Builder
		for range 2000 + r.IntN(3000) {
			w := vocab[int(float64(len(vocab))*r.Float64()*r.Float64())]
			if r.IntN(50) == 0 {
				w = fmt.Sprintf("rare%d", r.IntN(500))
			}
			b.WriteString(w)
			if r.IntN(12) == 0 {
				b.WriteString(".\n")
			} else {
				b.WriteString(" ")
			}
		}
		p := filepath.Join(dir, fmt.Sprintf("book-%02d.txt", i))
		if err := os.WriteFile(p, []byte(b.String()), 0o644); err != nil {
			t.Fatal(err)
		}
		paths = append(paths, p)
	}
	return paths
}

// watchdog ends the run if t takes longer than d, saying why. Without it, a call that never returns
// hangs until go test's own 10 minutes.
func watchdog(t *testing.T, d time.Duration) {
	timer := time.AfterFunc(d, func() {
		panic(fmt.Sprintf("%s is still running after %v: a call into your code never returned. Does every return in RequestTask and ReportDone unlock c.mu? If they do, look for a loop that never ends", t.Name(), d))
	})
	t.Cleanup(func() { timer.Stop() })
}

func job(t *testing.T, ins []string, nReduce int, m MapFunc, r ReduceFunc) Job {
	return Job{Inputs: ins, NReduce: nReduce, Map: m, Reduce: r, Dir: outputDir(t)}
}

// outputDir makes a folder for a job's files. A worker that Run didn't wait for may still write one
// while the folder is being deleted, which t.TempDir would report as a failure, so this tries again.
func outputDir(t *testing.T) string {
	t.Helper()
	dir, err := os.MkdirTemp("", "ch37-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		for range 100 {
			if os.RemoveAll(dir) == nil {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
	})
	return dir
}

// textFile writes one input file and returns its path.
func textFile(t *testing.T, name, text string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func run(t *testing.T, j Job, workers int, timeout time.Duration) *Coordinator {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	c, err := Run(ctx, j, workers, timeout)
	if errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("the job didn't finish in 30 seconds: is a crashed worker's task handed out again after the timeout? (%v)", err)
	}
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	return c
}

func checkOutput(t *testing.T, j Job) {
	t.Helper()
	want, err := Sequential(j)
	if err != nil {
		t.Fatal(err)
	}
	got, err := ReadOutput(j.Dir, j.NReduce)
	if err != nil {
		t.Fatalf("reading the output files: %v", err)
	}
	if len(got) != len(want) {
		t.Fatalf("the output has %d keys, the sequential run %d", len(got), len(want))
	}
	for k, v := range want {
		if got[k] != v {
			t.Fatalf("key %q: the output says %q, the sequential run %q", k, got[k], v)
		}
	}
}

// --- Step 1: the coordinator --------------------------------------------------------------------

type fakeClock struct{ t time.Time }

func (f *fakeClock) now() time.Time      { return f.t }
func (f *fakeClock) add(d time.Duration) { f.t = f.t.Add(d) }

func TestCoordinatorHandsOutMapsThenReduces(t *testing.T) {
	watchdog(t, 10*time.Second)
	clock := &fakeClock{t: time.Date(2027, 10, 1, 9, 0, 0, 0, time.UTC)}
	c := NewCoordinator(Job{Inputs: []string{"a.txt", "b.txt"}, NReduce: 3}, time.Minute, clock.now)
	m0, m1 := c.RequestTask("w1"), c.RequestTask("w2")
	if m0.Kind != MapTask || m1.Kind != MapTask || m0.Number == m1.Number {
		t.Fatalf("the first two tasks: %+v and %+v, want the two map tasks", m0, m1)
	}
	if m0.Input == "" || m0.NReduce != 3 || m0.NMap != 2 || m0.Attempt != 1 {
		t.Fatalf("a map task carries its input, NMap, NReduce and its attempt: %+v", m0)
	}
	if w := c.RequestTask("w3"); w.Kind != WaitTask {
		t.Fatalf("with both maps running, a third worker got %+v, want WaitTask", w)
	}
	c.ReportDone(m0)
	if w := c.RequestTask("w3"); w.Kind != WaitTask {
		t.Fatalf("with one map still running, got %+v: no reduce task may start before every map task is done", w)
	}
	c.ReportDone(m1)
	var reduces []int
	for range 3 {
		r := c.RequestTask("w1")
		if r.Kind != ReduceTask || r.NMap != 2 || r.NReduce != 3 {
			t.Fatalf("once the maps are done: %+v, want a reduce task that knows NMap is 2 and NReduce 3", r)
		}
		reduces = append(reduces, r.Number)
	}
	sort.Ints(reduces)
	if !reflect.DeepEqual(reduces, []int{0, 1, 2}) {
		t.Fatalf("reduce tasks handed out: %v, want 0, 1 and 2 once each", reduces)
	}
	if c.Done() {
		t.Fatal("Done() is true before any reduce task is done")
	}
	for _, n := range reduces {
		c.ReportDone(Task{Kind: ReduceTask, Number: n})
	}
	if !c.Done() || c.RequestTask("w1").Kind != ExitTask {
		t.Fatal("once every reduce task is done, Done() is true and workers get ExitTask")
	}

	// No inputs: there is no map task to wait for.
	c = NewCoordinator(Job{NReduce: 1}, time.Minute, clock.now)
	r := c.RequestTask("w1")
	if r.Kind != ReduceTask || r.NMap != 0 {
		t.Fatalf("a job with no inputs: %+v, want its reduce task, which writes an empty file", r)
	}
	c.ReportDone(r)
	if got := c.RequestTask("w1"); got.Kind != ExitTask {
		t.Fatalf("a job with no inputs, once its reduce task is done: %+v, want ExitTask", got)
	}
}

func TestCoordinatorReassignsAfterTimeout(t *testing.T) {
	watchdog(t, 10*time.Second)
	clock := &fakeClock{t: time.Date(2027, 10, 1, 9, 0, 0, 0, time.UTC)}
	c := NewCoordinator(Job{Inputs: []string{"a.txt"}, NReduce: 1}, 10*time.Second, clock.now)
	first := c.RequestTask("w1")
	clock.add(9 * time.Second)
	if got := c.RequestTask("w2"); got.Kind != WaitTask {
		t.Fatalf("9 s into a 10 s lease: %+v, want WaitTask", got)
	}
	clock.add(time.Second)
	second := c.RequestTask("w2")
	if second.Kind != MapTask || second.Number != first.Number || second.Attempt != 2 {
		t.Fatalf("after the 10 s timeout: %+v, want map task %d again, as attempt 2", second, first.Number)
	}
	clock.add(9 * time.Second)
	if got := c.RequestTask("w3"); got.Kind != WaitTask {
		t.Fatalf("9 s into the second attempt's lease: %+v, want WaitTask: a task handed out again gets a new lease from then", got)
	}
	c.ReportDone(first) // the first worker was only slow: its report still counts
	if got := c.RequestTask("w3"); got.Kind != ReduceTask {
		t.Fatalf("after the slow worker reported: %+v, want the reduce task", got)
	}
	c.ReportDone(second) // and the second report changes nothing
	if maps, _ := c.Attempts(); !reflect.DeepEqual(maps, []int{2}) {
		t.Fatalf("Attempts: %v, want the map task handed out twice", maps)
	}

	// The other order: the second attempt reports first, then the late one, then repeats.
	c = NewCoordinator(Job{Inputs: []string{"a.txt"}, NReduce: 1}, 10*time.Second, clock.now)
	first = c.RequestTask("w1")
	clock.add(10 * time.Second)
	second = c.RequestTask("w2")
	c.ReportDone(second)
	c.ReportDone(first) // late, from the attempt that timed out
	if maps, _ := c.Attempts(); !reflect.DeepEqual(maps, []int{2}) {
		t.Fatalf("Attempts after a late report: %v, want [2]: a report changes no attempt count", maps)
	}
	r := c.RequestTask("w3")
	if r.Kind != ReduceTask || r.Attempt != 1 {
		t.Fatalf("got %+v, want reduce task 0 as attempt 1: a reduce task carries its attempt too", r)
	}
	c.ReportDone(first)
	if got := c.RequestTask("w4"); got.Kind != WaitTask {
		t.Fatalf("a third report of the done map task changed something: %+v, want WaitTask while the reduce runs", got)
	}
	c.ReportDone(r)
	c.ReportDone(r)
	if !c.Done() || c.RequestTask("w1").Kind != ExitTask {
		t.Fatal("a second report of the reduce task undid it")
	}

	// A reduce task has the same lease as a map task, and a late report of it counts too.
	c = NewCoordinator(Job{Inputs: []string{"a.txt"}, NReduce: 1}, 10*time.Second, clock.now)
	c.ReportDone(c.RequestTask("w1"))
	first = c.RequestTask("w1")
	for attempt := 2; attempt <= 3; attempt++ {
		clock.add(9 * time.Second)
		if got := c.RequestTask("w2"); got.Kind != WaitTask {
			t.Fatalf("9 s into the 10 s lease of a reduce task's attempt %d: %+v, want WaitTask: every attempt gets a whole lease, as a map task's does", attempt-1, got)
		}
		clock.add(time.Second)
		if got := c.RequestTask("w2"); got.Kind != ReduceTask || got.Attempt != attempt {
			t.Fatalf("10 s into the lease of a reduce task's attempt %d: %+v, want the reduce task as attempt %d", attempt-1, got, attempt)
		}
	}
	c.ReportDone(first)
	if !c.Done() {
		t.Fatal("attempt 1 of the reduce task reported late, and Done() is still false: any attempt's report counts, for a reduce task too")
	}
}

// --- Step 2: map and reduce workers -------------------------------------------------------------

func TestWordCount(t *testing.T) {
	watchdog(t, time.Minute)
	j := job(t, inputs(t, 8), 5, WordCountMap, WordCountReduce)
	run(t, j, 3, 5*time.Second)
	checkOutput(t, j)
}

func TestInvertedIndex(t *testing.T) {
	watchdog(t, time.Minute)
	j := job(t, inputs(t, 6), 4, IndexMap, IndexReduce)
	run(t, j, 4, 5*time.Second)
	checkOutput(t, j)
}

func TestOutputFilesAreSortedPartitions(t *testing.T) {
	watchdog(t, time.Minute)
	j := job(t, inputs(t, 5), 7, WordCountMap, WordCountReduce)
	run(t, j, 2, 5*time.Second)
	for r := range j.NReduce {
		data, err := os.ReadFile(filepath.Join(j.Dir, OutputName(r)))
		if err != nil {
			t.Fatal(err)
		}
		var keys []string
		for _, line := range strings.Split(strings.TrimSpace(string(data)), "\n") {
			if line == "" {
				continue
			}
			k, _, _ := strings.Cut(line, " ")
			if p := Partition(k, j.NReduce); p != r {
				t.Fatalf("%q is in %s, but Partition puts it in reduce task %d", k, OutputName(r), p)
			}
			keys = append(keys, k)
		}
		if !sort.StringsAreSorted(keys) {
			t.Fatalf("%s isn't sorted by key", OutputName(r))
		}
	}
	for m := range len(j.Inputs) {
		for r := range j.NReduce {
			if _, err := os.Stat(filepath.Join(j.Dir, IntermediateName(m, r))); err != nil {
				t.Fatalf("map task %d didn't write %s: %v", m, IntermediateName(m, r), err)
			}
		}
	}

	// One word in seven partitions: six of each map task's files are empty, and must still exist.
	one := job(t, []string{textFile(t, "one.txt", "whale")}, 7, WordCountMap, WordCountReduce)
	run(t, one, 2, 5*time.Second)
	checkOutput(t, one)
	for r := range one.NReduce {
		if _, err := os.Stat(filepath.Join(one.Dir, IntermediateName(0, r))); err != nil {
			t.Fatalf("map task 0 didn't write %s, an empty partition: write a file for every reduce task: %v", IntermediateName(0, r), err)
		}
	}

	// The map function gets each input once, by its path, with its whole contents: a file with one line
	// of a megabyte, and an empty one. Twelve reduce tasks, so mr-0-1 and mr-0-11 are two tasks' files.
	long := textFile(t, "long.txt", "one\n"+strings.Repeat("whale", 200_000)+"\nthree\n")
	calls := func(name, contents string) []KeyValue {
		return []KeyValue{{Key: name, Value: fmt.Sprintf("%d bytes;", len(contents))}}
	}
	each := job(t, []string{long, textFile(t, "empty.txt", "")}, 12, calls, func(key string, values []string) string { return strings.Join(values, "") })
	run(t, each, 2, time.Minute)
	got, err := ReadOutput(each.Dir, each.NReduce)
	if want, _ := Sequential(each); err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("a map function that emits its name and the size of its contents gave %v (%v), want %v: call job.Map once, with t.Input and everything in the file", got, err, want)
	}
}

func TestWorkersRunInParallel(t *testing.T) {
	watchdog(t, time.Minute)
	// Each task waits at its start until three of its kind have started, which only happens if the
	// coordinator hands out the second and the third while the first still runs.
	var mu sync.Mutex
	started, alone := map[TaskKind]int{}, map[TaskKind]bool{}
	three := map[TaskKind]chan struct{}{MapTask: make(chan struct{}), ReduceTask: make(chan struct{})}
	j := job(t, inputs(t, 8), 4, WordCountMap, WordCountReduce)
	j.hook = func(w string, task Task, stage string) error {
		if stage != "start" {
			return nil
		}
		mu.Lock()
		started[task.Kind]++
		if started[task.Kind] == 3 {
			close(three[task.Kind])
		}
		skip := alone[task.Kind]
		mu.Unlock()
		if skip {
			return nil
		}
		select {
		case <-three[task.Kind]:
		case <-time.After(5 * time.Second):
			mu.Lock()
			alone[task.Kind] = true
			mu.Unlock()
		}
		return nil
	}
	run(t, j, 4, time.Minute)
	checkOutput(t, j)
	mu.Lock()
	defer mu.Unlock()
	for _, kind := range []TaskKind{MapTask, ReduceTask} {
		if alone[kind] {
			t.Fatalf("a %v waited 5 seconds with 4 workers, and three never ran at once: hand out the next task while the others still run", kind)
		}
	}
}

// --- Step 2, continued: failures -----------------------------------------------------------------

func TestCrashedWorkersTasksRunAgain(t *testing.T) {
	watchdog(t, time.Minute)
	var stoppedMap, stoppedReduce atomic.Int32
	stoppedMap.Store(-1)
	stoppedReduce.Store(-1)
	j := job(t, inputs(t, 6), 3, WordCountMap, WordCountReduce)
	j.hook = func(w string, task Task, stage string) error {
		if stage != "written" {
			return nil
		}
		// The first worker to write a map task's files dies before it reports, and the first to write a
		// reduce task's fails, as on a passing disk error. That's two of the three, whichever they are.
		if task.Kind == MapTask && stoppedMap.CompareAndSwap(-1, int32(task.Number)) {
			return errCrash
		}
		if task.Kind == ReduceTask && stoppedReduce.CompareAndSwap(-1, int32(task.Number)) {
			return errors.New("a passing disk error")
		}
		return nil
	}
	start := time.Now()
	c := run(t, j, 3, 200*time.Millisecond)
	if took := time.Since(start); took < 200*time.Millisecond {
		t.Fatalf("finished in %v: a crashed task should wait out its 200 ms timeout before it runs again", took)
	}
	checkOutput(t, j)
	maps, reduces := c.Attempts()
	m, r := int(stoppedMap.Load()), int(stoppedReduce.Load())
	// Each crashed task ran again. Others ran at least once; a slow machine can time one out too.
	if maps[m] < 2 || reduces[r] < 2 {
		t.Fatalf("attempts: maps %v, reduces %v; map task %d and reduce task %d crashed, and must run again", maps, reduces, m, r)
	}
	for _, a := range append(append([]int{}, maps...), reduces...) {
		if a < 1 {
			t.Fatalf("attempts: maps %v, reduces %v; every task runs at least once", maps, reduces)
		}
	}

	// A map task whose files can't be written mustn't report done: the worker stops with an error, and
	// the task stays leased.
	j2 := job(t, inputs(t, 1), 2, WordCountMap, WordCountReduce)
	blockFile(t, j2, IntermediateName(0, 0))
	c2 := NewCoordinator(j2, time.Minute, time.Now)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := Worker(ctx, c2, "w9", j2); err == nil {
		t.Fatal("map task 0 couldn't write mr-0-0, yet the worker returned no error")
	}
	if got := c2.RequestTask("w8"); got.Kind != WaitTask {
		t.Fatalf("after a failed write, the next worker got %+v, want WaitTask: a map task whose files weren't written mustn't report done", got)
	}
	checkErrorsAreReturned(t)
}

// blockFile puts a folder that isn't empty where a file should go, so renaming a file to it fails.
func blockFile(t *testing.T, j Job, name string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Join(j.Dir, name, "blocker"), 0o755); err != nil {
		t.Fatal(err)
	}
}

// checkErrorsAreReturned makes every read and write of a task fail, one at a time. A task that hides
// one is reported done, and the job's answer is wrong without a word.
func checkErrorsAreReturned(t *testing.T) {
	t.Helper()
	in := textFile(t, "in.txt", "whale sea whale")
	mapTask := Task{Kind: MapTask, Input: in, NMap: 1, NReduce: 2}
	missing := mapTask
	missing.Input = in + ".missing"
	if err := runMap(job(t, nil, 2, WordCountMap, WordCountReduce), missing); err == nil {
		t.Fatal("runMap returned no error for an input that doesn't exist: its words would be missing from the answer")
	}
	for r := range 2 {
		j := job(t, []string{in}, 2, WordCountMap, WordCountReduce)
		blockFile(t, j, IntermediateName(0, r))
		if err := runMap(j, mapTask); err == nil {
			t.Fatalf("runMap returned no error, though it couldn't write %s: return the error of every write", IntermediateName(0, r))
		}
	}

	// Two map tasks, and something wrong with the second one's file for reduce task 0.
	reduceTask := Task{Kind: ReduceTask, NMap: 2, NReduce: 2}
	for _, wrong := range []struct {
		what string
		make func(path string) error
	}{
		{"is missing", func(path string) error { return nil }},
		{"can't be read", func(path string) error { return os.Mkdir(path, 0o755) }},
		{"is cut short", func(path string) error {
			return os.WriteFile(path, []byte(`{"k":"sea","v":"1"}`+"\n"+`{"k":"wh`), 0o644)
		}},
		{"isn't JSON", func(path string) error { return os.WriteFile(path, []byte("}\n"), 0o644) }},
	} {
		j := job(t, []string{in}, 2, WordCountMap, WordCountReduce)
		if err := runMap(j, mapTask); err != nil {
			t.Fatal(err)
		}
		if err := wrong.make(filepath.Join(j.Dir, IntermediateName(1, 0))); err != nil {
			t.Fatal(err)
		}
		if err := runReduce(j, reduceTask); err == nil {
			t.Fatalf("runReduce returned no error, though map task 1's file %s: return every error from readIntermediate", wrong.what)
		}
	}
	j := job(t, []string{in}, 2, WordCountMap, WordCountReduce)
	if err := runMap(j, mapTask); err != nil {
		t.Fatal(err)
	}
	blockFile(t, j, OutputName(0))
	if err := runReduce(j, Task{Kind: ReduceTask, NMap: 1, NReduce: 2}); err == nil {
		t.Fatal("runReduce returned no error, though it couldn't write mr-out-0: return writeAtomically's error")
	}
}

func TestStragglerFinishesLate(t *testing.T) {
	watchdog(t, time.Minute)
	stalled, release, wrote := make(chan struct{}), make(chan struct{}), make(chan struct{})
	var stalledOnce, wroteOnce, releaseOnce sync.Once
	j := job(t, inputs(t, 4), 2, WordCountMap, WordCountReduce)
	j.hook = func(w string, task Task, stage string) error {
		if task.Kind != ReduceTask || task.Number != 0 || task.Attempt != 1 {
			return nil
		}
		if stage == "start" {
			stalledOnce.Do(func() { close(stalled) })
			<-release // stuck until the job is done
		} else {
			wroteOnce.Do(func() { close(wrote) })
		}
		return nil
	}
	free := func() { releaseOnce.Do(func() { close(release) }) }
	defer free()
	ended := make(chan struct{})
	go func() {
		select {
		case <-ended:
		case <-time.After(20 * time.Second):
			free() // so that a Run which waits for the straggler ends, and the check below can say so
		}
	}()
	run(t, j, 3, 150*time.Millisecond)
	close(ended)
	select {
	case <-stalled:
	default:
		t.Fatal("no worker got reduce task 0 as its attempt 1: does a reduce task carry its Attempt?")
	}
	select {
	case <-release:
		t.Fatal("Run didn't return within 20 seconds while one worker was stuck: hand its task to another worker after the timeout")
	default:
	}
	checkOutput(t, j)
	// Hold the file open, so its inode can't be freed and reused before the comparison.
	f, err := os.Open(filepath.Join(j.Dir, OutputName(0)))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	before, err := f.Stat()
	if err != nil {
		t.Fatal(err)
	}
	beforeBytes, _ := os.ReadFile(filepath.Join(j.Dir, OutputName(0)))
	free() // the straggler wakes, and writes its copy of reduce 0
	select {
	case <-wrote:
	case <-time.After(10 * time.Second):
		t.Fatal("the straggler woke up and didn't write mr-out-0 again within 10 seconds: it still has a task to finish")
	}
	after, err := os.Stat(filepath.Join(j.Dir, OutputName(0)))
	if err != nil {
		t.Fatal(err)
	}
	if os.SameFile(before, after) {
		t.Fatal("the straggler rewrote mr-out-0 in place: write a temporary file and rename it, so a reader never sees half of it")
	}
	if afterBytes, _ := os.ReadFile(filepath.Join(j.Dir, OutputName(0))); string(beforeBytes) != string(afterBytes) {
		t.Fatal("the straggler's late output changed mr-out-0")
	}
	checkOutput(t, j)
}

// A task that runs again replaces its files by rename, even while another attempt at it is halfway: a
// task that reads them sees one attempt's whole output, never a file being written.
func TestRerunReplacesFiles(t *testing.T) {
	watchdog(t, time.Minute)
	j := job(t, inputs(t, 1), 3, WordCountMap, WordCountReduce)
	mapTask := Task{Kind: MapTask, Input: j.Inputs[0], NMap: 1, NReduce: 3}
	if err := runMap(j, mapTask); err != nil {
		t.Fatal(err)
	}
	var before []os.FileInfo
	for r := range j.NReduce {
		f, err := os.Open(filepath.Join(j.Dir, IntermediateName(0, r)))
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close() // held open, so the inode isn't freed and reused
		fi, err := f.Stat()
		if err != nil {
			t.Fatal(err)
		}
		before = append(before, fi)
	}

	// Two more attempts, over and over at the same time, while this goroutine reads as a reduce task would.
	errs := make(chan error, 2)
	for range 2 {
		go func() {
			for range 15 {
				if err := runMap(j, mapTask); err != nil {
					errs <- err
					return
				}
			}
			errs <- nil
		}()
	}
	for running := 2; running > 0; {
		select {
		case err := <-errs:
			if err != nil {
				t.Fatalf("two attempts at map task 0 ran at once, and one failed: %v. Give each attempt a temporary file of its own, as writeAtomically does", err)
			}
			running--
		default:
		}
		for r := range j.NReduce {
			data, err := os.ReadFile(filepath.Join(j.Dir, IntermediateName(0, r)))
			if err != nil || int64(len(data)) != before[r].Size() {
				t.Fatalf("while map task 0 ran again, %s held %d bytes of %d (%v): write a temporary file and rename it over the old one", IntermediateName(0, r), len(data), before[r].Size(), err)
			}
		}
	}
	for r, fi := range before {
		now, err := os.Stat(filepath.Join(j.Dir, IntermediateName(0, r)))
		if err != nil {
			t.Fatal(err)
		}
		if os.SameFile(fi, now) {
			t.Fatalf("%s was rewritten in place by the task's second attempt: write a temporary file and rename it", IntermediateName(0, r))
		}
	}

	// The same for a reduce task: one attempt is stopped inside the reduce function while another runs
	// from start to end.
	reduceTask := Task{Kind: ReduceTask, NMap: 1, NReduce: 3}
	halfway, resume := make(chan struct{}), make(chan struct{})
	var calls atomic.Int32
	stopping := j
	stopping.Reduce = func(key string, values []string) string {
		if calls.Add(1) == 2 {
			close(halfway)
			<-resume
		}
		return j.Reduce(key, values)
	}
	whole := func(when string) {
		t.Helper()
		data, err := os.ReadFile(filepath.Join(j.Dir, OutputName(0)))
		want, wantErr := Sequential(j)
		if err != nil || wantErr != nil {
			t.Fatal(err, wantErr)
		}
		lines := strings.Count(string(data), "\n")
		for key := range want {
			if Partition(key, j.NReduce) == 0 {
				lines--
			}
		}
		if lines != 0 {
			t.Fatalf("%s, mr-out-0 is %d lines off: write a temporary file of your own and rename it over the old one", when, lines)
		}
	}
	if err := runReduce(j, reduceTask); err != nil {
		t.Fatal(err)
	}
	go func() { errs <- runReduce(stopping, reduceTask) }()
	select {
	case <-halfway:
	case err := <-errs:
		t.Fatalf("runReduce returned %v without calling the reduce function twice", err)
	}
	whole("while a second attempt is halfway")
	if err := runReduce(j, reduceTask); err != nil {
		t.Fatalf("an attempt at reduce task 0, while another was halfway: %v", err)
	}
	whole("after an attempt that passed another one")
	close(resume)
	if err := <-errs; err != nil {
		t.Fatalf("an attempt at reduce task 0, which another one had passed: %v. Give each attempt a temporary file of its own, as writeAtomically does", err)
	}
	whole("after both attempts")
}
