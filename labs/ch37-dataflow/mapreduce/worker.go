package mapreduce

import (
	"context"
	"errors"
	"fmt"
	"os"
	"time"
)

// errCrash is what a worker returns when a test's hook makes it die.
var errCrash = errors.New("worker crashed")

var errNotWritten = errors.New("not written yet")

// testHook is called by the worker at each stage of a task: "start" when it gets the task, and
// "written" after it has written its output files and before it reports. Tests replace it to crash
// a worker (return errCrash) or to slow it down.
var testHook = func(worker string, t Task, stage string) error { return nil }

// Worker asks the coordinator for tasks and runs them until the job is finished, the context is
// cancelled, or it crashes.
func Worker(ctx context.Context, c *Coordinator, id string, job Job) error {
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		t := c.RequestTask(id)
		switch t.Kind {
		case ExitTask:
			return nil
		case WaitTask:
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(5 * time.Millisecond):
			}
			continue
		}
		if err := testHook(id, t, "start"); err != nil {
			return err
		}
		var err error
		if t.Kind == MapTask {
			err = runMap(job, t)
		} else {
			err = runReduce(job, t)
		}
		if err != nil {
			return fmt.Errorf("worker %s, task %v %d: %w", id, t.Kind, t.Number, err)
		}
		if err := testHook(id, t, "written"); err != nil {
			return err
		}
		c.ReportDone(t)
	}
}

// runMap reads the task's input, runs the map function, and writes one intermediate file per reduce
// task, mr-<m>-<r>: one JSON pair per line, each pair in the file its key's partition names. Each
// file is written atomically, so a crash leaves no half-written file under a final name.
//
// TODO (Step 2): use Partition, IntermediateName and writeAtomically.
func runMap(job Job, t Task) error {
	return errNotWritten
}

// runReduce reads every map task's file for this reduce task, groups the values by key, runs the
// reduce function on each key in sorted order, and writes mr-out-<r> atomically: one line per key,
// the key, a space, then the value.
//
// TODO (Step 2): use readIntermediate, OutputName and writeAtomically.
func runReduce(job Job, t Task) error {
	return errNotWritten
}

// Run runs a job with n workers and a task timeout, and returns once every reduce task is done. A
// worker that crashes stops; the others carry on, and pick up its tasks after the timeout.
func Run(ctx context.Context, job Job, n int, timeout time.Duration) (*Coordinator, error) {
	if err := os.MkdirAll(job.Dir, 0o755); err != nil {
		return nil, err
	}
	c := NewCoordinator(job, timeout, time.Now)
	errs := make(chan error, n)
	for i := range n {
		go func() { errs <- Worker(ctx, c, fmt.Sprintf("w%d", i), job) }()
	}
	var failures []error
	for range n {
		if err := <-errs; err != nil && !errors.Is(err, errCrash) {
			failures = append(failures, err)
		}
	}
	if !c.Done() {
		return c, errors.Join(append(failures, errors.New("every worker stopped before the job finished"))...)
	}
	return c, errors.Join(failures...)
}
