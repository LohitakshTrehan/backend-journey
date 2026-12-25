# Estimate: the notes app at 10 million daily users

What would the notes app need if 10 million people used it every day? Check the numbers with `node check.mjs estimates/notes-app.md`.

## Assumptions

| Input | Value | Why |
| --- | --- | --- |
| `dailyActiveUsers` | 10,000,000 | The scale the question asks about |
| `readsPerUser` | 20 | A guess: a person opens a list or a note about 20 times a day. Measure it when you can |
| `writesPerUser` | 2 | One write for every 10 reads, as in Chapter 12's load test |
| `peakFactor` | 3 | A rule of thumb: the busiest hour runs about 3 times the day's average. Check it against a real traffic graph |
| `bytesPerWrite` | 2,000 | A note's row, its tags and their index entries: about 2 KB |
| `bytesPerRead` | 8,000 | Chapter 12's load test averaged about 7.6 KB a response |
| `years` | 5 | Plan storage for 5 years |
| `replication` | 3 | A primary and two replicas, as in Chapter 19 |
| `hotFraction` | 0.2 | The 80/20 rule: a fifth of the day's reads are worth caching |
| `perServerPerSecond` | 1,000 | In Chapter 25's lab, one Node process passed every threshold at about 880 requests a second, and at about 1,100, its knee, in two runs of three. Round to 1,000: `targetUtilization` keeps each server well below it |
| `targetUtilization` | 0.7 | Run each server at 70% of its ceiling, so latency stays within a few times its low-load value |
| `spares` | 1 | One spare server, for a failure or a deploy |

```json
{
  "inputs": {
    "dailyActiveUsers": 10000000,
    "readsPerUser": 20,
    "writesPerUser": 2,
    "peakFactor": 3,
    "bytesPerWrite": 2000,
    "bytesPerRead": 8000,
    "years": 5,
    "replication": 3,
    "hotFraction": 0.2,
    "perServerPerSecond": 1000,
    "targetUtilization": 0.7,
    "spares": 1
  },
  "claims": {
    "readsPerSecond": 2300,
    "writesPerSecond": 230,
    "peakReadsPerSecond": 6900,
    "peakWritesPerSecond": 690,
    "storageBytes": "219 TB",
    "peakEgressBytesPerSecond": "56 MB/s",
    "cacheBytes": "320 GB",
    "servers": 12
  }
}
```

## The arithmetic

- **Reads:** 10 million users × 20 = 200 million a day. A day has 86,400 seconds, so that's about 2,300 a second, and about 6,900 at the peak.
- **Writes:** 20 million a day, about 230 a second, and about 690 at the peak.
- **Storage:** 20 million notes a day × 2 KB = 40 GB a day. Over 5 years that's 73 TB, and 219 TB with 3 copies.
- **Bandwidth at the peak:** 6,900 reads × 8 KB = about 56 MB a second, or about 450 Mbit/s.
- **Cache:** 200 million reads × 8 KB × 0.2 = 320 GB.
- **Servers:** (6,900 + 690) ÷ (1,000 × 0.7) = 10.8, so 11, plus 1 spare: 12.

## What the numbers change

- **Storage decides the shape.** 219 TB won't fit on one database machine, so the notes are split across machines by owner, as in Chapter 20. Writes alone wouldn't force that: 690 a second is easy for one Postgres primary.
- **The cache is a cluster.** 320 GB of memory is more than one Redis node should hold, so the cache is split across several nodes by key, with Redis Cluster's slots (Chapter 20).
- **Twelve app processes.** Chapter 13's three copies, four times over, behind the load balancer.
- **Postgres needs its own machines.** The 12 servers are only the app's processes. Chapter 25's lab measured 1.2 ms of Postgres's CPU per request, so 7,600 requests a second at the peak keep about 9 cores busy, or 13 cores run at 70%. Split by owner, the databases share that work too.
- **Bandwidth is fine for now.** 450 Mbit/s fits one data center's network easily. A CDN (Chapter 36) would take most of it if the notes were public.
