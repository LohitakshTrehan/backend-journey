# From the Browser Down

Backend, distributed systems, system design and AI, for a frontend engineer heading to L6.

This folder is a Markdown snapshot of the living book at https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD. Edit and comment there. Claude re-exports this folder after each change. Status dropdowns appear here as plain text, and links between tabs as relative links.

A picture you can play with has a line under it that opens its page, `assets/<picture>/index.html`. The pages work offline, with nothing to install, but only from a clone, because GitHub shows their code instead. Double-click the file, or on a Mac:

```bash
open book/assets/ch20-ring/index.html
```

## Contents

- [Start here](00-start-here.md): how the book works, the roadmap, timelines, every chapter, lab setup and companions
- [Part I · Behind the API](part-1-behind-the-api/README.md)
  1. [Following one request, from click to database](part-1-behind-the-api/01-following-one-request.md)
  2. [Networking for people who know the Network tab](part-1-behind-the-api/02-networking.md)
  3. [Your first API server](part-1-behind-the-api/03-your-first-api-server.md)
  4. [SQL and relational databases](part-1-behind-the-api/04-sql-and-relational-databases.md)
  5. [Shipping it](part-1-behind-the-api/05-shipping-it.md)
- [Part II · Backend toolkit](part-2-backend-toolkit/README.md)
  6. [Authentication and authorization](part-2-backend-toolkit/06-authentication-and-authorization.md)
  7. [Security essentials](part-2-backend-toolkit/07-security-essentials.md)
  8. [Caching](part-2-backend-toolkit/08-caching.md)
  9. [Background jobs and queues](part-2-backend-toolkit/09-background-jobs-and-queues.md)
  10. [API design: REST, gRPC, GraphQL and protobuf](part-2-backend-toolkit/10-api-design.md)
  11. [Observability](part-2-backend-toolkit/11-observability.md)
  12. [Load testing and finding bottlenecks](part-2-backend-toolkit/12-load-testing.md)
  13. [Containers, scaling and how services run](part-2-backend-toolkit/13-containers.md)
  14. [Designing code: interfaces, patterns and async concurrency](part-2-backend-toolkit/14-designing-code.md)
- [Part III · How systems scale](part-3-how-systems-scale/README.md)
  15. [Go in a week](part-3-how-systems-scale/15-go-in-a-week.md)
  16. [Storage engines](part-3-how-systems-scale/16-storage-engines.md)
  17. [Data models: relational, document and wide-column](part-3-how-systems-scale/17-data-models.md)
  18. [Encoding and schema evolution](part-3-how-systems-scale/18-encoding-and-schema-evolution.md)
  19. [Replication](part-3-how-systems-scale/19-replication.md)
  20. [Partitioning and consistent hashing](part-3-how-systems-scale/20-partitioning.md)
  21. [Transactions and isolation](part-3-how-systems-scale/21-transactions-and-isolation.md)
  22. [Faults, clocks and networks](part-3-how-systems-scale/22-faults-clocks-and-networks.md)
  23. [Consistency and consensus](part-3-how-systems-scale/23-consistency-and-consensus.md)
  24. [Reading the Google papers](part-3-how-systems-scale/24-reading-the-google-papers.md)
