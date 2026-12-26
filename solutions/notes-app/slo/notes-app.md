# SLO: the notes app

The notes app's service level objectives, kept beside the code that measures them. `deploy/slo-rules.yaml` turns the availability SLO into Prometheus alerts, and `slo.mjs` computes the same burn rates in code.

## What users need

People open a note or a list of notes, and save changes. A failed read for a minute is annoying, and a failed save loses work they must type again. Nobody's safety or money depends on it, so three nines is enough, and cheaper than four.

## Service level indicators

1. **Availability:** the proportion of requests (all but `/health`) answered without a 5xx. Static files and unknown paths count too, as good requests, so they thin out the errors a little. They have no `http.route`, but neither does a request that fails at sign-in, so the rules can't leave them out by route. Measured at the app, from the count of Chapter 11's `http.server.request.duration` histogram by `http.response.status_code`. A 503 from Chapter 28's load shedder counts as bad: the user didn't get an answer. A 429 from Chapter 27's rate limiter counts as good: the client went over its own limit. A request the client abandoned has no status, and counts as good: most are people who navigated away, which is no failure of the app.
2. **Latency:** the proportion of `GET /notes/:id` requests answered in 250 ms or less, from the same histogram's 0.25-second bucket.

## Objectives

Over a rolling 30 days:

| SLI | Objective | Error budget |
| --- | --- | --- |
| Availability | 99.9% | 0.1% of requests: 6.6 million a month at Chapter 25's 220 million requests a day, or 43 minutes 12 seconds of a total outage |
| Latency | 99% within 250 ms | 1% of reads may be slower |

## Alerts

From the SRE workbook's multiwindow, multi-burn-rate alerts, for the availability SLO:

| Alert | Fires when | Severity |
| --- | --- | --- |
| `NotesErrorBudgetBurn` | the burn rate is above 14.4 over 1 hour and 5 minutes (2% of the budget in an hour), or above 6 over 6 hours and 30 minutes (5% in six hours) | page |
| `NotesErrorBudgetTicket` | the burn rate is above 1 over 3 days and 6 hours (10% of the budget in three days) | ticket |

## Error budget policy

- While budget remains, the team ships as usual, and may spend it on risky changes such as a database migration.
- When the 30-day budget is spent, releases stop except for fixes and security changes, until the budget is positive again. The action items of the postmortems that spent it come first.
- Any single incident that spends more than 20% of the budget gets a postmortem, reviewed within a week.
- If the SLO is met every month but users still complain, the SLO is wrong: change it, and record why here.

## What it misses

Measured at the app, it can't see requests that never reached the app: nginx down, DNS, or the network. A prober that calls the app from outside every minute would catch those.

Nor can it see a request that never ends. One the client gave up on counts as good, so a dependency that hangs makes no 5xx, and the page never fires: in the game day's `postgres-hang`, every read failed for two minutes and nothing paged. So the app gives Postgres a deadline (`DB_TIMEOUT_MS`, 1 second in the game day's stack): a connection or a query with no answer in time fails, the request gets a 500, and the SLI counts it. A dependency the app has no deadline for can still hang unseen. Nor would the latency SLI catch a hang in sign-in: those requests never reached their route, so they carry no `http.route`, and the latency SLI counts only `GET /notes/:id`. A prober from outside sees every such hang.
