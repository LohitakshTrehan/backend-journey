// Runs async tasks with at most `concurrency` of them in flight: a semaphore for promises.
// Use it when you call something that can only take so much at once, such as an API with a limit
// on parallel requests, or a database pool. Build it so every test in task-pool.test.mjs passes.
//
// createTaskPool({ concurrency }) returns { run, running, waiting, onIdle }:
//   - concurrency must be a whole number, 1 or more; anything else throws a RangeError.
//   - run(task, { signal }) returns a promise of task's result. task is a function, called as
//     task(signal) once a slot is free. Tasks start in the order run() was called.
//     task may return a promise or a plain value, and it may throw before it returns anything:
//     every one of those settles run()'s promise, and frees the slot.
//   - A failing task rejects only its own run(). The others carry on.
//   - signal is an optional AbortSignal. If it's already aborted, run() rejects with signal.reason
//     at once, even when every slot is taken. If it's aborted while the task waits for a slot, the
//     task leaves the queue, never starts, and run() rejects with signal.reason. A running task gets
//     the signal, and stopping is up to the task: run() settles with what the task returns or throws.
//     Once the task has settled, run() leaves no listener on signal.
//   - running and waiting are how many tasks are in flight and how many wait for a slot.
//   - onIdle() resolves once nothing is running or waiting: at once if the pool is idle already. To
//     use the results, await the promises run() returned.
export function createTaskPool({ concurrency } = {}) {
  throw new Error('not implemented');
}
