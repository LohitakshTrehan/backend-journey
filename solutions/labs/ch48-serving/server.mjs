// A model server with continuous batching (Chapter 48): it decides again before every pass who runs.
import { passMs } from './gpu.mjs';
import { unlimitedCache } from './cache.mjs';

// Serves requests (sorted by arriveMs, as in fixed.mjs) on simulated time. Before each pass:
//
// 1. Every running request that has read its whole prompt will write a token, so the last token it wrote
//    needs room in the cache: cache.append(id, token). When there's no room, pause the request admitted
//    last, and try again. Stop when there is room, or when the request you just paused is the one that
//    asked.
// 2. Waiting requests that have arrived are admitted, oldest first, up to maxRunning at once:
//    cache.admit(id, tokens), which returns how many of its tokens the cache already holds, or null when
//    it doesn't fit. The first one that doesn't fit stops it: nobody overtakes.
// 3. The requests that write take one token each, all of them, always. What is left of passTokens goes
//    to reading prompts, in the order admitted, a part of a prompt when the whole doesn't fit. A
//    request whose prompt is read to the end writes its next token in the same pass.
//
// After the pass: cache.commit(id, count) for each request in it, with how many of its tokens the cache
// now holds; its tokens get the time the pass ended; and a request that has written all its output
// leaves (cache.release).
//
// A paused request gives up its cache (cache.release) and goes back to the front of the queue. When it's
// admitted again, it reads its prompt and every token it had written, as if they were one prompt, and
// goes on from there. When the oldest one doesn't fit with nobody else running, it never will: that's a
// RangeError, `request 8 needs more cache than the GPU has`, with its id.
//
// The pass's cost is passMs, with `cached` the tokens its requests had in the cache before it. When
// nothing is running and nothing has arrived, the clock jumps to the next arrival.
//
// Returns { served, passes, paused }: served and passes as in fixed.mjs, where a pass's `running` counts
// the requests it worked on; and how many times a request was paused.
export function serve(requests, { gpu, model, maxRunning = 256, cache = unlimitedCache(), passTokens = Infinity }) {
  const served = requests.map(({ id, arriveMs }) => ({ id, arriveMs, tokenMs: [] }));
  const passes = [];
  const queue = requests.map((r, i) => ({ ...r, out: served[i].tokenMs, tokens: [...r.prompt], read: 0 }));
  const running = [];
  let clock = 0;
  let paused = 0;

  while (queue.length || running.length) {
    if (!running.length) clock = Math.max(clock, queue[0].arriveMs);

    for (let i = 0; i < running.length; i++) {
      const r = running[i];
      if (r.read < r.tokens.length) continue; // still reading its prompt
      const last = r.output[r.out.length - 1];
      while (running.includes(r) && !cache.append(r.id, last)) {
        const victim = running.pop();
        cache.release(victim.id);
        victim.tokens = [...victim.prompt, ...victim.output.slice(0, victim.out.length)];
        queue.unshift(victim);
        paused++;
      }
      if (running.includes(r)) r.tokens.push(last);
    }
    while (queue.length && queue[0].arriveMs <= clock && running.length < maxRunning) {
      const hit = cache.admit(queue[0].id, queue[0].tokens);
      if (hit === null) break;
      running.push(Object.assign(queue.shift(), { read: hit }));
    }
    if (!running.length) throw new RangeError(`request ${queue[0].id} needs more cache than the GPU has`);

    // A writing request has exactly one token left to read: the last one it wrote.
    const writing = running.filter((r) => r.out.length && r.tokens.length - r.read === 1);
    let budget = passTokens - writing.length;
    const parts = new Map(writing.map((r) => [r, 1]));
    for (const r of running) {
      if (parts.has(r)) continue;
      const part = Math.min(budget, r.tokens.length - r.read);
      if (part <= 0) break;
      parts.set(r, part);
      budget -= part;
    }

    let tokens = 0;
    let cached = 0;
    for (const [r, part] of parts) {
      tokens += part;
      cached += r.read;
    }
    const ms = passMs(gpu, model, { tokens, cached });
    passes.push({ startMs: clock, ms, tokens, running: parts.size });
    clock += ms;
    for (const [r, part] of parts) {
      r.read += part;
      cache.commit(r.id, r.read);
      if (r.read < r.tokens.length) continue;
      r.out.push(clock);
      if (r.out.length === r.output.length) {
        cache.release(r.id);
        running.splice(running.indexOf(r), 1);
      }
    }
  }
  return { served, passes, paused };
}
