# <A short title: what users saw, not the cause>

Date: <YYYY-MM-DD>
Status: <draft, reviewed or final>
Authors: <roles, not names: "on-call engineer", "notes app owner">

## Summary

<Two or three sentences: what happened, how long, how many users saw it, and what fixed it.>

## Impact

<Numbers: how long users saw errors or slowness, in minutes; what percentage of requests failed; how
much of the month's error budget that spent. Say what users could not do.>

## Timeline

All times UTC. Mark the four moments in bold: **Start.**, **Detected.**, **Mitigated.** and **Resolved.**

- <HH:MM:SS> **Start.** <what began to go wrong>
- <HH:MM:SS> **Detected.** <how you found out: which alert, or which person>
- <HH:MM:SS> **Mitigated.** <what made users stop seeing it>
- <HH:MM:SS> **Resolved.** <when the system was back to normal>

## Root causes

<Why it happened, as a chain: each cause, and what allowed it. Systems and processes, never people.>

## Trigger

<The change or event that set it off.>

## Detection

Time to detect: <M:SS from Start to Detected>

<How it was detected, how long that took, and how it could have been sooner.>

## Resolution

Time to mitigate: <M:SS from Start to Mitigated>

<What you did, in order, and what you tried that didn't work.>

## Action items

| Action | Type | Owner | Priority |
| --- | --- | --- | --- |
| <a change that makes this impossible or less likely> | prevent | <role> | <P0 to P3> |
| <a change that finds it sooner> | detect | <role> | <P0 to P3> |
| <a change that limits the damage next time> | mitigate | <role> | <P0 to P3> |

## Lessons learned

### What went well

<What helped: an alert that fired, a fallback that held, a runbook that was right.>

### What went wrong

<What made it worse, longer or harder to find.>

### Where we got lucky

<What kept it from being worse, by chance rather than by design.>
