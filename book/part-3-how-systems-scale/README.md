# Part III · How systems scale

Part III is about what happens under a data system’s API: how it stores data, encodes it, copies it, splits it across machines, keeps transactions apart, and agrees on anything when parts fail. DDIA is its main text, and most of its labs are in Go, which its first chapter teaches. It runs from week 14 to week 25. It ends when your Gossip Glomers solutions pass, and you can explain DDIA’s chapters 1 to 9.

| Chapter | Estimated hours | Week |
| --- | --- | --- |
| [15 · Go in a week](15-go-in-a-week.md) | 7–9 | 14 |
| [16 · Storage engines](16-storage-engines.md) | 7–9 | 15 |

Chapters 17 to 24 follow; Start here’s contents table lists them. Chapter 15’s Go service lives in `notes-app/go/`, next to the Node app it ports. Chapter 16’s lab stands alone, in `labs/ch16-kv/`.
