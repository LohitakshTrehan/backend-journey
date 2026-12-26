// Chapter 38: an SLO's error budget, and the multiwindow burn-rate alerts of Google's SRE workbook,
// computed in the app's own code so you can test them on simulated time before writing them for
// Prometheus (deploy/slo-rules.yaml).
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

// The workbook's alerts for an SLO over 30 days. Each fires when the burn rate over both its long
// and its short window is above burnRate: at 14.4, an hour uses 2% of the month's budget; at 6, six
// hours use 5%; at 1, three days use 10%. The short window, a twelfth of the long one, lets an alert
// stop soon after the errors do.
export const BURN_RATE_ALERTS = [
  { name: 'fast-burn', severity: 'page', longMs: HOUR, shortMs: 5 * MINUTE, burnRate: 14.4 },
  { name: 'slow-burn', severity: 'page', longMs: 6 * HOUR, shortMs: 30 * MINUTE, burnRate: 6 },
  { name: 'steady-burn', severity: 'ticket', longMs: 3 * DAY, shortMs: 6 * HOUR, burnRate: 1 },
];

// The error budget for `total` requests at an objective such as 0.999: how many may fail, how many
// of those are left after `bad`, and what fraction of the budget is spent (more than 1 when
// overspent; 0 with nothing bad, and Infinity for a failure against a budget of 0, at an objective of 1).
export function errorBudget({ objective, total, bad }) {
  const allowed = (1 - objective) * total;
  return { allowed, bad, remaining: allowed - bad, spent: bad === 0 ? 0 : allowed > 0 ? bad / allowed : Infinity };
}

// How fast errors spend the budget: the error rate divided by the rate the objective allows. A burn
// rate of 1 spends exactly the whole budget over the SLO's period; 0 when nothing failed, or there
// were no requests; Infinity for a failure at an objective of 1, which allows none.
export function burnRate({ objective, total, bad }) {
  if (bad === 0) return 0;
  return bad / total / (1 - objective);
}

// Counts good and bad requests in buckets of bucketMs, keeps periodMs of them, and answers burn
// rates and alerts as of now(), in milliseconds from any starting point, on a clock that only moves
// forward: by default Node's monotonic one (Chapter 22). A window of w ms holds the buckets that
// start after now() - w: the current bucket, partly filled, and the full ones before it. The monitor
// has record(good, bad), which adds to the current bucket; burn(windowMs), the burn rate over a
// window; evaluate(), the alerts firing now, each { name, severity, long, short } with its two burn
// rates; budget(), the errorBudget of the last periodMs; and size(), the number of buckets kept.
export function createSloMonitor({ objective, alerts = BURN_RATE_ALERTS, periodMs = 30 * DAY, bucketMs = MINUTE, now = () => performance.now() }) {
  const buckets = new Map(); // bucket start -> { good, bad }, oldest first

  function prune(t) {
    for (const start of buckets.keys()) {
      if (start > t - periodMs) break;
      buckets.delete(start);
    }
  }

  function totals(windowMs) {
    const t = now();
    let good = 0, bad = 0;
    for (const [start, b] of buckets) {
      if (start > t - windowMs) {
        good += b.good;
        bad += b.bad;
      }
    }
    return { total: good + bad, bad };
  }

  return {
    record(good, bad = 0) {
      const t = now();
      const start = Math.floor(t / bucketMs) * bucketMs;
      const b = buckets.get(start) ?? { good: 0, bad: 0 };
      b.good += good;
      b.bad += bad;
      buckets.set(start, b);
      prune(t);
    },
    burn(windowMs) {
      return burnRate({ objective, ...totals(windowMs) });
    },
    // The alerts firing now, each with its two burn rates.
    evaluate() {
      prune(now());
      const firing = [];
      for (const a of alerts) {
        const long = this.burn(a.longMs);
        const short = this.burn(a.shortMs);
        if (long > a.burnRate && short > a.burnRate) firing.push({ name: a.name, severity: a.severity, long, short });
      }
      return firing;
    },
    budget() {
      prune(now());
      return errorBudget({ objective, ...totals(periodMs) });
    },
    size: () => buckets.size,
  };
}
