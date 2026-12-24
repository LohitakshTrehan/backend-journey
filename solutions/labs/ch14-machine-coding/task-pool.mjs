// Runs async tasks with at most `concurrency` of them in flight: a semaphore for promises.
export function createTaskPool({ concurrency } = {}) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new RangeError('concurrency must be a whole number, 1 or more');
  let running = 0;
  const waiting = []; // { start, reject, signal, onAbort }, oldest first
  let idleWaiters = [];

  function settleIdle() {
    if (running === 0 && waiting.length === 0) {
      for (const resolve of idleWaiters) resolve();
      idleWaiters = [];
    }
  }

  function startNext() {
    while (running < concurrency && waiting.length > 0) {
      const job = waiting.shift();
      job.signal?.removeEventListener('abort', job.onAbort);
      job.start();
    }
    settleIdle();
  }

  function run(task, { signal } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const job = {
        signal,
        start() {
          running++; // counted before anything can await, so no other start can slip in
          let result;
          try {
            result = Promise.resolve(task(signal));
          } catch (err) {
            result = Promise.reject(err); // a task that throws before returning a promise
          }
          const finish = (settle) => (outcome) => {
            running--; // free the slot first, so pool.running is right when run()'s caller resumes
            settle(outcome); // before startNext, so run()'s handlers are queued ahead of onIdle()'s
            startNext();
          };
          result.then(finish(resolve), finish(reject));
        },
        onAbort() {
          const i = waiting.indexOf(job);
          if (i !== -1) waiting.splice(i, 1);
          reject(signal.reason);
          settleIdle();
        },
      };
      signal?.addEventListener('abort', job.onAbort, { once: true });
      waiting.push(job);
      startNext();
    });
  }

  return {
    run,
    get running() { return running; },
    get waiting() { return waiting.length; },
    onIdle() {
      if (running === 0 && waiting.length === 0) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },
  };
}
