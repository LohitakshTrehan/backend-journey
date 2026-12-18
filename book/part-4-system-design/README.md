# Part IV · System design

Part IV is about designing whole systems: estimating the load, drawing service boundaries, protecting a service from overload, and the classic designs, from IDs and feeds to bookings, payments and search. Each chapter explains every option it discusses with an example and its pros and cons, builds one of them in its lab, and cites DDIA's pages where they fit. It runs from week 26 to week 41. It ends when you have written ten designs, each reviewed against a reference, and are leading a cross-stack design at work.

| Chapter | Estimated hours | Week |
| --- | --- | --- |
| [25 · A method for system design](25-a-method-for-system-design.md) | 7–9 | 26 |
| [26 · Service boundaries and events](26-service-boundaries-and-events.md) | 13–16 | 27–28 |
| [27 · Rate limiter](27-rate-limiter.md) | 6–8 | 29 |
| [28 · Traffic spikes and live events](28-traffic-spikes-and-live-events.md) | 8–10 | 30 |
| [29 · IDs and a URL shortener](29-ids-and-a-url-shortener.md) | 6–8 | 31 |
| [30 · News feed and fan-out](30-news-feed-and-fan-out.md) | 6–8 | 32 |
| [31 · Chat and realtime](31-chat-and-realtime.md) | 6–8 | 33 |
| [32 · Notifications](32-notifications.md) | 6–8 | 34 |
| [33 · Bookings and flash sales](33-bookings-and-flash-sales.md) | 6–8 | 35 |
| [34 · Payments and ledgers](34-payments-and-ledgers.md) | 6–8 | 36 |
| 35 · Search and autocomplete | 6–8 | 37 |
| 36 · Media upload and CDN | 6–8 | 38 |
| 37 · Batch and stream processing | 6–8 | 39 |
| 38 · Reliability and operations | 6–8 | 40 |
| 39 · Leading a design at Google | 6–8 | 41 |

Chapter 26 takes two weeks: Redis Streams in the first, then Kafka and change data capture in the second. Chapters 25 and 28 run a little over a 6 to 8 hour week. The labs of Chapters 26 to 28 and 32 extend the Node notes app in `notes-app/`. Chapter 25's lab stands alone in `labs/ch25-estimation/`, and Chapter 29's, in Go, in `labs/ch29-ids/`. Chapter 30's and Chapter 31's, in Node on Postgres and Redis, stand alone in `labs/ch30-feed/` and `labs/ch31-chat/`. Chapter 33's, in Go on Postgres and Redis, and Chapter 34's, in Go on Postgres, stand alone in `labs/ch33-bookings/` and `labs/ch34-ledger/`. Each later chapter chooses its lab's language when it is written.
