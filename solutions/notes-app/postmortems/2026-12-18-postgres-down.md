# Every request failed for 90 seconds while Postgres was unreachable

Date: 2026-12-18
Status: draft
Authors: notes app on-call engineer, for a game day

## Summary

During a planned game day, the app's connection to Postgres was cut for 90 seconds. Every API request failed with a 500 for that time, 3,572 of the run's 13,090 reads. The fast-burn page fired 32 seconds after the cut, and restoring the connection fixed it with no restarts.

## Impact

For 90 seconds, 100% of API requests failed: reading, listing and saving notes, and signing in, since sessions live in Postgres too. Over the whole 5.5-minute run, 27.3% of reads failed. At Chapter 25's 220 million requests a day, 90 seconds of a full outage would fail about 229,000 requests: 3.5% of the month's error budget of 6.6 million.

## Timeline

All times UTC.

- 14:15:13 The game day starts: 40 reads a second, all succeeding, p99 12 ms.
- 14:16:13 **Start.** toxiproxy disables the Postgres proxy: every connection from the app to Postgres is refused.
- 14:16:23 The first 10-second report: 396 of 396 reads failed, p99 10 ms.
- 14:16:45 **Detected.** NotesErrorBudgetBurn fires, a page: the error ratio over the last hour and the last 5 minutes is far above 14.4 times the allowance.
- 14:17:43 **Mitigated.** The Postgres proxy is enabled again; each copy's pool opens new connections on the next request.
- 14:17:53 **Resolved.** The first 10-second report with no failures.

## Root causes

Every API request needs Postgres: the session lookup for sign-in runs before any route, and a note's read falls through to Postgres on a cache miss. So the database is a single point of failure for the whole API. The app has no degraded mode that serves anything without it, such as cached notes for an already signed-in user.

## Trigger

The game day cut the network path to Postgres, standing in for a failover, a network partition or a stopped instance.

## Detection

Time to detect: 0:32

The page fired 32 seconds after the start: the app exports its metrics every 10 seconds, a rate needs two samples of the new error counter, and Prometheus evaluates the rule every 15 seconds. The page kept firing after recovery, for as long as the outage stayed in its 30-minute window. Its 6-hour and 30-minute clause held it on, because the app had seen only minutes of traffic, so those 6 hours held little but the outage. After six hours of steady traffic, a 90-second outage stays under that clause, and the page stops about 5 minutes after recovery. An outage of more than about two minutes holds it on for about 30 minutes, whatever came before. The alert says none of this, and an engineer could take it for an outage still going on.

## Resolution

Time to mitigate: 1:30

The game day's script enabled the proxy again on schedule. In a real outage, the fix would be failing over to a replica (Chapter 19) or restarting the database, which takes longer than this.

## Action items

| Action | Type | Owner | Priority |
| --- | --- | --- | --- |
| Run Postgres with a standby and automatic failover, and rehearse a failover in the next game day | prevent | database owner | P1 |
| Keep sessions in Redis as well, and serve cached notes read-only while Postgres is down | mitigate | notes app owner | P2 |
| Add to the alert's annotation that the page can outlast an outage by up to 30 minutes, with a link to the burn-rate dashboard | detect | on-call engineer | P3 |

## Lessons learned

### What went well

- The page fired 32 seconds into the outage.
- The app failed fast: refused connections made each request fail in about 5 ms, so nothing piled up, and it recovered without a restart.

### What went wrong

- Nothing worked without Postgres, not even reading a note already in the cache, because sign-in needs the database.

### Where we got lucky

- The cut refused connections at once. A database that accepts connections and never answers would have held every pool connection until a timeout, and requests would have queued behind them (Hard problem 3).
