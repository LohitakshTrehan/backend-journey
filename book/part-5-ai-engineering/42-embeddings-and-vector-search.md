# 42 · Embeddings and vector search: meaning as numbers, HNSW and hybrid search

An embedding turns a text into a list of numbers whose direction stands for its meaning, so "When does my plane depart?" lands near "Flight TP 1351 leaves at 07:40" with no word in common. You'll embed every note as the events arrive, store the vectors in pgvector, a Postgres extension, and search them exactly. Then you'll search through HNSW, a kind of index, measure how much accuracy it trades for its speed, and merge vector search with Chapter 35's BM25, which ranks by shared words, into hybrid search.

## You already know the other end

You've built search boxes; this chapter is what changes when the box should understand what users mean:

| On the frontend | In vector search |
| --- | --- |
| `text.includes(query)`, and Chapter 35's BM25 | Keyword search: finds the words you typed, and only those |
| A "did you mean" suggestion | An embedding: a text's meaning as a point in space, so similar meanings are near |
| Two colors as RGB triples, and how far apart they are | Two texts as vectors of 768 numbers, and the angle between them |
| `srcset`: the same image at smaller sizes | Matryoshka embeddings: the first 256 numbers of a vector are a smaller, rougher version of it |
| A virtualized list that renders only what's near the viewport | An approximate index that visits only the vectors near the query |
| Merging two sorted arrays of results into one list | Hybrid search: two rankings fused into one |

## What an embedding is

An *embedding model* reads a text and returns a fixed number of numbers: EmbeddingGemma returns 768. It's a smaller cousin of the models in Chapter 40, trained differently: on pairs of texts that belong together, such as a question and the passage that answers it, pulled toward each other, and texts that don't, pushed apart. What comes out is a vector whose direction, not its words, carries the meaning.

Chapter 40's embeddings stood for one token each; here, one vector stands for the whole text. EmbeddingGemma gets there in two moves. Its layers first give each token a vector that takes in the words around it, on both sides, where Chapter 40's models look only back. Then it averages those vectors into one, and two last small layers turn the average into the 768 numbers.

A vector is also an arrow from zero to a point, so it has a direction and a *length*. The length is the square root of the sum of its squares, as for the long side of a right triangle: \[0.6, 0.8\] has length √(0.36 + 0.64) = 1. EmbeddingGemma's vectors all have length 1, so only their direction differs.

Retrieval models treat a query and a document differently, because a short question and a long paragraph that answers it say different things. EmbeddingGemma's model card asks for a prefix on each: ` task: search result | query:  ` before a question, and ` title: <title or none> | text:  ` before a document. The lab's adapters add them, so a caller only says which kind of text it's sending.

EmbeddingGemma was trained so that the first 512, 256 or 128 of its numbers also work, scaled back to length 1: *Matryoshka* embeddings, named after the nesting dolls. It works because training scored the short versions too, which pushed the most useful numbers to the front. A cut leaves a vector shorter than 1, so every number is divided by the new length: \[0.6, 0, 0.8\] cut to two numbers is \[0.6, 0\], of length 0.6, which becomes \[1, 0\]. Smaller vectors cost less to store and search, and lose a little quality. MTEB, the Massive Text Embedding Benchmark, scores embedding models up to 100 on many tasks, such as search and grouping similar texts. On its multilingual version, the model card's mean score is 61.15 at 768 *dimensions* (how many numbers the vector holds), 59.68 at 256 and 58.23 at 128.

An embedding model has a window too: EmbeddingGemma reads 2,048 tokens at most. Ollama cuts a longer text to fit without an error, so a long note's end never reaches its vector. Chapter 43 splits documents into chunks for exactly this reason.

Two models, one for each side of the lab:

|  | EmbeddingGemma, the lab's default | Gemini Embedding, the comparison |
| --- | --- | --- |
| Where it runs | Your laptop, through Ollama: 622 MB | Google's servers, through its API |
| Size of a vector | 768, or fewer by Matryoshka | 3,072 by default; 768 is one of the sizes Google recommends |
| Cost | Nothing per call; your laptop's time | $0.15 per million tokens for `gemini-embedding-001` on 2026-12-19, with a free tier |
| Pros | Private, free, and nothing leaves the machine | No local compute, and a larger model |
| Cons | Slower on a laptop: about 1 to 5 texts a second on this book's cloud machine's CPU, fewer the longer they are | Text leaves your machine; on the free tier, Google may use it |

Google shuts `gemini-embedding-001` down on May 14, 2028, and recommends `gemini-embedding-2`, at $0.20 per million tokens of text on 2026-12-26. The first takes a setting that says whether a text is a query or a document. The second has none: you say it in the text, with the same two prefixes as EmbeddingGemma. With `EMBED_PROVIDER=gemini`, the lab's adapter uses the first, and `EMBED_MODEL=gemini-embedding-2` picks the second.

Whichever you choose, every vector in one index must come from the same model and the same prompts. Vectors from two models live in different spaces, and comparing them means nothing. Each model works out its own layout in training, so the direction that means travel in one may mean something else, or nothing, in the other. Changing the model means embedding everything again.

## How near is near

