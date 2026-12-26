// Made-up requests, and what a run of them measures (Chapter 48). Everything here is complete.

// The same seed gives the same numbers, in the same order (mulberry32, as in Chapter 40).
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

// count requests, arriving at random at perSecond on average, as independent users do. promptTokens and
// outputTokens are [least, most]. sharedTokens is how many tokens every prompt starts with, the same
// for all, as a system message is; they come on top of promptTokens, while plan.mjs counts them inside
// its promptTokens. With longEvery, every request of that number brings a prompt of longTokens instead,
// such as a pasted document.
export function makeRequests({ count, perSecond, seed = 48, promptTokens, outputTokens, sharedTokens = 0, longEvery = 0, longTokens = 0 }) {
  const random = seededRandom(seed);
  const between = ([least, most]) => least + Math.floor(random() * (most - least + 1));
  const words = (n) => Array.from({ length: n }, () => Math.floor(random() * 128_000));
  const start = words(sharedTokens);
  let arriveMs = 0;
  return Array.from({ length: count }, (_, id) => {
    arriveMs += (-Math.log(1 - random()) * 1000) / perSecond;
    const own = longEvery && id % longEvery === longEvery - 1 ? longTokens : between(promptTokens);
    return { id, arriveMs, prompt: [...start, ...words(own)], output: words(between(outputTokens)) };
  });
}

// The value a share p of the numbers is at or below (nearest rank, as in Chapter 1).
export function percentile(numbers, p) {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}

// What users and the owner of the GPU care about, from a run's served requests: tokens a second over the
// whole run; the time to the first token; and the gaps between one token and the next, which is what a
// reader sees as a smooth answer or a stuttering one.
export function summarize(served) {
  const tokens = served.reduce((n, r) => n + r.tokenMs.length, 0);
  const seconds = (Math.max(...served.map((r) => r.tokenMs.at(-1))) - Math.min(...served.map((r) => r.arriveMs))) / 1000;
  const first = served.map((r) => r.tokenMs[0] - r.arriveMs);
  const gaps = served.flatMap((r) => r.tokenMs.slice(1).map((t, i) => t - r.tokenMs[i]));
  return {
    tokensPerSecond: tokens / seconds,
    firstTokenP50: percentile(first, 0.5), firstTokenP99: percentile(first, 0.99),
    gapP50: percentile(gaps, 0.5), gapP99: percentile(gaps, 0.99), gapMax: percentile(gaps, 1),
  };
}
