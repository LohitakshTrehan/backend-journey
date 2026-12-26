// Choosing the next token (Chapter 40). A model's last layer gives one score, a logit, per token in
// its vocabulary. Sampling turns those scores into one choice. The order here is llama.cpp's default,
// the engine under Ollama: top-k, then top-p, then temperature, then a random draw.

// Turns logits into probabilities that sum to 1: e^(logit / temperature), each divided by the total.
// Subtracting the largest logit first changes nothing in the result, and keeps e^x from overflowing.
// A logit of -Infinity gets probability 0. A temperature that isn't above 0 is a RangeError. A real
// vocabulary has up to 262,144 logits, more than Math.max(...logits) can take as arguments: find the
// largest with a loop.
export function softmax(logits, temperature = 1) {
  if (!(temperature > 0)) throw new RangeError('temperature must be above 0: use argmax for 0');
  let max = -Infinity;
  for (const x of logits) if (x > max) max = x;
  const exps = logits.map((x) => Math.exp((x - max) / temperature));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / total);
}

// The index of the largest logit; the first one if several tie.
export function argmax(logits) {
  let best = 0;
  for (let i = 1; i < logits.length; i++) if (logits[i] > logits[best]) best = i;
  return best;
}

// Keeps the k largest logits and sets the rest to -Infinity. Ties at the edge go to the lower index.
// k of 0, or k at least the vocabulary's size, keeps everything.
export function topK(logits, k) {
  if (k <= 0 || k >= logits.length) return [...logits];
  const keep = new Set(logits.map((x, i) => i).sort((a, b) => logits[b] - logits[a] || a - b).slice(0, k));
  return logits.map((x, i) => (keep.has(i) ? x : -Infinity));
}

// Keeps the smallest set of the most likely tokens whose probabilities, at temperature 1, add up to at
// least p, and sets the rest to -Infinity. The most likely token is always kept. Ties go to the lower
// index. p of 1 keeps everything.
export function topP(logits, p) {
  if (p >= 1) return [...logits];
  const probs = softmax(logits);
  const order = probs.map((x, i) => i).sort((a, b) => probs[b] - probs[a] || a - b);
  const keep = new Set();
  let total = 0;
  for (const i of order) {
    if (probs[i] === 0) break;
    keep.add(i);
    total += probs[i];
    if (total >= p) break;
  }
  return logits.map((x, i) => (keep.has(i) ? x : -Infinity));
}

// Picks a token index from logits. Temperature 0 means greedy: the argmax, and no draw. Otherwise:
// top-k, then top-p, then softmax at the temperature, then one draw from random(), a number in [0, 1):
// walk the tokens in index order, adding up probabilities, and take the first token whose running
// total passes the draw. Rounding can leave the whole total a hair below the draw: then take the last
// token that was kept.
export function sample(logits, { temperature = 1, topK: k = 0, topP: p = 1, random = Math.random } = {}) {
  if (temperature === 0) return argmax(logits);
  const probs = softmax(topP(topK(logits, k), p), temperature);
  const r = random();
  let total = 0;
  for (let i = 0; i < probs.length; i++) {
    total += probs[i];
    if (r < total) return i;
  }
  for (let i = probs.length - 1; i >= 0; i--) if (probs[i] > 0) return i;
  return argmax(logits);
}

// A seeded random source (mulberry32): the same seed gives the same numbers, in [0, 1), on every run.
// That's what a model's `seed` option does: with it, the same prompt and settings choose the same
// tokens again, on the same software and hardware.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