Two pieces of arithmetic come first. The *dot product* of two vectors, also called their inner product, multiplies them number by number and adds up the results: for \[1, 0\] and \[0.6, 0.8\], it's 1 × 0.6 + 0 × 0.8 = 0.6. The *cosine* of the angle between them says how well their directions agree: 1 for the same direction, 0 for a right angle, −1 for opposite directions.

Three ways to measure how close two vectors are, all of which pgvector supports:

| Measure | pgvector | What it compares | Example: \[1, 0\] and \[0.6, 0.8\] |
| --- | --- | --- | --- |
| Cosine distance | `<=>` | 1 minus the cosine of the angle: 0 for the same direction, 2 for opposite | 1 − 0.6 = 0.4 |
| Negative inner product | `<#>` | Minus the dot product, so that smaller is nearer: Postgres can only use an index to sort by an operator from smallest to largest | −0.6 |
| Euclidean distance | `<->` | The straight-line distance between the two points | √(0.16 + 0.64) ≈ 0.89 |

The cosine of the angle is the dot product divided by both lengths. For vectors of length 1, the dot product is the cosine, and the squared Euclidean distance is 2 minus twice the cosine, so all three put neighbors in the same order. The lab uses cosine distance, which doesn't care about length, and reports similarity as 1 minus it.

In the picture, each vector has two numbers instead of 768, and the query and text A have length 1. Drag **B's length**. B never turns, so its cosine distance never changes, but the other two measures change their minds.

![Direction is the meaning; length can mislead](../images/ch42-three-measures.png)

*[Click here to play with this interaction](../assets/ch42-three-measures/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7040ee48-48d5).*

## Storing vectors

Four places to keep the vectors:

**In Postgres, with pgvector,** the lab's choice. Example: a `vector(768)` column and an HNSW index, in the vectors service's own database.

- Pros: SQL, transactions and backups you already run; a vector and its owner's id filter in one query.
- Cons: one machine's memory and CPU, unless you shard it as in Chapter 20.

**A dedicated vector database.** Example: a service built only for vectors, with its own API.

- Pros: built for billions of vectors, with compression and sharding included.
- Cons: one more system to run and keep in sync with your source of truth.

**An in-memory library.** Example: FAISS, Meta's library for vector search, or hnswlib, a small library that holds an HNSW index, inside the service.

- Pros: the fastest, with no network hop.
- Cons: you build what a database gives you, such as writes beside reads, transactions and backups; both libraries can save an index to a file and filter during a search.

**The search engine's vector field.** Example: OpenSearch's k-NN (*k nearest neighbors*, the k vectors closest to a query), beside the inverted index from Chapter 35's Hard problems.

- Pros: keyword and vector search in one engine.
- Cons: a whole search cluster to run, for a feature Postgres may cover.

The lab's vectors service mirrors Chapter 35's search service: its own database, on pgvector in Docker on port 5442, fed by the notes app's events. Each row keeps the version of the newest event it reflects, and a delete leaves a tombstone, so an event delivered late can never bring a deleted note back. Embedding costs model time, so `applyEvent` reads the row's version first, and skips a stale event before calling the model. If the model is down when an event arrives, the event stays pending on Chapter 26's Redis bus, which tries it again every 10 seconds, so the note is indexed soon after the model is back. The service also refuses to start on an index that holds another model's vectors, since they aren't comparable, and so does the backfill, which embeds the notes you already have.

## Exact search, and why it's slow

The exact answer compares the query with every vector and sorts them. In SQL, that's an `ORDER BY` on `embedding <=>` the query vector, then `LIMIT 10`, with index scans turned off. Its cost grows with the number of vectors: for each, the dot product alone takes 768 multiplications, and there are about 3 KB to read, at 4 bytes a number. For 50,000 of them, that's at least 38 million multiplications and about 150 MB read, for one query. On this book's cloud machine, pgvector's exact search over 50,000 vectors of 768 dimensions took 164 ms at the median. A million would take about 20 times as long, roughly 3 seconds a query.

## Approximate search: HNSW

Indexes over several dimensions at once aren't new: a map search wants the restaurants inside a box of latitude and longitude, and a spatial index such as an R-tree, which groups nearby points into rectangles, and those into bigger rectangles, serves it (Ref: DDIA: chapter 3 page 87-88). Those work for two or three dimensions. With 768, they stop helping, because in so many dimensions, distances are all much alike. Scatter 1,000 points at random, and measure from one more. With two numbers a point, the farthest was about 70 times as far away as the nearest, at the median of 4,000 tries; with 768, only 1.14 times. So a search can rule out few parts of the index, and ends up reading nearly every vector. Vector indexes give up on exact answers instead. An *approximate nearest neighbor* (ANN) index trades a little accuracy for a lot of speed: it finds most of the true nearest, quickly, by looking at a small fraction of the vectors.

HNSW, for Hierarchical Navigable Small World, is a graph of the vectors in layers. A *small world* is a network where a few links join any two points, as a few acquaintances are said to join any two people. It's *navigable* when a search can find such a path by looking only at the neighbors of the point it's on. Every vector is in the bottom layer, linked to up to twice `m` of its near neighbors (up to `m` on the layers above); each layer above holds a random, ever smaller share of the vectors, with longer links between them. A search enters at the top and walks *greedily* on each layer: always to the neighbor nearest the query. Where no neighbor is nearer than the point it's on, it drops to the layer below, like zooming in on a map. In the bottom layer it keeps a list of `ef_search` candidates, the best it has seen, and stops when none of their neighbors is closer.

