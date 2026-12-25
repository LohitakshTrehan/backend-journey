# Part III · How systems scale

Part III is about what happens under a data system's API: how it stores data, encodes it, copies it, splits it across machines, keeps transactions apart, and agrees on anything when parts fail. Each chapter explains its ideas itself and cites DDIA's pages to read alongside. Its labs are in Go, which its first chapter teaches. It runs from week 15 to week 26. It ends when your solutions to Gossip Glomers, Fly.io's free distributed systems challenges, pass, and you can explain in your own words how data is stored, encoded, copied, split across machines, kept safe in transactions and agreed on.

The chapters look at one data system from ten sides. Go **Back** to Chapter 15, then follow them with **Next**.

![One data system, and the chapter that explains each part](../images/part-3-map.png)

*[Click here to play with this interaction](../assets/part-3-map/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#374d736b-1f38).*

| Chapter | Estimated hours | Week |
| --- | --- | --- |
| [15 · Go in a week](15-go-in-a-week.md) | 7–9 | 15 |
| [16 · Storage engines](16-storage-engines.md) | 7–9 | 16 |
| [17 · Data models](17-data-models.md) | 7–9 | 17 |
| [18 · Encoding and schema evolution](18-encoding-and-schema-evolution.md) | 7–9 | 18 |
| [19 · Replication](19-replication.md) | 7–9 | 19 |
| [20 · Partitioning and consistent hashing](20-partitioning.md) | 8–10 | 20 |
| [21 · Transactions and isolation](21-transactions-and-isolation.md) | 7–9 | 21 |
| [22 · Faults, clocks and networks](22-faults-clocks-and-networks.md) | 8–10 | 22–23 |
| [23 · Consistency and consensus](23-consistency-and-consensus.md) | 10–12 | 24–25 |
| [24 · Reading the Google papers](24-reading-the-google-papers.md) | 7–9 | 26 |

Most chapters here take 7 to 9 hours, a little over a 6 to 8 hour week. Part III's twelve weeks give Chapters 22 and 23 (Gossip Glomers) two weeks each, and the slack in those weeks absorbs the difference. Chapter 15's Go service lives in `notes-app/go/`, inside the Node app, whose `GET /notes/{id}` it ports. The labs of Chapters 16 to 24 stand alone, in `labs/ch16-kv/`, `labs/ch17-data-models/`, `labs/ch18-schema-evolution/`, `labs/ch19-replication/`, `labs/ch20-partitioning/`, `labs/ch21-transactions/`, `labs/ch22-faults/`, `labs/ch23-consensus/` and `labs/ch24-truetime/`.
