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
  throw new Error('serve: not written yet (Step 3)');
}
