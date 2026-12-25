// A model server that runs fixed batches (Chapter 48).
import { passMs } from './gpu.mjs';

// Serves requests in batches of up to `size`, on simulated time. requests is sorted by arriveMs; each is
// { id, arriveMs, prompt, output }, where prompt and output are arrays of tokens. When the GPU is free,
// it takes the requests that have arrived, oldest first, up to `size`; it doesn't wait for more. When
// none has arrived, the clock jumps to the next arrival.
//
// A batch's first pass reads every prompt in it, and writes each request's first token. Each later pass
// writes one token for every request in the batch that isn't finished. Nobody joins until the whole
// batch is done.
//
// A pass costs passMs(gpu, model, { tokens, cached }). In the first pass, tokens is every prompt token
// and cached is 0. In a later one, tokens is the number of unfinished requests, and cached is what they
// have in the cache: a prompt, and every token written so far but the last, which this pass reads.
//
// Returns { served, passes }: served has { id, arriveMs, tokenMs } per request, in the order given, where
// tokenMs holds the time each of its tokens was ready; passes has { startMs, ms, tokens, running }, where
// running is how many requests the pass wrote a token for.
export function serveFixed(requests, { gpu, model, size }) {
  const served = requests.map(({ id, arriveMs }) => ({ id, arriveMs, tokenMs: [] }));
  const passes = [];
  let clock = 0;
  let next = 0;
  while (next < requests.length) {
    clock = Math.max(clock, requests[next].arriveMs);
    const batch = [];
    while (next < requests.length && batch.length < size && requests[next].arriveMs <= clock) batch.push(next++);
    for (let pass = 0; ; pass++) {
      const running = batch.filter((i) => served[i].tokenMs.length < requests[i].output.length);
      if (running.length === 0) break;
      const sum = (f) => running.reduce((total, i) => total + f(requests[i]), 0);
      const tokens = pass === 0 ? sum((r) => r.prompt.length) : running.length;
      const cached = pass === 0 ? 0 : sum((r) => r.prompt.length + pass - 1);
      const ms = passMs(gpu, model, { tokens, cached });
      passes.push({ startMs: clock, ms, tokens, running: running.length });
      clock += ms;
      for (const i of running) served[i].tokenMs.push(clock);
    }
  }
  return { served, passes };
}
