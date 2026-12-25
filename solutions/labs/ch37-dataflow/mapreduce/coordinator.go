package mapreduce

import (
	"sync"
	"time"
)

// A TaskKind says what a worker should do next.
type TaskKind int

const (
	MapTask    TaskKind = iota // run map task Number on Input
	ReduceTask                 // run reduce task Number
	WaitTask                   // nothing to hand out yet: ask again soon
	ExitTask                   // the job is finished: stop
)

func (k TaskKind) String() string {
	return [...]string{"MapTask", "ReduceTask", "WaitTask", "ExitTask"}[k]
}

// A Task is one unit of work a worker asked for. Attempt counts from 1: it goes up each time the
// coordinator hands the same task out again.
type Task struct {
	Kind    TaskKind
	Number  int
	Input   string
	NMap    int
	NReduce int
	Attempt int
}

type taskStatus int

const (
	idle taskStatus = iota
	running
	done
)

type taskState struct {
	status   taskStatus
	started  time.Time // when the running attempt was handed out
	attempts int
}

// Coordinator hands out a job's tasks: every map task first, then every reduce task, since a reduce
// task needs every map task's output. A task handed out timeout ago or longer, and not reported
// done, is handed out again: its worker may have died. Safe for concurrent use.
type Coordinator struct {
	mu      sync.Mutex
	job     Job
	timeout time.Duration
	now     func() time.Time
	maps    []taskState
	reduces []taskState
}

// NewCoordinator returns a coordinator for job. now is the clock; tests pass a fake one.
func NewCoordinator(job Job, timeout time.Duration, now func() time.Time) *Coordinator {
	return &Coordinator{
		job:     job,
		timeout: timeout,
		now:     now,
		maps:    make([]taskState, len(job.Inputs)),
		reduces: make([]taskState, job.NReduce),
	}
}

// RequestTask returns the next task for a worker: an idle map task, or a map task whose attempt has
// run for the timeout or longer; once every map task is done, the same for reduce tasks; WaitTask
// when every task of the current phase is running; ExitTask once every reduce task is done. A job with
// no inputs has no map task to wait for, so its reduce tasks come first, and write empty files.
func (c *Coordinator) RequestTask(worker string) Task {
	c.mu.Lock()
	defer c.mu.Unlock()
	if t, ok := c.pick(c.maps, MapTask); ok {
		return t
	}
	if !allDone(c.maps) {
		return Task{Kind: WaitTask}
	}
	if t, ok := c.pick(c.reduces, ReduceTask); ok {
		return t
	}
	if !allDone(c.reduces) {
		return Task{Kind: WaitTask}
	}
	return Task{Kind: ExitTask}
}

// pick hands out the first task that is idle, or running for the timeout or longer.
func (c *Coordinator) pick(tasks []taskState, kind TaskKind) (Task, bool) {
	now := c.now()
	for i := range tasks {
		s := &tasks[i]
		if s.status == idle || (s.status == running && now.Sub(s.started) >= c.timeout) {
			s.status = running
			s.started = now
			s.attempts++
			t := Task{Kind: kind, Number: i, NMap: len(c.maps), NReduce: c.job.NReduce, Attempt: s.attempts}
			if kind == MapTask {
				t.Input = c.job.Inputs[i]
			}
			return t, true
		}
	}
	return Task{}, false
}

func allDone(tasks []taskState) bool {
	for _, s := range tasks {
		if s.status != done {
			return false
		}
	}
	return true
}

// ReportDone records that a task finished. Any attempt's report counts: the functions are
// deterministic and outputs are written atomically, so every attempt's files are the same. A report
// for a task that is already done changes nothing.
func (c *Coordinator) ReportDone(t Task) {
	c.mu.Lock()
	defer c.mu.Unlock()
	switch t.Kind {
	case MapTask:
		c.maps[t.Number].status = done
	case ReduceTask:
		c.reduces[t.Number].status = done
	}
}

// Done reports whether every reduce task is done.
func (c *Coordinator) Done() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return allDone(c.reduces)
}

// Attempts returns how many times each map and each reduce task was handed out.
func (c *Coordinator) Attempts() (maps, reduces []int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, s := range c.maps {
		maps = append(maps, s.attempts)
	}
	for _, s := range c.reduces {
		reduces = append(reduces, s.attempts)
	}
	return maps, reduces
}