![A search drops through the layers, getting closer at each](../images/ch42-hnsw.png)

Three numbers tune it. `m`, 16 by default in pgvector, is how many neighbors each node keeps: more makes a bigger index and better *recall*, the share of the true nearest that a search finds. `ef_construction`, 64 by default, is how widely each insert searches while building. `ef_search`, 40 by default, set per query, is the size of the candidate list: the lab's trade between speed and accuracy.

The picture shows why the list needs room. It holds 18 vectors of two numbers each, arranged to leave a gap on the way to the query and linked as on the bottom layer, and the search wants the three nearest the query. Raise **ef\_search** one at a time, and use **Back** and **Next** to replay the comparisons. With so few vectors, the search ends up comparing most of them: reading only a small fraction comes with size, and the table below shows the time that saves.

![A short list gets stuck; a longer one finds the way around](../images/ch42-ef-search.png)

*[Click here to play with this interaction](../assets/ch42-ef-search/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7040ee48-48d5).*

Accuracy here is *recall@10*: of the true ten nearest, from an exact search, the share the index found, averaged over the queries. A recall of 0.910 means it missed about one of the ten. The lab's benchmark uses two sets of vectors. The synthetic ones are random, but scattered around 100 centers, so they form groups, as texts on 100 subjects would. The others are this book's own paragraphs. Measured on this book's cloud machine:

| Search | 50,000 synthetic vectors: recall@10 | p50 (ms) | 1,893 book paragraphs: recall@10 | p50 (ms) |
| --- | --- | --- | --- | --- |
| Exact | 1.000 | 164 | 1.000 | 4.0 |
| HNSW, `ef_search` 10 | 0.583 | 2.1 | 0.969 | 1.1 |
| HNSW, `ef_search` 20 | 0.767 | 2.2 | 0.994 | 1.2 |
| HNSW, `ef_search` 40 | 0.910 | 2.5 | 0.998 | 1.4 |
| HNSW, `ef_search` 80 | 0.994 | 2.7 | 1.000 | 1.5 |
| HNSW, `ef_search` 160 | 0.997 | 2.9 | – | – |
| HNSW, `ef_search` 320 | 0.998 | 3.5 | – | – |

Each column is one run of 100 queries. On 50,000 vectors, HNSW answered about 45 to 80 times faster than exact search, and at `ef_search` 80 it found 99.4% of the true nearest; the index took 25 seconds to build and 195 MB.

On the book's 1,893 paragraphs, embedded by EmbeddingGemma, exact search already takes only 4 ms, so an index pays off once the data is big. Postgres knows it: its estimate of the index's cost grows with `ef_search`, and on a table this small it stops using the index at 160 and reads every row. Those two runs were exact searches under HNSW's name, so the table leaves them out. The lab's benchmark now keeps Postgres on the index, so your table will have them. Recall is also higher on the book's paragraphs, 0.97 even at 10, but because the set is small, not because real text is easier to search: 1,893 synthetic vectors gave 1.000.

Two other indexes are common. *IVFFlat* is an inverted file (IVF): as Chapter 35's index keeps a list of documents for each word, it keeps a list of vectors for each cluster, a group of near ones, stored whole (*flat*). It chooses the clusters' centers when the index is built, so vectors added later, on new subjects, land in lists that don't suit them. *Product quantization* cuts a vector into pieces, and stores for each piece only the number of the closest of, usually, 256 typical pieces. Cut into 96 pieces, a vector of 768 numbers shrinks from about 3 KB to 96 bytes. pgvector has IVFFlat, but not product quantization.

Four ways to search, compared:

|  | Exact | IVFFlat | HNSW, the lab's choice | Product quantization |
| --- | --- | --- | --- | --- |
| How | Compare with every vector | Group the vectors into clusters (lists), and search only the clusters nearest the query | The layered graph above | Store each vector compressed to a few bytes, and compare the compressed forms |
| Pros | Always right, and no index to build | Small, fast to build | Fast, high recall, takes inserts at any time | Fits far more vectors in memory |
| Cons | Slow as the data grows | Recall depends on clustering trained on data already there | Slow to build, and a large index | Loses accuracy; usually paired with a second, exact pass |

### Filtering

The notes app searches one owner's notes, so every query filters on `owner_id`. The HNSW index holds every owner's vectors, though, and the filter throws away other owners' after the index has found them. If the index stops after `ef_search` candidates and most belonged to others, fewer than ten survive. pgvector 1.0 keeps going by default: with *iterative scans*, it fetches more candidates until enough pass the filter, up to 20,000 tuples, Chapter 16's word for versions of a row.

Measured on the cloud machine on 2026-12-25: 20,000 made-up notes on 100 subjects, in 100 accounts of 200 notes each, so a filter on one owner keeps 1% of them. An account's notes cover only ten of the subjects, 20 notes on each, and each subject has 200 notes in all. So among the notes on a subject you search for, your share is 20 of 200: about one in ten of the nearest, not one in a hundred.

