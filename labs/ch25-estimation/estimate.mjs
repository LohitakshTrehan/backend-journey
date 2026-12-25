// Back-of-the-envelope estimates: requests, storage, bandwidth, cache and servers, from a few inputs.
// Every function returns a plain number (or, for maxThroughput, an object), in seconds and bytes.
// Replace each TODO. Run `node --test` in this folder to check your work.

export const SECONDS_PER_DAY = 86_400;
export const DAYS_PER_YEAR = 365;

// The average rate of something that happens perDay times a day.
export function perSecond(perDay) {
  throw new Error('TODO: perSecond');
}

// The rate at the busiest time: the average times how much busier the peak is.
export function peakPerSecond(perDay, peakFactor) {
  throw new Error('TODO: peakPerSecond');
}

// The bytes stored after `years`, with every byte kept on `replication` machines.
export function storageBytes({ itemsPerDay, bytesPerItem, years, replication = 1 }) {
  throw new Error('TODO: storageBytes');
}

// Bytes a second sent back to clients.
export function bandwidth(requestsPerSecond, bytesPerResponse) {
  throw new Error('TODO: bandwidth');
}

// A cache big enough for the day's hot reads: by the 80/20 rule, a fifth of what's read each day.
export function cacheBytes({ readsPerDay, bytesPerRead, hotFraction = 0.2 }) {
  throw new Error('TODO: cacheBytes');
}

// Little's law: requests in progress at once = arrival rate × time each one takes. It's an average, so
// don't round it.
export function inFlight(requestsPerSecond, latencySeconds) {
  throw new Error('TODO: inFlight');
}

// The utilization law: a resource with `units` workers (cores, connections) that each request uses for
// demandSeconds can serve at most units / demandSeconds requests a second. The lowest one is the ceiling.
// Return { perSecond, bottleneck }, where bottleneck is that resource's name. Throw a RangeError for an
// empty list, or for a resource whose units or demandSeconds isn't above 0.
export function maxThroughput(resources) {
  throw new Error('TODO: maxThroughput');
}

// Servers for the peak, each run at targetUtilization of what it can do, plus spares for failures and deploys.
// Round up: 10.2 servers' worth of work needs 11. But first round to 12 significant digits, with
// Number(x.toPrecision(12)): 0.7 has no exact binary form, so 245 / (350 * 0.7) is 1.0000000000000002.
// Throw a RangeError unless targetUtilization is above 0 and at most 1: someone who writes 70 for 70%
// would get 2 servers instead of 12.
export function serversNeeded({ peakPerSecond, perServerPerSecond, targetUtilization = 0.7, spares = 1 }) {
  throw new Error('TODO: serversNeeded');
}

// What each unit multiplies by. KB, MB and the rest are powers of 1,000; KiB, MiB and the rest, powers of 1,024.
const SCALE = { '': 1, k: 1e3, m: 1e6, g: 1e9, t: 1e12, p: 1e15, ki: 2 ** 10, mi: 2 ** 20, gi: 2 ** 30, ti: 2 ** 40, pi: 2 ** 50 };

// "219 TB" -> 219e12, "320 GiB" -> 320 * 2^30, "1.2K/s" -> 1200, "7,638" -> 7638.
// Commas stand only between groups of three digits: "1,5 TB" is an error, because it may mean 1.5 TB.
// Throw an Error that quotes the text when it isn't a number with an optional unit, or when its unit
// ends in a lowercase b, which means bits: 10 Mb/s is 1.25 MB/s, not 10.
export function parseQuantity(text) {
  throw new Error('TODO: parseQuantity');
}

// 219e12 -> "219 TB", 55.6e6 -> "55.6 MB": powers of 1,000, three significant digits.
// Number(x.toPrecision(3)) rounds to three digits and drops trailing zeros. Pick the unit after
// rounding: 999,600 rounds to 1,000 KB, which is "1 MB".
export function formatBytes(n) {
  throw new Error('TODO: formatBytes');
}

const INPUTS = ['dailyActiveUsers', 'readsPerUser', 'writesPerUser', 'peakFactor', 'bytesPerWrite', 'bytesPerRead',
  'years', 'replication', 'hotFraction', 'perServerPerSecond', 'targetUtilization', 'spares'];

// A whole estimate for a product, from its inputs. Throw `missing input: <name>` for the first input in
// INPUTS that isn't a number. Return an object with exactly these eight results, built from the functions
// above: readsPerSecond, writesPerSecond, peakReadsPerSecond, peakWritesPerSecond, storageBytes (a write
// stores bytesPerWrite), peakEgressBytesPerSecond (peak reads × bytesPerRead), cacheBytes and servers (for
// the peak reads and writes together).
export function model(inputs) {
  throw new Error('TODO: model');
}
