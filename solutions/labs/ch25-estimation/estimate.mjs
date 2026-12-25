// Back-of-the-envelope estimates: requests, storage, bandwidth, cache and servers, from a few inputs.
// Every function returns a plain number (or, for maxThroughput, an object), in seconds and bytes.

export const SECONDS_PER_DAY = 86_400;
export const DAYS_PER_YEAR = 365;

// The average rate of something that happens perDay times a day.
export function perSecond(perDay) {
  return perDay / SECONDS_PER_DAY;
}

// The rate at the busiest time: the average times how much busier the peak is.
export function peakPerSecond(perDay, peakFactor) {
  return perSecond(perDay) * peakFactor;
}

// The bytes stored after `years`, with every byte kept on `replication` machines.
export function storageBytes({ itemsPerDay, bytesPerItem, years, replication = 1 }) {
  return itemsPerDay * DAYS_PER_YEAR * years * bytesPerItem * replication;
}

// Bytes a second sent back to clients.
export function bandwidth(requestsPerSecond, bytesPerResponse) {
  return requestsPerSecond * bytesPerResponse;
}

// A cache big enough for the day's hot reads: by the 80/20 rule, a fifth of what's read each day.
export function cacheBytes({ readsPerDay, bytesPerRead, hotFraction = 0.2 }) {
  return readsPerDay * bytesPerRead * hotFraction;
}

// Little's law: requests in progress at once = arrival rate × time each one takes. It's an average, so
// don't round it.
export function inFlight(requestsPerSecond, latencySeconds) {
  return requestsPerSecond * latencySeconds;
}

// The utilization law: a resource with `units` workers (cores, connections) that each request uses for
// demandSeconds can serve at most units / demandSeconds requests a second. The lowest one is the ceiling.
export function maxThroughput(resources) {
  let lowest = null;
  for (const { name, units, demandSeconds } of resources) {
    if (!(units > 0) || !(demandSeconds > 0)) throw new RangeError(`${name} needs units and demandSeconds above 0`);
    const perSecond = units / demandSeconds;
    if (lowest === null || perSecond < lowest.perSecond) lowest = { perSecond, bottleneck: name };
  }
  if (lowest === null) throw new RangeError('maxThroughput needs at least one resource');
  return lowest;
}

// Servers for the peak, each run at targetUtilization of what it can do, plus spares for failures and deploys.
// targetUtilization is a share, above 0 and at most 1: 70 for 70% would ask for 2 servers instead of 12.
export function serversNeeded({ peakPerSecond, perServerPerSecond, targetUtilization = 0.7, spares = 1 }) {
  if (!(targetUtilization > 0 && targetUtilization <= 1)) {
    throw new RangeError(`targetUtilization must be above 0 and at most 1, not ${targetUtilization}`);
  }
  const servers = peakPerSecond / (perServerPerSecond * targetUtilization);
  return Math.ceil(Number(servers.toPrecision(12))) + spares;
}

const SCALE = { '': 1, k: 1e3, m: 1e6, g: 1e9, t: 1e12, p: 1e15, ki: 2 ** 10, mi: 2 ** 20, gi: 2 ** 30, ti: 2 ** 40, pi: 2 ** 50 };

// "219 TB" -> 219e12, "320 GiB" -> 320 * 2^30, "1.2K/s" -> 1200, "7,638" -> 7638.
// Commas stand only between groups of three digits: "1,5 TB" is an error, because it may mean 1.5 TB.
export function parseQuantity(text) {
  const m = /^\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*(ki|mi|gi|ti|pi|k|m|g|t|p)?(b?)(?:\/s)?\s*$/i.exec(String(text));
  if (!m) throw new Error(`can't read "${text}" as a number`);
  if (m[3] === 'b') throw new Error(`"${text}" is in bits: write bytes with a capital B`);
  return Number(m[1].replaceAll(',', '')) * SCALE[(m[2] ?? '').toLowerCase()];
}

// 219e12 -> "219 TB", 55.6e6 -> "55.6 MB": powers of 1,000, three significant digits.
export function formatBytes(n) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const rounded = (i) => Number((n / 1000 ** i).toPrecision(3));
  let i = 0;
  while (i < units.length - 1 && rounded(i) >= 1000) i++;
  return `${rounded(i)} ${units[i]}`;
}

const INPUTS = ['dailyActiveUsers', 'readsPerUser', 'writesPerUser', 'peakFactor', 'bytesPerWrite', 'bytesPerRead',
  'years', 'replication', 'hotFraction', 'perServerPerSecond', 'targetUtilization', 'spares'];

// A whole estimate for a product, from its inputs.
export function model(inputs) {
  for (const name of INPUTS) {
    if (typeof inputs[name] !== 'number') throw new Error(`missing input: ${name}`);
  }
  const { dailyActiveUsers, readsPerUser, writesPerUser, peakFactor, bytesPerWrite, bytesPerRead,
    years, replication, hotFraction, perServerPerSecond, targetUtilization, spares } = inputs;
  const readsPerDay = dailyActiveUsers * readsPerUser;
  const writesPerDay = dailyActiveUsers * writesPerUser;
  const peakReads = peakPerSecond(readsPerDay, peakFactor);
  const peakWrites = peakPerSecond(writesPerDay, peakFactor);
  return {
    readsPerSecond: perSecond(readsPerDay),
    writesPerSecond: perSecond(writesPerDay),
    peakReadsPerSecond: peakReads,
    peakWritesPerSecond: peakWrites,
    storageBytes: storageBytes({ itemsPerDay: writesPerDay, bytesPerItem: bytesPerWrite, years, replication }),
    peakEgressBytesPerSecond: bandwidth(peakReads, bytesPerRead),
    cacheBytes: cacheBytes({ readsPerDay, bytesPerRead, hotFraction }),
    servers: serversNeeded({ peakPerSecond: peakReads + peakWrites, perServerPerSecond, targetUtilization, spares }),
  };
}
