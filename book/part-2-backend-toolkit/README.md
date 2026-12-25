# Part II · Backend toolkit

Part II adds what every production backend needs: users, security, caching, background work, API design, observability (logs, metrics and traces that show what a running app is doing), load testing, containers (your app packed with everything it needs to run) and code design. It runs from week 6 to week 14. It ends when your app survives a load test with sign-in, a cache, a background worker and metrics in place.

| Chapter | Estimated hours | Week |
| --- | --- | --- |
| [6 · Authentication and authorization](06-authentication-and-authorization.md) | 7–9 | 6 |
| [7 · Security essentials](07-security-essentials.md) | 6–8 | 7 |
| [8 · Caching](08-caching.md) | 5–7 | 8 |
| [9 · Background jobs and queues](09-background-jobs-and-queues.md) | 6–8 | 9 |
| [10 · API design](10-api-design.md) | 6–8 | 10 |
| [11 · Observability](11-observability.md) | 6–8 | 11 |
| [12 · Load testing](12-load-testing.md) | 6–8 | 12 |
| [13 · Containers](13-containers.md) | 6–8 | 13 |
| [14 · Designing code](14-designing-code.md) | 6–8 | 14 |

Chapters 6 to 13 keep building `notes-app`. Each one's new files wait in `starters/chNN/` in your repo, and its tests join the suite, so all earlier tests keep running on every push.

This is that app at the end of Chapter 13. Each number is the chapter that adds the part. Press **Back** to see how it got there.

![One app, and the chapter that adds each part](../images/part-2-map.png)

*[Click here to play with this interaction](../assets/part-2-map/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#2209e4e2-00b1).*

Chapter 14's lab stands alone, in `labs/ch14-machine-coding/`.

Chapter 6 runs a little over a 6 to 8 hour week, and Chapter 8 a little under.