With Postgres made to use the index, `ef_search` at its default of 40 and iterative scans off, 100 searches for ten rows returned from 1 to 8 rows, 3 or 4 in about half of them: one in ten of 40 candidates is 4. With pgvector 1.0's default, every one returned all 10, after going through 49 to 156 notes. Without iterative scans, how an owner's notes are spread decides how short a search falls: with them scattered at random over all the subjects, 64 of 100 searches returned nothing; with each owner alone on one subject, 99 returned all ten.

Count the blue squares on the picture's top line: the index stopped before it had met ten of yours.

![The index doesn't know about owners](../images/ch42-owner-filter.png)

When a filter keeps very few rows, the planner usually skips the vector index altogether and sorts those few exactly. Two more effects of the graph. An update or delete leaves a dead entry in it until `VACUUM`, Postgres's cleanup of old row versions (Chapter 16). Dead entries take up places in the candidate list, as other owners' notes do, and can hide live rows behind them, so recall falls until they're cleaned up; pgvector's README covers vacuuming. And hybrid search asks for 50 candidates while `ef_search` is 40: iterative scans, on by default in 1.0, are what let it return all 50.

## Hybrid search

Vectors find paraphrases, but they're weak on what has no meaning to find: a flight number such as TP 1351, an error code, a rare name. BM25 is the opposite: exact on words, blind to synonyms. Hybrid search runs both and merges the two ranked lists. Four ways to merge:

**Pick one.** Example: BM25 when the query has a number or quotes in it, vectors otherwise.

- Pros: one search per query, the cheapest.
- Cons: the rule is a guess, and every query gets only half the strengths.

**Add the scores.** Example: 0.5 × BM25 + 0.5 × cosine similarity.

- Pros: uses how strong each match is, not only its order.
- Cons: the scores aren't on one scale. BM25 has no upper bound, and a rare word's worth grows as notes are added (Chapter 35's IDF), while similarity lies between −1 and 1. So the weights need tuning per collection, and drift as it changes.

**Reciprocal rank fusion (RRF),** the lab's choice. Example: each list gives each of its results 1 / (60 + rank), and a result's score is the sum.

- Pros: ranks only, so no scales to match; a result near the top of either list rises, and one in both rises most. The 60, called *k*, keeps a first place from counting for too much: first is worth 1/61 ≈ 0.0164 and second 1/62 ≈ 0.0161, where without it they'd be worth 1 and 0.5. The method's authors found k = 60 near-optimal and fixed it.
- Cons: ignores how much better the first result was than the second.

**Re-rank the union.** Example: take both lists' top 50, and score each against the query with a cross-encoder, a model that reads the query and the text together.

- Pros: usually the best order.
- Cons: a model call per candidate; Chapter 43 builds it.

RRF, worked: "TP 1351" is first in both lists, so it scores 1/61 + 1/61 ≈ 0.0328. A note only BM25 found, first, scores 1/61 ≈ 0.0164, and one ranked third and fifth scores 1/63 + 1/65 ≈ 0.0313. This is Chapter 35's promise kept: the lab fuses `searchNotes`'s BM25 list with the vector search's list.

In the picture, both searches found C, and neither put it first. Set **k** to 0: a first place is now worth so much that C's two places together no longer beat it. Then drag **C's place by meaning** up to 1, and down to where that search doesn't find it.

![Being in both lists can beat being first in one](../images/ch42-rank-fusion.png)

*[Click here to play with this interaction](../assets/ch42-rank-fusion/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7040ee48-48d5).*

## What the lab builds

The lab adds a `vectors/` service to the notes app, beside Chapter 35's `search/`, and an embedding adapter in `models/`. You write the vector arithmetic and `recallAtK` in `vectors/math.mjs`; `applyEvent`, `exactSearch` and `annSearch` in `vectors/store.mjs`; and `reciprocalRankFusion` and `hybridSearch` in `vectors/hybrid.mjs`. The adapters for EmbeddingGemma, Gemini Embedding and a fake, the service's app and server, a backfill for notes you already have, the benchmark and `compose.vectors.yaml` are complete.

## Read alongside

**Core, these two weeks:**

- **AlgoMaster** AI Engineering: [What Are Embeddings?](https://algomaster.io/learn/ai-engineering/what-are-embeddings), [Choosing Embedding Models](https://algomaster.io/learn/ai-engineering/choosing-embedding-models), [Vector Databases](https://algomaster.io/learn/ai-engineering/vector-databases) and [Building a Semantic Search Engine](https://algomaster.io/learn/ai-engineering/building-a-semantic-search-engine).
- **DDIA** chapter 3, "Multi-column indexes", page 87-88, on indexes over several dimensions, and "Full-text search and fuzzy indexes", page 88.
- **Stanford CS329Z** lecture 3, "Retrieval-Augmented Generation (RAG)": its [slides](https://web.stanford.edu/class/cs329z/slides/lecture03.pdf) and [video](https://www.youtube.com/watch?v=psLc-46GqY0) cover HNSW, BM25 and hybrid retrievers; the rest of it is Chapter 43's.
- **Jordan has no life:** [Introduction To Vector Search](https://www.youtube.com/watch?v=uiXi_-1JlZk).
- **Free:** the [pgvector README](https://github.com/pgvector/pgvector), on its operators, HNSW and IVFFlat settings, filtering and iterative scans. The [EmbeddingGemma model card](https://gemma.ai/models/embeddinggemma/model-card-v1/), on its prompts and dimensions.

**Go deeper:**

- **AlgoMaster** AI Engineering: [Scaling Vector Search](https://algomaster.io/learn/ai-engineering/scaling-vector-search) and [Advanced Retrieval Techniques](https://algomaster.io/learn/ai-engineering/advanced-retrieval-techniques).
- **Papers:** [Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs](https://arxiv.org/abs/1603.09320), HNSW's paper, and [Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf), RRF's, with its k = 60.
- **Free:** Gemini's [embeddings guide](https://aistudio.google.com/docs/embeddings), and Ollama's [Generate embeddings](https://docs.ollama.com/api/embed).
- **Kaggle:** the [5-Day Gen AI Intensive Course with Google](https://www.kaggle.com/learn-guide/5-day-genai), a free course from Google on generative AI.

## Lab

The lab extends the notes app, from the end of Chapter 41, over two weeks: vector search in the first, hybrid search in the second. It adds the `vectors/` service, `models/embeddings.mjs`, a Compose file for pgvector and the tests, with no new packages:

```bash
cp -R starters/ch42/. notes-app/
cd notes-app
docker compose -f compose.vectors.yaml up -d --wait
ollama pull embeddinggemma
```

The starter has these files:

- `vectors/math.mjs`: `dot`, `norm`, `cosineSimilarity`, `truncate` and `recallAtK`, which you write
- `vectors/store.mjs`: `applyEvent`, `exactSearch` and `annSearch`, which you write; `migrateVectors`, `checkModel`, `toSql`, `documentOf` and `inTransaction`, complete
- `vectors/hybrid.mjs`: `reciprocalRankFusion` and `hybridSearch`, which you write
- `vectors/schema.sql`, `app.mjs`, `server.mjs`, `backfill.mjs` and `bench.mjs`: complete
- `models/embeddings.mjs`: the Ollama, Gemini and fake embedders, complete
- `compose.vectors.yaml`: pgvector 1.0 on port 5442, complete
- `test/ch42.test.mjs`: 11 tests

Four of the tests need nothing but Node. The other seven need pgvector, and run only with `VECTOR_TESTS=1`, as Chapter 36's media tests run only when asked, so `npm test` still passes without Docker. With it, all 11 fail at the start:

```bash
VECTOR_TESTS=1 node --test test/ch42.test.mjs
```

### Step 1: the arithmetic

Write the five functions in `vectors/math.mjs`. The last one:

```js
// Recall at k: of the true k nearest (the first k ids of truth, from an exact search), the fraction
// that the first k ids of found (from an approximate search) also hold. Order within the k doesn't
// matter. When truth has fewer than k ids, divide by how many it has; with none, recall is 1.
//
// TODO (Step 1).
export function recallAtK(truth, found, k) {
  throw new Error('recallAtK: not written yet (Step 1)');
}
```

```bash
node --test --test-name-pattern='dot|truncate|recallAtK' test/ch42.test.mjs
```

### Step 2: embed every note

Write `applyEvent` in `vectors/store.mjs`:

```js
// Applies one event to the vectors table. Returns 'ignored' for a type it doesn't know, 'unchanged' for
// an event no newer than the row's version (a repeat, or one delivered late), and 'applied' when it
// wrote. A delete writes a tombstone at the event's version: deleted, with no embedding. A create or
// update embeds the note's document (documentOf, kind 'document') and writes it with the embedder's
// name as model. Read the row's version first, so a stale event costs no call to the embedder; then
// write with INSERT ... ON CONFLICT ... WHERE note_vectors.version < excluded.version, so an event
// that became stale while it was being embedded still can't overwrite a newer one. Event ids are
// strings: compare them as numbers. An error from the embedder is thrown, with nothing written, so the
// bus keeps the event and tries it again.
//
// TODO (Step 2).
export async function applyEvent(pool, embedder, event) {
  throw new Error('applyEvent: not written yet (Step 2)');
}
```

```bash
VECTOR_TESTS=1 node --test --test-name-pattern='applyEvent|tombstone' test/ch42.test.mjs
```

The tests use the fake embedder. Each word adds a fixed, random-looking direction to its vector, so texts that share words land near each other, and a short list of synonyms stands in for meaning. It also records every call, so the tests can check that a stale event costs no call to the model.

<details><summary>Hint 1: the version, compared as a number</summary>

Event ids are strings, because a `bigserial` can outgrow what JSON numbers hold exactly (Chapter 26). Compare `BigInt(current.version) >= BigInt(event.id)`; as text, `'9' > '10'`. Then embed `documentOf(event.note)`, and write with `ON CONFLICT (note_id) DO UPDATE ... WHERE note_vectors.version < excluded.version`, passing the vector as `toSql(vector)` cast with `::vector`. `rowCount` says whether the guard let it through.

</details>

### Step 3: exact and approximate

Write `exactSearch` and `annSearch`:

```js
// The k notes of ownerId's nearest to vector, exactly: every one of the owner's live notes is compared,
// by cosine distance (<=>), and sorted, nearest first, ties by note id. Returns [{ noteId, similarity }],
// where similarity is 1 minus the distance. SET LOCAL enable_indexscan = off, for this one transaction,
// keeps the planner off the HNSW index, whose answer is only approximate. On this lab's Postgres 16 the
// tie-break on note_id does that too, but from Postgres 17 on it doesn't.
//
// TODO (Step 3).
export async function exactSearch(pool, { ownerId, vector, k = 10 }) {
  throw new Error('exactSearch: not written yet (Step 3)');
}
```

```js
// The k notes of ownerId's nearest to vector, through the HNSW index: ORDER BY the distance alone, so the
// index can serve it, LIMIT k. efSearch, a whole number from 1 to 1,000, sets hnsw.ef_search for this
// transaction only, with set_config(..., true): how many candidates the graph search keeps. Higher finds
// more of the true nearest, and costs more time. Returns [{ noteId, similarity }], nearest first.
//
// TODO (Step 3).
export async function annSearch(pool, { ownerId, vector, k = 10, efSearch = 40 }) {
  throw new Error('annSearch: not written yet (Step 3)');
}
```

```bash
VECTOR_TESTS=1 node --test --test-name-pattern='exactSearch|annSearch|ef_search' test/ch42.test.mjs
```

The tests load 3,000 vectors, compare `exactSearch` with a brute force in JavaScript, replay each search's transaction with `EXPLAIN` to check which index it used, and measure recall at two settings of `ef_search`.

<details><summary>Hint 1: settings for one transaction</summary>

Both run inside `inTransaction(pool, async (client) => ...)`. `SET LOCAL enable_indexscan = off` lasts until the transaction ends. A parameter can't go in `SET`, so `annSearch` calls `set_config('hnsw.ef_search', ..., true)` with the value as a parameter: `true` means local to the transaction. A plain `SET` would stay on the pooled connection, for whoever borrows it next.

</details>

<details><summary>Hint 2: an order the index can serve</summary>

The HNSW index can only produce rows in order of the distance itself: an `ORDER BY` on `embedding <=>` the query vector alone, then `LIMIT`. Add a second sort key, such as `note_id`, and the lab's Postgres 16 must sort every row instead, which is exact and slow. That's fine for `exactSearch`, and wrong for `annSearch`. From Postgres 17 on, the planner can walk the index and sort only the ties, so there a second key alone doesn't make a search exact: turning index scans off does.

</details>

### Step 4: real embeddings, and the benchmark

Start the service against your own notes, with the app, the relay and the search service running as in Chapter 35: the relay brings the vectors service its events, and hybrid search and titles come from the search database. Create the vectors database, embed the notes you already have, and start the service:

```bash
psql postgres://postgres:dev@localhost:5442/postgres -c 'CREATE DATABASE notes_vectors'
DATABASE_URL=postgres://localhost/notes_dev VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors node vectors/backfill.mjs
VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors SEARCH_DATABASE_URL=postgres://localhost/notes_search node vectors/server.mjs
```

Then measure exact search against HNSW, first on 50,000 synthetic vectors, then on this book's paragraphs, embedded by EmbeddingGemma. The table above used 1,993 of them: 100 were *held out*, kept out of the table to serve as queries, so 1,893 were stored. The book has grown since, to about 3,900 at the end of 2026. At 1 to 5 a second, embedding them takes between a quarter of an hour and an hour:

```bash
CORPUS=synthetic VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/postgres node vectors/bench.mjs
CORPUS=book VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/postgres node vectors/bench.mjs
```

The book's paragraphs are embedded once and kept in `vectors/.bench-cache/`, saved every 320, so you can stop the run and start it again. Record both tables in your write-up, with how long the embedding took on your laptop.

### Step 5: fuse two rankings

Write `reciprocalRankFusion` in `vectors/hybrid.mjs`:

```js
// Reciprocal rank fusion: each list gives each of its ids weight / (k + rank), rank counting from 1, and
// an id's score is the sum over the lists it's in. An id repeated within one list counts at its first
// rank only. k (60 in the method's paper) damps the difference between the first few ranks. weights
// defaults to 1 for every list. Returns [{ id, score, ranks }], best first, where ranks holds the id's
// rank in each list, or null; ties go to the id with the better best rank, then to the smaller id.
// Throws a RangeError for a negative k, or weights of the wrong length.
//
// TODO (Step 5).
export function reciprocalRankFusion(lists, { k = 60, weights = lists.map(() => 1) } = {}) {
  throw new Error('reciprocalRankFusion: not written yet (Step 5)');
}
```

```bash
node --test --test-name-pattern='reciprocalRankFusion' test/ch42.test.mjs
```

### Step 6: hybrid search

Write `hybridSearch`:

```js
// One owner's hybrid search for q: the top `candidates` from searchNotes (BM25, on the search service's
// database) and from annSearch (on the vectors database, with q embedded as a query), fused with
// reciprocalRankFusion (keyword list first), cut to limit. The two run in parallel: BM25 doesn't wait
// for the embedding, nor the embedding for BM25. Returns { results: [{ noteId, score, keywordRank,
// semanticRank }] }. An empty q, or one BM25 finds nothing for, still gets the semantic list.
//
// TODO (Step 6).
export async function hybridSearch({ searchPool, vectorsPool, embedder, ownerId, q, limit = 10, candidates = 50, efSearch = 40, k = 60 }) {
  throw new Error('hybridSearch: not written yet (Step 6)');
}
```

```bash
VECTOR_TESTS=1 node --test test/ch42.test.mjs
```

All 11 pass. The hybrid test sends four notes through the outbox, the relay and the in-memory bus into both indexes, then asks two questions. "When does my plane depart?" shares no word with the flight note, so BM25 finds nothing, while the fake embedder's synonyms put the flight note first. "TP 1351" is first in both lists, so it scores 2/61.

<details><summary>Hint 1: in parallel</summary>

`Promise.all` of `searchNotes(searchPool, { ownerId, q, limit: candidates })` and the query's embedding followed by `annSearch(vectorsPool, { ownerId, vector, k: candidates, efSearch })`. Fuse `[keyword.results.map((r) => r.noteId), semantic.map((r) => r.noteId)]`, keyword first, cut to `limit`, and read each result's two ranks from `ranks`.

</details>

### Step 7: compare the three searches on your notes

The vectors service still runs the code it started with in Step 4, so restart it to load your `hybridSearch`. Then ask the same questions three ways, as the gateway would, with your user id:

```bash
U=$(psql -tA notes_dev -c "SELECT id FROM users WHERE email = 'ada@example.com'")
curl -s -H "x-user-id: $U" 'localhost:8083/search?q=plane+depart' | node -pe 'JSON.parse(require("fs").readFileSync(0)).results.map((r) => r.title)'
curl -s -H "x-user-id: $U" 'localhost:8084/search/semantic?q=plane+depart' | node -pe 'JSON.parse(require("fs").readFileSync(0)).results.map((r) => r.title)'
curl -s -H "x-user-id: $U" 'localhost:8084/search/hybrid?q=plane+depart' | node -pe 'JSON.parse(require("fs").readFileSync(0)).results.map((r) => r.title)'
```

Try five questions of your own: one in other words than the note's, one with a code or a name, one that should find nothing. Write down which search got each one right.

## Break it

1. **Leave the setting on the connection.** In `annSearch`, pass `false` as `set_config`'s last argument. The index test fails with `the connection goes back to the pool with the default: SET LOCAL, or set_config(..., true)` and `'7' !== '40'`: the next borrower of that connection searches with your setting.
2. **Give the index a tie-break.** In `annSearch`, order by the distance, then `note_id`. Two tests fail. The index test fails with `the approximate search must use the HNSW index:`, followed by a plan of `Sort` over `Seq Scan on note_vectors`: every row was compared and sorted. And the recall test fails, because a search that reads every row finds the true nearest even at `ef_search` 10.
3. **Compare versions as text.** In `applyEvent`, compare `current.version >= event.id` without `BigInt`. The first store test fails with `event ids are bigint strings: compare them as numbers, not as text`: event 10,000,000,000,000,001 sorted before event 12.

## Check

**1. Why do the query and the document get different prefixes before they're embedded?**

<details><summary>Answer</summary>

A question and the passage that answers it are different kinds of text: short, and often worded as a question, against long and declarative. A retrieval model is trained on such pairs with a marker saying which side each text is, so a query lands near the documents that answer it, rather than near other questions. Embedding both sides the same way still works, but worse: the model card's prefixes are part of how the model was trained.

</details>

**2. Exact search over 50,000 vectors took 164 ms, and HNSW about 2.5. What did HNSW give up, and how do you know how much?**

<details><summary>Answer</summary>

It gave up the guarantee of finding the true nearest: it follows links through a graph and stops when its candidates stop improving, so it can miss a neighbor its path never reached. Recall@10 measures how much: run the same queries both ways, and count how many of the exact top ten the index found. The lab's benchmark shows recall rising with `ef_search`, from 0.58 at 10 to 0.99 at 80 on the synthetic vectors, while the time per query barely moves.

</details>

**3. Why does `annSearch` set `ef_search` with `set_config(..., true)` rather than `SET`?**

<details><summary>Answer</summary>

The pool lends the same connection to one request after another. A plain `SET` changes the connection for the rest of its life, so whichever request borrows it next searches with the earlier caller's setting. `set_config` with `true`, like `SET LOCAL`, lasts until the transaction ends, so the connection goes back to the pool as it came.

</details>

**4. A user searches for the error code `ERR_TLS_CERT_ALTNAME_INVALID`. Which search finds the note about it, and why does hybrid search still find it?**

<details><summary>Answer</summary>

BM25: Postgres reads the code as five words that must appear together (err, tls, cert, altnam, invalid), a phrase only that note holds, so it ranks first. An embedding model has no special meaning for the string, so its vector lands somewhere vague, near other notes about errors or TLS, and the right note may rank tenth or not at all. Reciprocal rank fusion gives the note 1/61 for its first place in the BM25 list. With k at 60, a note anywhere in the top 50 of both lists beats a lone first place (2/110 is more than 1/61), but every note in the BM25 list must hold the phrase, so the right note stays at or near the top of the fused list.

</details>

**5. You switch from EmbeddingGemma to Gemini Embedding. What must happen to the vectors already stored, and how would you do it without downtime?**

<details><summary>Answer</summary>

Every vector must be embedded again: vectors from two models live in different spaces, and a query embedded by one can't be compared with documents embedded by the other. Do it as Chapter 35 rebuilt its index: build a new table beside the old one, have the service write each new event to both, backfill the new table from a snapshot, then swap which table answers searches, in one transaction.

</details>

## Hard problems

**1. HNSW from scratch.** Write an HNSW index in JavaScript: layers chosen at random for each insert, `m` neighbors per node chosen among the closest, and a search with `ef` candidates. Done when, on the benchmark's synthetic vectors, your index reaches recall@10 of at least 0.95 at some `ef`, your write-up compares its build time and query time with pgvector's, and you can say what `m` and `ef` each trade.

<details><summary>Answer</summary>

Give each new node a top layer drawn from an *exponential distribution*, where each step up is rarer by the same factor, so each layer up holds about 1/m as many nodes: `Math.floor(-Math.log(1 - Math.random()) / Math.log(m))` draws one. Insert by searching from the top with a candidate list of size 1 down to the node's top layer, then with `ef_construction` candidates on each layer below, linking the node to `m` of the closest it found, and trimming any neighbor that now has too many links.

Which `m` matters. Take the closest only, and each cluster links mostly to itself, so a search that starts in the wrong one can hardly get out. The paper's rule, which pgvector follows, goes through the candidates from the nearest, and skips one that's nearer to a neighbor already chosen than to the new node. If there's room left at the end, it takes the skipped ones too. Built both ways on the benchmark's 50,000 vectors, with `m` at 16, recall@10 at `ef` 80 was 0.993 with the rule and 0.795 without it, and without it only an `ef` of several hundred passed 0.95.

Search is the same descent, with `ef` candidates at the bottom. Each search keeps two *priority queues*, lists that always hand you the item at one end of an order, as Chapter 35's heap does. Candidates to visit come nearest first; the best results so far come farthest first, since that's the one to drop when a better one arrives. Those two are where most bugs hide.

</details>

**2. Smaller vectors.** Store a second copy of each note's vector at 256 dimensions with `truncate`, and pgvector's `halfvec` type at 16 bits a number. Done when your write-up shows, for the book's paragraphs, the index size and recall@10 of the 768-dimension, 256-dimension and 16-bit versions, with the exact 768-dimension search as the truth.

<details><summary>Answer</summary>

256 dimensions is a third of the storage and of the work per comparison; the model card's benchmark loses about 1.5 points of its score. `halfvec` halves the bytes, and keeps about three significant digits of each number, finer than most differences between neighbors, so recall usually moves little: measure it. A common pattern combines them: search a small, compressed index for 100 candidates, then re-score those with the full vectors, which recovers most of the lost recall for little cost.

</details>

**3. Two models.** Embed your notes with Gemini Embedding as well, in a second table, and ask the same 10 questions of both. Done when your write-up lists, for each question, the top 3 notes from each model, says which you'd ship, and gives the cost of embedding your notes and of 1,000 queries a day at Gemini's price. Embed only notes whose text is public, if you use the free tier.

**4. A semantic cache.** Chapter 41's Hard problem 4 cached answers by exact question. Cache them by meaning instead: embed each question, and answer from the cache when a past question about the same note is nearer than a threshold. Done when your write-up shows, for 20 pairs of questions you wrote, which the cache matched, and the threshold that matched every paraphrase without matching any different question, if there is one.

<details><summary>Answer</summary>

There usually isn't a clean threshold: "When does the flight leave?" and "When does the flight land?" are close in meaning and need different answers. A semantic cache trades correctness for cost, so it suits questions whose answers can be slightly off, and needs Chapter 44's evals to measure how often it's wrong.

</details>

**5. Design drill: a new model without downtime.** Design the switch from one embedding model to another for a billion vectors: the backfill's cost and time, both models serving during the move, and how queries choose which index to ask. Done when your design names the order of steps, what a query does at each step, and how you'd roll back; compare it with Chapter 35's reindex.

<details><summary>Answer</summary>

Write new events to both indexes, backfill the new one from a snapshot, with the old one answering every query; then send a small share of queries to the new one and compare their results, as a canary; then switch, keeping the old index until you're sure. A query must be embedded by the model of the index it asks, so the switch is per query, never per vector. A billion vectors at, say, 2,000 embeddings a second is about six days of embedding, so the backfill is rate-limited and resumable.

</details>

## Write-up

In `notes/ch42.md`, write three things. First, what an embedding is and how HNSW finds neighbors, in your own words, without code. Second, your two benchmark tables from Step 4, with one sentence on the `ef_search` you'd choose and why. Third, your five questions from Step 7, which search got each right, and what that tells you about when each search fails.

## At work

For a search box or recommendations at work:

1. Find whether it matches words, meanings, or both, and how it merges them if both.
2. Find which embedding model it uses, and what would happen to the stored vectors if that model changed.
3. Find how it measures whether the results are good, and how often anyone looks.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find user content sent to an outside embedding service under terms that let it be kept or used, raise it through your team's usual channel, never in this repo.
