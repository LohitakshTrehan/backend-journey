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

// Worker asks the coordinator for tasks and runs them until the job is finished, the context is
// canceled, or a task fails. It looks at the context between tasks, never in the middle of one.
func Worker(ctx context.Context, c *Coordinator, id string, job Job) error {
	reached := func(t Task, stage string) error {
		if job.hook == nil {
			return nil
		}
		return job.hook(id, t, stage)
	}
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
		if err := reached(t, "start"); err != nil {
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
		if err := reached(t, "written"); err != nil {
			return err
		}
		c.ReportDone(t)
	}
}

// runMap reads the task's input, runs the map function, and writes one intermediate file per reduce
// task, mr-<m>-<r>: one JSON pair per line, each pair in the file its key's partition names. Each
// file is written atomically, so a crash leaves no half-written file under a final name. It returns
// every error, of the read or of any write: the worker reports the task done only when there is none.
//
// TODO (Step 2): use Partition, IntermediateName and writeAtomically. Call job.Map once, with t.Input
// and the file's whole contents.
func runMap(job Job, t Task) error {
	return errNotWritten
}

// runReduce reads every map task's file for this reduce task, groups the values by key, runs the
// reduce function on each key in sorted order, and writes mr-out-<r> atomically: one line per key,
// the key, a space, then the value. It returns every error, as runMap does: a map task's file that's
// missing or can't be read is an error, not an empty file.
//
// TODO (Step 2): use readIntermediate, OutputName and writeAtomically.
func runReduce(job Job, t Task) error {
	return errNotWritten
}

// Run runs a job with n workers and a task timeout, and returns as soon as every reduce task is done.
//
// A worker that crashes or fails stops. The others carry on, and pick up its task after the timeout.
// So Run returns the workers' errors only when the job didn't finish: if it did, another worker redid
// each failed task, and the output is whole (Attempts says which tasks ran more than once).
//
// Run doesn't wait for a worker still busy with a task that another one has redone. Canceling the
// context stops it once that task ends. It may write its files after Run has returned: the same bytes,
// put in place by a rename, so whoever reads the output sees no difference.
func Run(ctx context.Context, job Job, n int, timeout time.Duration) (*Coordinator, error) {
	if job.NReduce < 1 {
		return nil, fmt.Errorf("NReduce is %d: a job needs at least one reduce task", job.NReduce)
	}
	if err := os.MkdirAll(job.Dir, 0o755); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	c := NewCoordinator(job, timeout, time.Now)
	errs := make(chan error, n) // room for every worker, so one that Run doesn't wait for can still end
	for i := range n {
		go func() { errs <- Worker(ctx, c, fmt.Sprintf("w%d", i), job) }()
	}
	// The worker that reports the last task ends right after it, so a worker ending is the moment to
	// look at whether the job is done.
	var failures []error
	for stopped := 0; stopped < n && ctx.Err() == nil && !c.Done(); {
		select {
		case err := <-errs:
			stopped++
			if err != nil && !errors.Is(err, errCrash) {
				failures = append(failures, err)
			}
		case <-ctx.Done():
		}
	}
	if c.Done() {
		return c, nil
	}
	if ctx.Err() != nil {
		return c, errors.Join(append(failures, fmt.Errorf("stopped before the job finished: %w", ctx.Err()))...)
	}
	return c, errors.Join(append(failures, errors.New("every worker stopped before the job finished"))...)
}