- [Part IV · System design](part-4-system-design/README.md)
  25. [A method for system design](part-4-system-design/25-a-method-for-system-design.md)
  26. [Service boundaries: monoliths, microservices and events](part-4-system-design/26-service-boundaries-and-events.md)
  27. [A rate limiter: buckets, windows and where the limit lives](part-4-system-design/27-rate-limiter.md)
  28. [Traffic spikes and live events: shedding, limits and scaling ahead](part-4-system-design/28-traffic-spikes-and-live-events.md)
  29. [IDs and a URL shortener: Snowflake, UUIDs and short codes](part-4-system-design/29-ids-and-a-url-shortener.md)
  30. [News feed and fan-out: pushing posts, pulling them, and celebrities](part-4-system-design/30-news-feed-and-fan-out.md)
  31. [Chat and realtime: WebSockets, ordering and presence](part-4-system-design/31-chat-and-realtime.md)
  32. [Notifications: watches, retries and the dead-letter queue](part-4-system-design/32-notifications.md)
  33. [Bookings and flash sales: no oversell, holds that expire](part-4-system-design/33-bookings-and-flash-sales.md)
  34. [Payments and ledgers: double entry, retries and reconciliation](part-4-system-design/34-payments-and-ledgers.md)
  35. [Search and autocomplete: inverted indexes, BM25 and an index fed by events](part-4-system-design/35-search-and-autocomplete.md)
  36. [Media upload and CDN: presigned uploads, thumbnails and a caching edge](part-4-system-design/36-media-upload-and-cdn.md)
  37. [Batch and stream processing: MapReduce, windows and watermarks](part-4-system-design/37-batch-and-stream-processing.md)
  38. [Reliability and operations: timeouts, breakers, SLOs and postmortems](part-4-system-design/38-reliability-and-operations.md)
  39. [Leading a design at Google: design docs, reviews and drills](part-4-system-design/39-leading-a-design-at-google.md)
- [Part V · AI engineering](part-5-ai-engineering/README.md)
  40. [How LLMs work, for engineers: tokens, context windows and sampling](part-5-ai-engineering/40-how-llms-work.md)
  41. [Calling models from a backend: streaming, retries, cancellation and budgets](part-5-ai-engineering/41-calling-models-from-a-backend.md)
  42. [Embeddings and vector search: meaning as numbers, HNSW and hybrid search](part-5-ai-engineering/42-embeddings-and-vector-search.md)
  43. [RAG pipelines: chunks, re-ranking and answers with citations](part-5-ai-engineering/43-rag-pipelines.md)
  44. [Evals: measuring retrieval, answers and the judge](part-5-ai-engineering/44-evals.md)
  45. [Prompting, RAG or fine-tuning?](part-5-ai-engineering/45-prompting-rag-or-fine-tuning.md)
  46. [Tool use and agents](part-5-ai-engineering/46-tool-use-and-agents.md)
  47. [Shipping AI features](part-5-ai-engineering/47-shipping-ai-features.md)
  48. [Serving models at scale: batching, GPU memory and a million users](part-5-ai-engineering/48-serving-models-at-scale.md)
- [Part VI · ML foundations](part-6-ml-foundations/README.md) (optional)
  49. [Just enough math for ML: gradients, least squares and softmax](part-6-ml-foundations/49-just-enough-math-for-ml.md)
  50. [The ML workflow: data, features and evaluation](part-6-ml-foundations/50-the-ml-workflow.md)
  51. [Classic models: regression, trees and boosting](part-6-ml-foundations/51-classic-models.md)
  52. [Neural networks from scratch](part-6-ml-foundations/52-neural-networks-from-scratch.md)
  53. [Deep learning with PyTorch](part-6-ml-foundations/53-deep-learning-with-pytorch.md)
  54. [Transformers from the inside](part-6-ml-foundations/54-transformers-from-the-inside.md)
  55. [Ranking, recommendations and ML in production](part-6-ml-foundations/55-ranking-recommendations-and-ml-in-production.md)
- [Part VII · Low-level design](part-7-low-level-design/README.md) (optional)
  56. [Objects, interfaces and SOLID](part-7-low-level-design/56-objects-interfaces-and-solid.md)
  57. [Design patterns that earn their place](part-7-low-level-design/57-design-patterns-that-earn-their-place.md)
  58. [Concurrency for machine coding](part-7-low-level-design/58-concurrency-for-machine-coding.md)
  59. [Machine coding: state machines](part-7-low-level-design/59-machine-coding-state-machines.md)
  60. [Machine coding: bookings and money](part-7-low-level-design/60-machine-coding-bookings-and-money.md)
  61. [Machine coding: infrastructure classes](part-7-low-level-design/61-machine-coding-infrastructure-classes.md)

All 61 chapters are written. [Start here](00-start-here.md) lists them with their weeks.

Known gaps and corrections: [ERRATA.md](ERRATA.md).
