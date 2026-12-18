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

func job(t *testing.T, ins []string, nReduce int, m MapFunc, r ReduceFunc) Job {
	return Job{Inputs: ins, NReduce: nReduce, Map: m, Reduce: r, Dir: t.TempDir()}
}

// hook installs a test hook for one test, and puts the default back afterwards.
func hook(t *testing.T, h func(worker string, task Task, stage string) error) {
	t.Helper()
	old := testHook
	testHook = h
	t.Cleanup(func() { testHook = old })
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
func kinds(ts ...Task) (out []TaskKind) {
	for _, t := range ts {
		out = append(out, t.Kind)
	}
	return out
}

func TestCoordinatorHandsOutMapsThenReduces(t *testing.T) {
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
		if r.Kind != ReduceTask || r.NMap != 2 {
			t.Fatalf("once the maps are done: %+v, want a reduce task that knows NMap is 2", r)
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
}

func TestCoordinatorReassignsAfterTimeout(t *testing.T) {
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
}

// --- Step 2: map and reduce workers -------------------------------------------------------------

func TestWordCount(t *testing.T) {
	j := job(t, inputs(t, 8), 5, WordCountMap, WordCountReduce)
	run(t, j, 3, 5*time.Second)
	checkOutput(t, j)
}

func TestInvertedIndex(t *testing.T) {
	j := job(t, inputs(t, 6), 4, IndexMap, IndexReduce)
	run(t, j, 4, 5*time.Second)
	checkOutput(t, j)
}

func TestOutputFilesAreSortedPartitions(t *testing.T) {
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
	in := filepath.Join(t.TempDir(), "one.txt")
	if err := os.WriteFile(in, []byte("whale"), 0o644); err != nil {
		t.Fatal(err)
	}
	one := job(t, []string{in}, 7, WordCountMap, WordCountReduce)
	run(t, one, 2, 5*time.Second)
	checkOutput(t, one)
	for r := range one.NReduce {
		if _, err := os.Stat(filepath.Join(one.Dir, IntermediateName(0, r))); err != nil {
			t.Fatalf("map task 0 didn't write %s, an empty partition: write a file for every reduce task: %v", IntermediateName(0, r), err)
		}
	}
}

func TestWorkersRunInParallel(t *testing.T) {
	var running, most atomic.Int32
	hook(t, func(w string, task Task, stage string) error {
		if stage == "start" {
			n := running.Add(1)
			for {
				m := most.Load()
				if n <= m || most.CompareAndSwap(m, n) {
					break
				}
			}
			time.Sleep(30 * time.Millisecond)
			running.Add(-1)
		}
		return nil
	})
	j := job(t, inputs(t, 8), 4, WordCountMap, WordCountReduce)
	run(t, j, 4, 5*time.Second)
	checkOutput(t, j)
	if most.Load() < 3 {
		t.Fatalf("at most %d tasks ran at once with 4 workers: the coordinator must let them work in parallel", most.Load())
	}
}

// --- Step 2, continued: failures -----------------------------------------------------------------

func TestCrashedWorkersTasksRunAgain(t *testing.T) {
	var crashed sync.Map
	var crashedMap, crashedReduce atomic.Int32
	crashedMap.Store(-1)
	crashedReduce.Store(-1)
	hook(t, func(w string, task Task, stage string) error {
		// w0 dies on its first map task and w1 on its first reduce task, before they report.
		if stage == "written" && ((w == "w0" && task.Kind == MapTask) || (w == "w1" && task.Kind == ReduceTask)) {
			if _, already := crashed.LoadOrStore(w, true); !already {
				if task.Kind == MapTask {
					crashedMap.Store(int32(task.Number))
				} else {
					crashedReduce.Store(int32(task.Number))
				}
				return errCrash
			}
		}
		return nil
	})
	j := job(t, inputs(t, 6), 3, WordCountMap, WordCountReduce)
	start := time.Now()
	c := run(t, j, 3, 200*time.Millisecond)
	checkOutput(t, j)
	maps, reduces := c.Attempts()
	m, r := int(crashedMap.Load()), int(crashedReduce.Load())
	if m < 0 || r < 0 {
		t.Fatalf("w0 got no map task or w1 no reduce task (crashed map %d, reduce %d)", m, r)
	}
	// Each crashed task ran again. Others ran at least once; a slow machine can time one out too.
	if maps[m] < 2 || reduces[r] < 2 {
		t.Fatalf("attempts: maps %v, reduces %v; map task %d and reduce task %d crashed, and must run again", maps, reduces, m, r)
	}
	for _, a := range append(append([]int{}, maps...), reduces...) {
		if a < 1 {
			t.Fatalf("attempts: maps %v, reduces %v; every task runs at least once", maps, reduces)
		}
	}

	// A map task whose files can't be written mustn't report done. A directory where its first
	// file goes makes the rename fail: the worker stops with an error, and the task stays leased.
	j2 := job(t, inputs(t, 1), 2, WordCountMap, WordCountReduce)
	if err := os.MkdirAll(filepath.Join(j2.Dir, IntermediateName(0, 0), "blocker"), 0o755); err != nil {
		t.Fatal(err)
	}
	c2 := NewCoordinator(j2, time.Minute, time.Now)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := Worker(ctx, c2, "w9", j2); err == nil {
		t.Fatal("map task 0 couldn't write mr-0-0, yet the worker returned no error")
	}
	if got := c2.RequestTask("w8"); got.Kind != WaitTask {
		t.Fatalf("after a failed write, the next worker got %+v, want WaitTask: a map task whose files weren't written mustn't report done", got)
	}
	if took := time.Since(start); took < 200*time.Millisecond {
		t.Fatalf("finished in %v: a crashed task should wait out its 200 ms timeout before it runs again", took)
	}
}

func TestStragglerFinishesLate(t *testing.T) {
	var slowOnce sync.Once
	stalled := make(chan struct{})
	release := make(chan struct{})
	hook(t, func(w string, task Task, stage string) error {
		if stage == "start" && task.Kind == ReduceTask && task.Number == 0 && task.Attempt == 1 {
			slow := false
			slowOnce.Do(func() { slow = true })
			if slow {
				close(stalled)
				<-release // this worker is stuck until the job is done
			}
		}
		return nil
	})
	j := job(t, inputs(t, 4), 2, WordCountMap, WordCountReduce)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	c := NewCoordinator(j, 150*time.Millisecond, time.Now)
	if err := os.MkdirAll(j.Dir, 0o755); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for i := range 3 {
		wg.Go(func() { Worker(ctx, c, fmt.Sprintf("w%d", i), j) })
	}
	released := false
	defer func() {
		if !released {
			close(release)
		}
		cancel()
		wg.Wait()
	}()
	select {
	case <-stalled:
	case <-time.After(10 * time.Second):
		t.Fatal("no worker got reduce task 0 as its attempt 1: does a reduce task carry its Attempt?")
	}
	deadline := time.Now().Add(10 * time.Second)
	for !c.Done() {
		if time.Now().After(deadline) {
			t.Fatal("the job didn't finish within 10 seconds while one worker was stuck: hand its task to another worker after the timeout")
		}
		time.Sleep(5 * time.Millisecond)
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
	close(release) // the straggler wakes, writes its copy of reduce 0 and reports
	released = true
	wg.Wait()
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

// A map task that runs again replaces its files by rename: a reduce task reading them sees one
// attempt's whole output, never a file being rewritten in place.
func TestRerunReplacesFiles(t *testing.T) {
	var mu sync.Mutex
	before := map[string]os.FileInfo{}
	var open []*os.File
	defer func() {
		for _, f := range open {
			f.Close()
		}
	}()
	var j Job
	hook(t, func(w string, task Task, stage string) error {
		if stage != "written" || task.Kind != MapTask || task.Attempt != 1 || w != "w0" {
			return nil
		}
		mu.Lock()
		defer mu.Unlock()
		if len(before) > 0 {
			return nil
		}
		for r := range task.NReduce {
			f, err := os.Open(filepath.Join(j.Dir, IntermediateName(task.Number, r)))
			if err != nil {
				return err
			}
			open = append(open, f) // held open, so the inode isn't freed and reused
			fi, err := f.Stat()
			if err != nil {
				return err
			}
			before[IntermediateName(task.Number, r)] = fi
		}
		return errCrash // w0 dies before it reports, so the task runs again
	})
	j = job(t, inputs(t, 4), 3, WordCountMap, WordCountReduce)
	run(t, j, 3, 200*time.Millisecond)
	checkOutput(t, j)
	if len(before) == 0 {
		t.Fatal("w0 got no map task")
	}
	for name, fi := range before {
		now, err := os.Stat(filepath.Join(j.Dir, name))
		if err != nil {
			t.Fatal(err)
		}
		if os.SameFile(fi, now) {
			t.Fatalf("%s was rewritten in place by the task's second attempt: write a temporary file and rename it", name)
		}
	}
}
