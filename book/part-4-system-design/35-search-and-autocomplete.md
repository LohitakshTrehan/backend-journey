# 35 · Search and autocomplete: inverted indexes, BM25 and an index fed by events

A search engine is an inverted index, a ranking formula and a lot of care about what counts as a word. In the first week you'll build one in Go, with BM25 ranking, phrases, merging segments and an autocomplete trie (a prefix tree); in the second, you'll give the notes app a search service on Postgres full-text search, fed by Chapter 26's events and rebuilt without a moment of downtime.

## You already know the search box

You've built search boxes: an input, a debounce, a list of results with the matching words in bold. Each part has a server side.

| On the frontend | On the server |
| --- | --- |
| `notes.filter((n) => n.body.includes(q))` | An inverted index: from each word to the documents that hold it, so a search never reads every document |
| `toLowerCase()` and `normalize('NFD')` before comparing | Analysis: splitting text into terms, folding case, and perhaps stemming "running" to "run" |
| Sorting results by how many times the word appears | Ranking with BM25: rare words count more, repeats count less and less, long documents are marked down |
| Ctrl+F highlighting every match | Positions in the index, and a snippet with the matches marked |
| Rendering that snippet with `innerHTML` | Escaping everything except the marks, or the note's own HTML runs in the page |
| A debounced autocomplete with `AbortController` | A trie, or a table of prefixes, that answers in microseconds |
| "Results may take a moment to appear" | The index's lag behind the database, which you measure |

## What a search engine does

Every search engine, from Postgres's full-text search to Elasticsearch, runs the same pipeline:

1. **Analyze** each document into terms: split it into words, fold case, and perhaps drop common words and reduce each word to a stem.
2. **Index** the terms: for each term, keep the list of documents that contain it, its *postings*, with where in each document it appears.
3. **Match** a query: analyze it the same way, and look its terms up in the index.
4. **Rank** the matches with a formula such as BM25, and keep the best few.
5. **Show** a page of them, with a snippet of each and the matched words marked.

The first week's lab builds steps 1 to 4 by hand. The second week uses Postgres for all five, and adds what production needs: keeping the index in step with the notes, rebuilding it, and measuring how far behind it is.

## Analysis: what counts as a word

The index can only find what analysis puts in it, and a query only matches terms analyzed the same way. Three common choices:

**Exact words, lowercased.** The Go lab's `Tokenize` splits on anything that isn't a letter or a digit, and lowercases. It joins an apostrophe inside a word, so "don't" becomes "dont". A *combining mark*, a character drawn on the letter before it, stays in its word too: Hindi and Tamil write most of their vowels that way.

- Example: "Running whales" becomes `running` and `whales`.
- Pros: simple, predictable, and the same rule for every language that puts spaces between words.
- Cons: a search for "whale" misses "whales". On the lab's corpus of twelve books, the Go engine matched only paragraphs with the exact word "whales", while Postgres matched 886 paragraphs for it, because it also matched "whale".

**Stems and stop words.** Postgres's `english` configuration reduces each word to its stem with the Snowball stemmer, and drops stop words such as "the" and "and".

- Example: `to_tsvector('english', 'The Running whales')` gives `'run':2 'whale':3`. "Ran" stays "ran": a stemmer cuts endings, it doesn't know irregular verbs. The result is a *tsvector*, Postgres's type for an analyzed text. It holds the text's *lexemes*, as Postgres calls the words that analysis leaves, each with its positions. A search becomes a *tsquery*: lexemes joined by operators such as "and", "or" and "not".
- Pros: one form of each word matches the others, and the index is smaller without the commonest words.
- Cons: stems can merge words that differ ("universe" and "university" both become "univers"), and a query made only of stop words matches nothing. In the lab's comparison, a search for "the" found 0 paragraphs in Postgres. Its parser also skips whatever looks like an HTML tag. In a note that says `Array<string>`, the word "string" isn't in the index.

**Trigrams.** Postgres's `pg_trgm` splits a word into every run of three characters, with spaces added at its ends, so "sherlock" holds `"  s"`, `" sh"`, `"she"`, `"her"` and so on, and two words are similar if they share many.

- Example: a search for "sherlok" finds "sherlock" with a similarity of 0.55. Between them, the two words have 11 different trigrams, and they share 6 of them.
- Pros: it tolerates typos, and also answers `LIKE '%lock%'` from an index.
- Cons: it compares spelling, not meaning, and its index is bigger and slower to build: a trigram index on the lab's paragraphs, built once by hand outside `cmd/compare`, took 17 MB and 4.9 seconds, against 5.3 MB and about 0.6 seconds for the tsvector's GIN index. GIN is Postgres's inverted index: a postings list for each lexeme.

Languages without spaces between words, such as Chinese and Japanese, need a different tokenizer altogether, and accents need a choice: is "café" the same term as "cafe"? Postgres's `unaccent` extension folds them together; the Go lab keeps them apart. Even "é" alone can be two terms. Unicode can store it as one character, or as an "e" and a combining accent, and the two look the same on screen. *Normalization* turns both into one form, most often the one called NFC, as `text.normalize('NFC')` does in JavaScript. The lab's `Tokenize` skips that step, because Go's standard library has no function for it, so it treats them as different terms.

## The inverted index

An inverted index turns a document's list of words inside out: for each term, the documents that contain it, and the positions where it appears. Three documents make this index:

| Document | Text |
| --- | --- |
| a | The quick brown fox jumps over the lazy dog. |
| b | A fox, a FOX: foxes don't sleep. The fox's den. |
| c | Lazy dogs sleep all day |

| Term | Postings: document, then positions |
| --- | --- |
| `fox` | a: 3; b: 1, 3 |
| `lazy` | a: 7; c: 0 |
| `sleep` | b: 6; c: 2 |
| `the` | a: 0, 6; b: 7 |

A search for "lazy fox" reads two postings lists, however many documents there are. Positions answer two more questions: whether words appear next to each other, for a phrase, and where they are, for a snippet. Real engines compress postings hard: they store each document number as the difference from the one before, in as few bytes as it needs. The lab keeps plain Go slices, which is why the reference's index of 39,687 paragraphs took about 86 MB of memory, where Postgres's table of the same paragraphs, tsvectors included, took 27 MB, and its GIN index 5.3 MB.

An index built one document at a time has to grow. Lucene, the library inside Elasticsearch, OpenSearch and Solr, does it the way Chapter 16's log-structured store did: new documents go into a buffer in memory, the buffer is written out as an immutable *segment*, and segments are merged in the background (Ref: DDIA: chapter 3 page 78-79). The lab copies that shape:

- `Add` puts a document into the buffer, which searches read straight away. When the buffer holds 1,000 documents, `Flush` seals it into a segment.
- A sealed segment's postings never change. A delete only marks the document as a *tombstone* beside them, and searches skip it; Lucene keeps these marks in a separate live-docs file.
- An update is a delete plus an add: the old version becomes a tombstone, and the new one goes into the buffer. Tombstones count toward the 1,000 too, or saving one note over and over would grow the buffer forever.
- `Merge` copies the live documents of every segment into one new segment, numbered afresh, and drops the tombstones with the old segments.

Lucene makes the buffer searchable only at a *refresh*, which Elasticsearch runs every second by default on a shard searched in the last 30 seconds, so a new document takes up to a second to appear. The lab's buffer is a Go map it can search directly, so it skips that step. Lucene also counts deleted documents in its statistics until a merge removes them, so scores shift a little after a merge; the lab counts live documents only.

Where can the index live? Three choices:

|  | In the app's memory (week 1) | In Postgres, a GIN index (week 2) | A search engine: Elasticsearch, OpenSearch |
| --- | --- | --- | --- |
| Example | The Go `Index` | `tsvector` column, GIN index, `@@` (does this tsvector match this query?) | A Lucene index per shard, on disk |
| Pros | Fastest; you control every detail | No new system; transactions, backups and joins as usual | Built for search: analyzers for many languages, relevance tuning, sharding and replicas |
| Cons | Lost on restart unless saved; one machine's memory | Built-in ranking (`ts_rank`) has no corpus statistics, so BM25 must be computed in SQL, as week 2 does; fewer analyzers; it shares the database's CPU | Another system to run, with its own copy of the data to keep in step |

## Ranking with BM25

A search that matches 2,757 notes is useless unless the best ten come first. BM25, from the Okapi system of the 1990s, is the default ranking in Lucene, and so in Elasticsearch and OpenSearch. The BM is for *best match*, and 25 is its number in a series of formulas. It scores a document by adding up, for each query term it contains, two factors.

**IDF, the inverse document frequency: how much the term is worth.** A term in few documents tells you more than a term in most of them:

```
IDF(term) = ln(1 + (N - df + 0.5) / (df + 0.5))
```

`N` is the number of documents and `df` how many contain the term. In the three documents above, "quick" is in one, so its IDF is 0.981; "fox" and "lazy" are in two, so theirs is 0.470. This is Lucene's form, which is never negative, even for a term in every document.

**TF, the term frequency: how much the repeats count.** More uses of a term in a document count for more, but less and less, and a long document is marked down, since it has more room for any word:

```
TF(tf, len) = tf * (k1 + 1) / (tf + k1 * (1 - b + b * len / avgLen))
```

`tf` is how many times the term appears in the document, `len` the document's length in terms, and `avgLen` the average length. With the usual `k1 = 1.2` and `b = 0.75`, in a document of average length, one use scores 1.000, two 1.375, three 1.571, ten 1.964, and a hundred 2.174: the score approaches `k1 + 1`, 2.2, and never reaches it. `k1` sets how fast repeats stop counting, and `b` how much length matters, from 0 (not at all) to 1 (fully).

Here is that curve for a document of average length, and for one twice as long. Move **k1**, and watch how soon repeats stop paying. Move **b**, and only the long document changes.

![The tenth use of a word adds far less than the second](../images/ch35-bm25-curve.png)

*[Click here to play with this interaction](../assets/ch35-bm25-curve/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9544508a-d865).*

A document's score is the sum of IDF times TF over the query's terms. In the three documents, with an average length of 8 terms:

- "fox": b scores 0.604 and a 0.447. b says "fox" twice; its TF is 1.285, where one use in a document of average length gives 1.000: the second use adds less than the first.
- "lazy": c scores 0.555 and a 0.447. Both say it once, but c has 5 terms and a has 9.
- "quick fox": a scores 1.380, because it has the rare "quick" as well.

Lucene drops the `(k1 + 1)` factor, since it multiplies every score by the same number and so changes no order. BM25 has variants, such as BM25F, which scores each field (a title, a body) with its own length and weight; the notes service makes a title word count twice, a simple stand-in for it.

Three ways to rank, from the simplest:

- **Count matches.** Postgres's `ts_rank` scores by how often the query's words appear, and `ts_rank_cd` also by how close together they are. Example: `ORDER BY ts_rank(tsv, query) DESC`. Pros: built in, nothing to keep. Cons: the Postgres documentation says it plainly: the ranking functions don't use any global information, so a common word counts as much as a rare one, and a score means nothing outside its own query.
- **BM25,** the lab's choice in both weeks. Pros: the standard, well understood, and cheap given the statistics. Cons: it needs the statistics (N, the average length, each term's df), and knows nothing of meaning: "car" doesn't match "automobile".
- **Learned and semantic ranking.** An *embedding* is a list of numbers that a model computes from a text, so that texts with close meanings get close lists (nothing to do with Chapter 17's nested documents). Comparing the lists finds documents by meaning, and a learned model can then reorder the top results. Example: a search for "car" finds a note about an "automobile", because their embeddings are close. Chapter 42 combines vector search with this chapter's BM25 as *hybrid search*, by merging the two ranked lists. Pros: it finds what keywords miss. Cons: models to run, and rankings that are harder to explain.

## The best k, with a heap

A query can match thousands of documents and a page shows ten. Sorting every match costs O(n log n). Keeping a *min-heap* of the best `k` so far costs O(n log k). A heap is a binary tree, kept in an array, in which no item is smaller than its parent, so the smallest is always at the root. Here the root is the worst of the ten kept. Each new candidate is compared with the root, and replaces it only if it's better. Most of 2,757 matches cost that one comparison; one that gets in moves down past at most three others. The lab's `topK` does this with Go's `container/heap`. Ties need a rule, or the order of equal scores changes from run to run: the lab orders them by ID.

## Phrases

A phrase query, such as `"new york"`, needs the terms next to each other and in order. The postings say where: a document matches if "new" is at some position p and "york" at p + 1. The lab's `Phrase` walks the first term's postings, finds each document in the other terms' lists, and counts the positions where the whole phrase lines up. It scores like Lucene's phrase query: the phrase's IDF is the sum of its terms', and its TF uses the number of times the phrase appears.

## Autocomplete

Autocomplete answers on every keystroke, so it has a budget of a few milliseconds, and it ranks completions by what people want, not by what documents say. Four ways to build it:

**A prefix query on the index.** Example: `SELECT word FROM words WHERE word LIKE 'sher%' ORDER BY docs DESC LIMIT 5`, with a B-tree on `word text_pattern_ops`. A plain B-tree on text is normally sorted by a language's rules, which Postgres can't use for `LIKE`; this one is sorted character by character. Or `to_tsquery('sher:*')` against a GIN index, where `:*` matches every lexeme that starts with those letters. Pros: nothing new to build or keep. Cons: ranking by popularity reads every match: a one-letter prefix matches thousands of words. In the lab's comparison it took 0.2 to 2 ms in Postgres, against 1 to 27 µs for the trie.

**A trie that keeps the top completions at each node,** the lab's choice. Each node stands for a prefix, and holds the `k` heaviest terms below it, so a suggestion is a walk down the prefix, then a copy of that node's list. Example: the node for "sher" holds `sherlock (96), sherburn (12), sherry (11)`. Pros: O(prefix length), whatever the number of terms. Cons: every node keeps a list, so memory grows with k; and adding weight to a term updates every node on its path. Lowering a weight is harder: a term that drops out of a node's list must be replaced by the next heaviest below that node, which a list of only k can't know (Hard problem 5 needs it).

Here is a small trie of five words, weighted by how often people searched for them. Press **Type a letter** and **Delete a letter**, and follow the one list that's read. Then press **65 people search "season"**, and count the lists that change.

![Each letter leads to a list that's already sorted](../images/ch35-trie-lists.png)

*[Click here to play with this interaction](../assets/ch35-trie-lists/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9544508a-d865).*

**A table of prefixes, built offline.** Example: every night, a batch job reads the day's query log and writes each prefix's top ten into a key-value store or a Redis sorted set. Pros: the fastest reads, and the answers for short prefixes can be cached by a CDN (Chapter 36), since they're the same for everyone. Cons: suggestions lag by a day, and every prefix of every query is a row.

**Fuzzy matching.** Example: pg\_trgm's `word % 'sherlok'`, where `%` is true for words whose similarity is above a threshold, 0.3 by default. Or Lucene's *automaton*: a small state machine, made from the query, that accepts every word within an edit or two of it. Lucene runs it over a structure much like a trie of the terms, so it skips whole branches that can't match (Ref: DDIA: chapter 3 page 88). An edit adds, removes or changes one letter: "sherlok" is one edit from "sherlock". Pros: typos still find something. Cons: slower than an exact prefix, and the more edits allowed, the more junk comes back.

Weights matter as much as the structure. The lab weighs each word by how many paragraphs contain it, so "what" leads for "wh". A product weighs suggestions by its query log: how often people searched for each phrase, recently, perhaps for this user. On the frontend, debounce the input, cancel a stale request with `AbortController` when the user types again, and cache each prefix's answer, so backspacing costs nothing.

## Search at scale

One machine's index stops being enough when the documents or the queries outgrow it. Search engines split the index into shards, two ways (Ref: DDIA: chapter 6 page 206-209):

- **By document,** as Elasticsearch does: each shard indexes its own documents, and a query goes to every shard, then the best results are merged. Pros: a write touches one shard. Cons: every query asks every shard, and each shard's BM25 statistics come from its own documents only. Elasticsearch's default search type scores with each shard's local term and document frequencies; `dfs_query_then_fetch` first gathers them from every shard, which is more accurate and slower.
- **By term:** each shard holds the postings of some terms. Example: shard 1 holds the terms from a to m, shard 2 the rest. Pros: a query asks only the shards that hold its terms. Cons: a document with 300 terms writes to many shards, and a popular term's shard is hot.

Jordan has no life's "Design Twitter Post Search" works through a sharded index under heavy writes.

## An index is a view derived from the database

The notes stay in the notes app's Postgres; the search index is a second copy, shaped for search. Keeping two copies in step is the real problem (Ref: DDIA: chapter 11 page 452-453). Four ways:

**Dual writes:** the app writes the note, then the index.

- Example: `await store.update(...)`, then `await search.index(note)`.
- Pros: the index is fresh at once, with no extra moving parts.
- Cons: a crash between the two writes loses the update in the index. Two concurrent updates can reach the database in one order and the index in the other, and the index keeps the older one forever, with no error anywhere.

**Events from an outbox,** the lab's choice. Chapter 26's outbox writes an event in the note's own transaction, a relay publishes it, and the search service applies it.

- Example: `note.updated` with id 40,123 arrives; the service writes the note into its index, unless it already has id 40,123 or newer.
- Pros: nothing is lost, the notes app doesn't know the index exists, and the index can be rebuilt.
- Cons: the index lags by the relay's poll plus the bus, about 60 ms in the lab; and every event must be safe to apply twice and out of order.

**Change data capture of the tables themselves:** read the notes tables' changes from the write-ahead log, as Debezium does. Chapter 26's CDC relay read the log too, but only for the outbox table.

- Example: a relay streams every change to `notes` and `note_tags` as it commits.
- Pros: no outbox table, and even writes that skip the app reach the index.
- Cons: the events are changed rows of `notes` and `note_tags`, not events such as `note.updated`, named for what the app did. So the index must know the database's tables, and a migration can break it. And if the reader stops, its replication slot keeps the log growing (Chapter 26).

**Rebuild in a batch:** recompute the whole index from the database every night (Ref: DDIA: chapter 10 page 411-412).

- Example: a cron job reads every note and writes a fresh index.
- Pros: the simplest thing that's always consistent, once a night.
- Cons: up to a day stale, and a full read of the database every time.

Applying events safely takes two rules you met in Chapter 26's history service:

- **A version per document.** Each row records the id of the newest event it reflects, and a write only replaces a row with a lower version. An event that arrives twice, or after a newer one, changes nothing.
- **Tombstones.** A delete doesn't remove the row: it keeps it, marked deleted, with the delete's version. Otherwise a late update for the deleted note would bring it back.

## Rebuilding the index without downtime

Sooner or later the index must be rebuilt: a new field, a different stemmer, a fixed bug in the analysis, or simply an index you no longer trust. Three ways:

**Rebuild in place.** Example: `TRUNCATE` the index, then reload it. Pros: simple. Cons: searches find nothing, then a part, for as long as the reload takes: about 50 seconds for the lab's 40,000 notes.

**Build beside it, then swap,** the lab's choice, and Elasticsearch's with an *alias*: a second name for an index, which one request can move to another index. A *generation* is one complete build of the index, with its own number. Example: build generation 2 while generation 1 answers searches, then point searches at generation 2 in one transaction. Pros: searches always see a complete index, and the old one stays a while, for queries that started on it. Cons: twice the storage during the build, and the new generation must not miss the writes that happen while it's built.

**Migrate gradually.** Example: send 1% of users to the new index, compare, then more (Ref: DDIA: chapter 12 page 496-497). Pros: every step can be undone. Cons: both indexes take every write until the end.

The hard part of the swap is the writes during the build. A new index is a snapshot of the database plus every change after it, and the snapshot has to line up with the change log (Ref: DDIA: chapter 11 page 455). The lab's `reindex` keeps the order that makes this work:

1. Create generation N + 1's table and mark it *building*, in a committed transaction. From then on, `applyEvent` writes every event to the live generation and to the building one.
2. Then read the notes database in one `REPEATABLE READ` transaction, whose queries all see the data as it stood at its first query (Chapter 21): that's the snapshot. Write every note in it into the new generation, each with its version: the id of its newest note event in that snapshot.
3. Swap: in one transaction, the live generation becomes *retired* and the new one *live*.

![A reindex builds the next generation beside the live one, then swaps](../images/ch35-reindex.png)

Why nothing is lost: an event the consumer applied before the mark was for a write that had committed before the mark, so it's in the snapshot. An event applied after the mark reaches the new generation directly. A write the snapshot predates arrives as an event with a higher version, and wins whichever comes first; a write the snapshot includes arrives with the same version, and changes nothing. Take the snapshot before the mark, and a write that commits in between, and is applied before the mark, is in neither: the new index silently lacks it.

A reindex can also die halfway, or lose its lock. Two rules make that harmless:

- **Clean up in one transaction.** The next reindex deletes the half-built generation's row, and drops its table. Between the two, the row names a table that's gone, and `applyEvent` fails on every event, so a crash there would stop the live index too. The delete goes first, because it waits for the events on their way: `applyEvent` reads the rows `FOR KEY SHARE`. Until that event commits, another transaction can change a generation's status, but can't delete its row.
- **Swap on the lock's connection.** An advisory lock belongs to a connection, and Postgres frees it when that connection dies. A second reindex may then start, drop the first one's generation, and build its own under the same number. If the first one could still swap, through another connection, searches would read a half-full index.

The next picture puts one write through both orders. Slide **When the write commits** along: a dot on the grey means the snapshot has the write, or its event reaches the new index. In the lab's order, there's no place to lose it.

![Snapshot first, and a write can fall between the two](../images/ch35-mark-first.png)

*[Click here to play with this interaction](../assets/ch35-mark-first/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9544508a-d865).*

The version comes from a fact Chapter 26 built in: a note and its outbox row commit in the same transaction, and two writes to one note take its row lock in turn. So in any snapshot, a note's state is exactly what its newest visible note event says, and that event's id is its version. Only note events count: Chapter 36's attachment events name a note without taking its row lock, so one can take a newer id while an update to the note is still open. Counted, that id would become the version of the note's old text. The update's own event has a smaller id, so the new index would refuse it as old, and keep the old text. The usual recipe records one position in the change log for the whole snapshot (Ref: DDIA: chapter 11 page 455); per-note versions do the same job here, because the events carry ids that order the writes to each note.

How searches find the live generation is a choice too:

- **A pointer row,** the lab's choice: `search_generations` says which table is live, and each search reads it first. Pros: the swap is an `UPDATE`, which waits for nothing. Cons: an extra query per search, and a search that read the old pointer may still read the old table, so it can't be dropped at once. If two reindexes finish between the two reads, the old table is gone, and the search reads the pointer again.
- **A view,** `CREATE OR REPLACE VIEW search_docs AS SELECT * FROM search_docs_2`. Pros: searches name one view. Cons: replacing it takes an exclusive lock, which waits for every running search and makes every new one wait behind it; a slow query then stalls the whole service.
- **A table rename** in one transaction. Example: `ALTER TABLE search_docs RENAME TO search_docs_old`, then `ALTER TABLE search_docs_new RENAME TO search_docs`. Pros and cons as for the view.

## BM25 in SQL

Postgres has the index and the statistics, so the service ranks with BM25 in SQL. Each generation is a table with a `tsvector` per note. Postgres can label each position in a tsvector with a letter from A to D, which it calls a weight. The service labels the title's words A and the body's B, so the ranking can tell them apart. The body's positions continue the title's, so a quoted phrase can also match the title's last word and the body's first. A GIN index on `(owner_id, tsv)` finds the matches; the `btree_gin` extension lets one GIN index cover the equality on `owner_id` too. Each user searches only their own notes, so the statistics are per owner: their number of notes, their average length, and how many of their notes hold each term.

The query is a chain of *common table expressions*, or CTEs: subqueries that `WITH` gives a name (Chapter 10), so that each later step can read them as if they were tables:

- `query`: the user's text through `websearch_to_tsquery`, which accepts what people type into search boxes: every word must appear, `"quoted words"` must appear together, `-word` must not, and `or` accepts either. People also paste things into a search box. Postgres refuses a NUL character, and its parser reads each dash before a word as a "not", so a divider of 32 dashes is too many for it. `cleanQuery` turns both into spaces first.
- `terms`: the query's distinct terms, read from its `querytree`, which leaves out the words excluded with `-`, so they never add to a score. An excluded word after `or`, as in `whale or -white`, leaves nothing: no index can list the notes without a word. Such a query ranks no notes.
- `stats`: the owner's number of live notes and their average length, from an index that also holds `len`. Postgres can then answer from the index alone, with Chapter 12's index-only scan. One thing can still send it to the table: an index entry doesn't say whether its row is an old version (Chapter 16). So vacuum marks a page *all-visible* once every transaction may see every row on it, and only for those pages does Postgres skip the table.
- `df`: for each term, how many of the owner's notes hold it, one GIN lookup each.
- `matched`: the owner's notes that match the query.
- `scored`: for each match, the sum over its terms of IDF times TF, with a title term counting twice.
- `page`: the best `limit`, after `offset`, with the total.

Then the outer query adds each result's title and a snippet.

Measuring it found a trap worth knowing. Since Postgres 12, a `WITH` query that the main query uses once is folded into it, so the planner can optimize the two together. Folded, the `df` subquery ran again for every term of every match: on an owner's 10,000 notes, a search for "said", which 2,757 of them contain, took 16 to 18 seconds. `AS MATERIALIZED` makes Postgres compute `stats` and `df` once each, and "said" took 56 to 66 ms; "whale", in 196 notes, went from 0.16 to 0.20 seconds to 14 to 20 ms. Reading the statistics from an index that includes `len`, instead of from the table, took that part from 17 ms to 2 ms. Read the plan whenever a query is slower than its parts.

## Snippets, highlights and pages

`ts_headline` returns a fragment of the document around the matches, with each match marked. It re-reads the whole document, so run it only on the page's ten rows. Its marks are a trap for a frontend: if they're `<mark>` and `</mark>`, and you render the result as HTML, the note's own text is HTML too. A note that contains `<img src=x onerror=alert(1)>` then runs its script in the reader's page (Chapter 7). `ts_headline` leaves out what its parser takes for a tag, but it doesn't recognize this one, so don't count on that. The lab marks matches with two control characters, U+0002 and U+0003, which it first removes from the note's own text (a JSON API lets a note contain them), escapes everything, then turns the control characters into `<mark>` and `</mark>`: the result is safe to render.

Pages have two designs:

- **An offset,** the lab's choice: `limit=10&offset=20`. Pros: simple, and users rarely go past page three. Cons: deep pages cost the most, since the query still ranks every match, and results move between pages as the index changes. Elasticsearch refuses `from` and `size` past 10,000 hits by default; the lab caps the offset at 1,000.
- **A cursor after the last result,** Elasticsearch's `search_after`, with a *point in time* that keeps the index as it was. Pros: deep pages cost the same as the first, and nothing moves. Cons: no jumping to page 7, and the point in time holds old segments while it lasts.

Counting every match costs as much as finding them. Elasticsearch counts exactly up to 10,000 hits by default, and reports "at least 10,000" beyond; the lab counts all of them, which is fine for one user's notes.

## How far behind the index is

An index fed by events is always a little behind, and a search service should say how far. Three measures:

- **Per event:** when it was applied, minus when it happened. The lab records the newest event's time and when it was applied, and `GET /search/status` reports the difference. It means little when no writes come in, so pair it with the time of the last event.
- **End to end:** write a probe note with a unique word, and time how long until a search finds it. `search/lag.mjs` does this. With the relay polling every 100 ms, the probes took 14 to 152 ms, with medians of 56 to 74 ms, in four runs: three of 30 to 40 probes, and one of 200 spread over a whole reindex of 40,000 notes.
- **Backlog:** how many events are waiting. After 40,000 notes were written at once, one consumer applied them in about 89 seconds, about 450 a second, so the last note waited about a minute and a half before it could be found.

## What the lab builds

Week 1 is `labs/ch35-search/`, a Go module. `tokenize.go` and `segment.go` are complete: the tokenizer, the types, `New` with its options, `Postings` and `Stats`. You write `Add`, `Delete`, `Flush` and `Merge` in `index.go`; `IDF`, `TF`, `Search`, `Phrase` and `topK` in `search.go`; and the trie's `Add` and `Suggest` in `trie.go`. `corpus/fetch.sh` downloads twelve books from Project Gutenberg, and `cmd/compare`, complete, runs the same queries on your engine and on Postgres.

Week 2 adds a `search/` service to the notes app, beside Chapter 26's `history/`, with its own database. `store.mjs` holds the schema's helpers, the query cleaner, the snapshot reader, the status and the highlighter, complete; you write `upsertNote`, `tombstone`, `applyEvent`, `searchNotes` and `reindex`. `app.mjs`, `server.mjs`, `reindex.mjs`, `seed.mjs` and `lag.mjs` are complete.

## Read alongside

**Core, this week:**

- **DDIA** chapter 3, "Full-text search and fuzzy indexes", page 88, and "Making an LSM-tree out of SSTables", page 78-79. Chapter 11, "Keeping Systems in Sync", page 452-453, and "Initial snapshot", page 455.
- **AlgoMaster** System Design: [Full-Text Search Engines](https://algomaster.io/learn/system-design/full-text-search-engines). System Design Interviews: [Search and Typeahead](https://algomaster.io/learn/system-design-interviews/search-and-typeahead) and [Design Search Autocomplete System](https://algomaster.io/learn/system-design-interviews/design-search-autocomplete-system).
- **Jordan has no life** (YouTube): [Search Indexes - Why do we need them?](https://www.youtube.com/watch?v=ty9DQhM32mM) and [Design Twitter Post Search](https://www.youtube.com/watch?v=D0g_zEsRPYw).
- **Free:** Elastic's [Practical BM25, Part 2: The BM25 Algorithm and its Variables](https://www.elastic.co/blog/practical-bm25-part-2-the-bm25-algorithm-and-its-variables). The Postgres manual's [Full Text Search](https://www.postgresql.org/docs/16/textsearch.html) chapter, above all [Controlling Text Search](https://www.postgresql.org/docs/16/textsearch-controls.html), on ranking and `ts_headline`.

**Go deeper:**

- **DDIA** chapter 6, "Partitioning and Secondary Indexes", page 206-209. Chapter 12, "Reprocessing data for application evolution", page 496-497. Chapter 10, "Building search indexes", page 411-412. Chapter 3, "Multi-column indexes", page 87-88, on geospatial indexes.
- **AlgoMaster** System Design Interviews: [Elasticsearch](https://algomaster.io/learn/system-design-interviews/elasticsearch), [Design Google Search](https://algomaster.io/learn/system-design-interviews/design-google-search), [Finding and Tracking Locations](https://algomaster.io/learn/system-design-interviews/handling-location-data) and [Design Uber](https://algomaster.io/learn/system-design-interviews/design-uber). System Design: [Geohash](https://algomaster.io/learn/system-design/geohash), [Change Data Capture (CDC)](https://algomaster.io/learn/system-design/change-data-capture-cdc) and [CQRS](https://algomaster.io/learn/system-design/cqrs). API Design: [Designing Search APIs](https://algomaster.io/learn/api-design/designing-search-apis). Low Level Design: [Design Simple Search Engine](https://algomaster.io/learn/low-level-design/design-search-engine) and [Search Autocomplete](https://algomaster.io/learn/low-level-design/design-search-autocomplete).
- **Jordan has no life:** [What's ElasticSearch Used For?](https://www.youtube.com/watch?v=wmCWCVAl1Us), [Typeahead Suggestion + Google Search Bar](https://www.youtube.com/watch?v=MCKX3n4-UR4), [GeoSpatial Indexes](https://www.youtube.com/watch?v=9BewOp5Gaw8), [Design Yelp](https://www.youtube.com/watch?v=WLVnfPOQIfA), and Design Uber/Lyft, [part 1](https://www.youtube.com/watch?v=rUAdeHpCPq8) and [part 2](https://www.youtube.com/watch?v=8wDRlS3vJvc).
- **Free:** the Postgres manual on [pg\_trgm](https://www.postgresql.org/docs/16/pgtrgm.html), [btree\_gin](https://www.postgresql.org/docs/16/btree-gin.html) and [WITH queries](https://www.postgresql.org/docs/16/queries-with.html), where `MATERIALIZED` is explained. Elastic's [Near real-time search](https://www.elastic.co/docs/manage-data/data-store/near-real-time-search) and [Aliases](https://www.elastic.co/docs/manage-data/data-store/aliases). Lucene's [BM25Similarity](https://lucene.apache.org/core/10_3_0/core/org/apache/lucene/search/similarities/BM25Similarity.html).

## Lab

The lab has two parts, one a week. Week 1 is a Go module in `labs/ch35-search/`, with no dependencies but pgx, which only `cmd/compare` uses:

```bash
cd labs/ch35-search
go test ./...
```

The starter has these files:

- `index.go`: `Add`, `Delete`, `Flush` and `Merge`, which you write
- `search.go`: `IDF`, `TF`, `Search`, `Phrase` and `topK`, which you write; `BM25`, `Hit`, `liveStats`, `df` and the heap type, complete
- `trie.go`: the trie's `Add` and `Suggest`, which you write; its types and `NewTrie`, complete
- `tokenize.go` and `segment.go`, complete
- `corpus/fetch.sh` and `cmd/compare/main.go`, complete
- `helpers_test.go` and `search_test.go`: 15 tests, 1 to 5 per step

At the start, all 15 fail. Week 2 adds the search service to the notes app (Step 7).

### Step 1: the inverted index

Write `Add` and `Flush` in `index.go`, without deletes for now. The commands from here on give up after a minute (`-timeout 60s`) and print every goroutine's stack, so a method that waits for a lock it already holds fails fast instead of hanging for ten:

```go
// Add indexes a document. A document with the same ID is replaced: the old one is deleted first.
// A document with no words is stored too: it counts in the statistics, and it can be deleted.
// Once the buffer holds flushEvery documents, tombstones included, Add seals it, as Flush does. Add
// already holds ix.mu, so it can't call Flush, which takes the lock again and would wait for itself
// forever: put the sealing in an unexported method that both call.
//
// TODO (Step 1): under ix.mu, tokenize the text, give the document the buffer's next number, add
// one posting per distinct term (with all its positions), and record its ID, length and deleted
// flag, the buffer's live count and liveLen, and where the document is. Seal the buffer when it's
// full.
//
// TODO (Step 4): delete a document with the same ID first.
func (ix *Index) Add(doc Doc) {
}
```

```go
// Flush seals the buffer into a segment, if it holds any documents, and starts a new buffer. When
// that makes more than maxSegments sealed segments, it merges them all into one.
//
// TODO (Step 1): seal the buffer. TODO (Step 4): merge when there are too many segments.
func (ix *Index) Flush() {
}
```

```bash
go test -timeout 60s -run 'TestAddAndPostings|TestFlushSealsSegments' ./...
```

<details><summary>Hint 1: building one document's postings</summary>

Tokenize the text, and gather each term's positions in a `map[string][]int32`, remembering the order in which terms first appear. Then append one `posting{doc: n, positions: ...}` to `b.postings[term]` for each term, where `n` is `int32(len(b.ids))` before you append the document's ID. Each term's postings stay in document order for free, because each new document gets the next number.

</details>

### Step 2: ranking with BM25

Write `IDF`, `TF`, `Search` and `topK` in `search.go`:

```go
// Search returns the k live documents with the highest BM25 score for the query's terms, highest
// first; equal scores are ordered by ID. A document matches if it has any of the terms. A term
// repeated in the query counts once. The statistics (how many documents, their average length,
// how many have each term) count live documents only, across every segment and the buffer. k can
// be larger than the number of matches, however large; with k of 0 or less, Search returns none.
//
// TODO (Step 2): under a read lock, get the live statistics with liveStats, then for each distinct
// query term, its IDF from df, and add IDF times TF to the score of every live document in its
// postings, in every segment and the buffer. Return topK of the scores.
func (ix *Index) Search(query string, k int) []Hit {
	return nil
}
```

```bash
go test -timeout 60s -run 'TestBM25Formula|TestSearch' ./...
```

The tests compute every score again from scratch, with a model in `helpers_test.go` that shares nothing with your code but `Tokenize`, and compare them to within a billionth.

<details><summary>Hint 1: the heap</summary>

`hitHeap` is a min-heap ordered by `better`, so `(*h)[0]` is the worst hit it holds. Push the first `k` candidates with `heap.Push`. For each one after that, if `better(hit, (*h)[0])`, put it at `(*h)[0]` and call `heap.Fix(h, 0)`. At the end, `heap.Pop` gives the worst first, so fill the result from its end.

</details>

### Step 3: phrases

Write `Phrase`:

```go
// Phrase returns the k live documents with the highest score for the phrase: its terms next to
// each other, in order. A document's score is the phrase's IDF (the sum of its terms' IDFs) times
// TF of the number of times the phrase appears in it, as Lucene scores a phrase query. A phrase with
// no words matches nothing, and k works as in Search.
//
// TODO (Step 3): in each segment, find the live documents that have every term of the phrase, count
// the positions p where the first term is at p, the second at p+1, and so on, and score each
// document that has the phrase at least once.
func (ix *Index) Phrase(phrase string, k int) []Hit {
	return nil
}
```

```bash
go test -timeout 60s -run TestPhrase ./...
```

<details><summary>Hint 1: walking the lists together</summary>

In each segment, take every term's postings list. For each live posting of the first term, find the same document in each other list: keep a cursor per list, and move it forward while its document number is smaller, since the lists are in document order. If every list has the document, count the positions `p` of the first term where term `i` is at `p + i` for every `i`; `slices.BinarySearch` finds a position in a sorted list.

</details>

### Step 4: deletes, updates and merges

Write `Delete` and `Merge`, make `Add` replace a document with the same ID, and make `Flush` merge when there are more than `maxSegments` sealed segments. Every method that changes the index takes `ix.mu`; `Search`, `Phrase`, `Postings` and `Stats` take its read lock. A method that calls another while holding the lock waits for itself forever, so the command gives up after a minute and prints every goroutine's stack, instead of waiting ten.

```bash
go test -race -timeout 60s -run 'TestAddReplacesSameID|TestDelete|TestMerge|TestFlushMerges|TestConcurrent' ./...
```

<details><summary>Hint 1: Merge renumbers</summary>

Build a new segment from the sealed segments, oldest first. For each segment, make a slice that maps each old document number to its new one, or -1 for a tombstone, and update `ix.where` for every live document as you copy it. Then copy each term's postings with the new numbers, skipping tombstones. Copying segments in order keeps every list sorted by document number.

</details>

### Step 5: autocomplete

Write the trie's `Add` and `Suggest` in `trie.go`:

```go
// Add adds weight (more than 0) to term's weight, adding term if it's new, and updates the top
// list of every node on its path: the root, then one node per rune.
//
// TODO (Step 5): walk the term's runes from the root, making nodes as needed, add weight to the last
// node's weight, then put the term, with its new total, into the top list of every node on the
// path: replace its old entry if it has one, keep the list sorted by heavier, and cut it to k.
func (t *Trie) Add(term string, weight int) {
}
```

```bash
go test -timeout 60s -run TestSuggest ./...
```

`TestSuggestIsFast` builds a trie of 100,000 terms and calls `Suggest` 4,000 times: a version that walks every term below the prefix takes far longer than its second.

<details><summary>Hint 1: one helper for every node's list</summary>

Write `place(top, s, k)`: delete any entry for `s.Term` (its weight changed), insert `s` where `heavier` says it belongs, and cut the list to `k`. Call it on every node of the path with the term's new total. A term pushed off a node's list never needs to come back by itself, since weights only grow: it comes back only through an `Add` of its own, which walks its path again.

</details>

### Step 6: compare with Postgres

Download the corpus, then run the comparison against a database it may fill:

```bash
./corpus/fetch.sh
DATABASE_URL=postgres://localhost/search_compare go run ./cmd/compare
```

`fetch.sh` takes about half a minute: it waits 2 seconds between books, as Project Gutenberg asks of scripts, and reads a mirror. `cmd/compare` splits the twelve books into 39,687 paragraphs, indexes them in your engine and in Postgres, and runs the same queries on both. In four runs on a 4-core machine, the reference engine indexed them in about 1.7 seconds, into about 86 MB of memory; Postgres copied them in 2.2 to 2.7 seconds, computing each tsvector on the way in, and built its GIN index in 0.5 to 0.7 seconds. Read the output for the differences this chapter explains:

- "whales": your engine finds only "whales", Postgres also "whale".
- "the": your engine ranks every paragraph that has it, in 3 to 4 ms; Postgres drops it as a stop word and finds nothing.
- "detective sherlock deduction": your engine matches any of the words, Postgres's `websearch_to_tsquery` needs all three, and no paragraph has them all.
- The typos: your engine finds nothing for "sherlok", pg\_trgm finds "sherlock".
- The scores: your BM25 and Postgres's `ts_rank` put different paragraphs first, and `ts_rank`'s scores are much smaller numbers, on no common scale.

### Step 7: the search service follows the events

Week 2 adds a service to the notes app. It starts from the app at the end of Chapter 32, and adds its files:

```bash
cp -R starters/ch35/. notes-app/
cd notes-app
```

It needs no new packages. Its database needs the `btree_gin` extension, which ships with Postgres. Its tests, in `test/ch35.test.mjs`, make two databases from `TEST_DATABASE_URL`, one for the notes app and one for the search service, and drive the app's store, the polling relay and the in-memory bus from Chapter 32. At the start, all 13 fail. Each test also checks that your code released every client it took from the search pool: one that wasn't is closed, so the run still ends, and the test fails. A client whose work failed goes back with the error, `client.release(err)`, so the pool closes it, as Chapter 4's `inTransaction` does; the tests check that too.

Write `upsertNote`, `tombstone` and `applyEvent` in `search/store.mjs`:

```js
// Applies one event, in one transaction, to every generation that takes writes: the live one, and
// the one a reindex is building, if any. Returns 'applied' when it changed a generation, 'unchanged'
// for an event that's a repeat or older than what's there, and 'ignored' for a type it doesn't know.
// It also records the event in search_progress, if it's the newest so far, changed something or not.
//
// TODO (Step 7): in one transaction, read the generations whose status is building or live, FOR KEY
// SHARE, so that a reindex can't delete one of them, and drop its table, before this event commits.
// Write the event to each with upsertNote or tombstone, and move search_progress forward. If anything
// fails, roll back, ignoring an error from the ROLLBACK itself, give the client back with the error,
// client.release(err), and throw that error.
export async function applyEvent(pool, event, { now = () => new Date() } = {}) {
  throw new Error('applyEvent: not written yet (Step 7)');
}
```

```bash
node --test --test-name-pattern='reach the index|changes nothing|every event goes|the status says' test/ch35.test.mjs
```

<details><summary>Hint 1: the upsert</summary>

Compute the tsvector and the length in SQL, then let the version decide:

```sql
INSERT INTO search_docs_1 AS d (note_id, owner_id, title, body, tags, tsv, len, version)
SELECT $1, $2, $3, $4, $5, v.tsv,
       (SELECT coalesce(sum(cardinality(u.weights) + cardinality(array_positions(u.weights, 'A'))), 0)
        FROM unnest(v.tsv) u),
       $6
FROM (SELECT setweight(to_tsvector('english', $3), 'A') || setweight(to_tsvector('english', $4), 'B') AS tsv) v
ON CONFLICT (note_id) DO UPDATE
  SET owner_id = excluded.owner_id, title = excluded.title, body = excluded.body, tags = excluded.tags,
      tsv = excluded.tsv, len = excluded.len, version = excluded.version, deleted = false, indexed_at = now()
  WHERE d.version < excluded.version
```

`unnest(tsv)` gives one row per term, with an array of the weight of each of its positions: each position counts once, and a position in the title, weighted A, once more, since `TITLE_WEIGHT` is 2. Take the table's name from `docsTable(generation)`. `tombstone` is the same shape, with `deleted = true` and the text emptied.

</details>

<details><summary>Hint 2: applyEvent</summary>

In one transaction: read the generations whose status is `building` or `live`, with `FOR KEY SHARE` at the end of the `SELECT`, and call `upsertNote` or `tombstone` for each, with the event's id as the version. Then move the progress forward, whether or not the event changed anything. Do it only if this event is newer than the last one recorded, so a late, older event doesn't move it back:

```sql
UPDATE search_progress SET last_event_id = $1, last_event_at = $2, applied_at = $3 WHERE last_event_id < $1
```

</details>

### Step 8: ranked search

Write `searchNotes`:

```js
// Searches one owner's notes in the live generation. q is what the user typed, in web-search syntax:
// words must all appear (in any form the english stemmer folds together), "quoted words" must appear
// together, -word must not appear, and "or" between words accepts either. Matches are ranked by BM25
// over the query's words, each counted once, without the excluded ones (querytree drops them from the
// query), with the owner's own notes as the collection, best first, ties by note id. The title and
// snippet come from ts_headline, after removing the two characters it marks matches with from the
// note's own text.
// Returns { total, results: [{ noteId, title, snippet, tags, score }] } for one page.
//
// TODO (Step 8): clean q with cleanQuery. Then, inside onLiveTable, run one query on the table it
// gives you, as the chapter's steps build it. Pass the title through ts_headline with TITLE_OPTIONS and
// the body with HEADLINE_OPTIONS, each with the characters U+0002 and U+0003 removed first (SQL's
// translate), and both results through toHighlight. A page past the end has no rows to count from: use
// countMatches.
export async function searchNotes(pool, { ownerId, q, limit = 10, offset = 0 }) {
  throw new Error('searchNotes: not written yet (Step 8)');
}
```

```bash
node --test --test-name-pattern='ranks an owner|web-search syntax|snippet|pages:|neither match' test/ch35.test.mjs
```

The ranking test computes every expected score from the notes database itself, with `to_tsvector` on each title and body, so it doesn't trust your index. SQL promises no order unless you ask for one, and each way of joining gives its own. Besides Chapter 12's hash join, Postgres has the *nested loop*, which looks up the matches of one row at a time, and the *merge join*, which walks two sorted lists together. The pages test runs twice, the second time with those two turned off. A page that was in order only by luck then fails.

<details><summary>Hint 1: the statistics and the matches</summary>

Start with these, where `t` is the table that `onLiveTable` gives you, and the second parameter the text that `cleanQuery` returned:

```sql
WITH query AS (SELECT websearch_to_tsquery('english', $2) AS q),
terms AS (SELECT DISTINCT m[1] AS lexeme FROM query, regexp_matches(querytree(query.q), '''([^'']+)''', 'g') m),
stats AS MATERIALIZED (
  SELECT count(*)::float8 AS n, coalesce(avg(len), 0)::float8 AS avglen
  FROM t WHERE owner_id = $1 AND NOT deleted),
df AS MATERIALIZED (
  SELECT terms.lexeme,
         (SELECT count(*) FROM t d
          WHERE d.owner_id = $1 AND NOT d.deleted AND d.tsv @@ lexeme_query(terms.lexeme))::float8 AS df
  FROM terms),
matched AS (
  SELECT d.note_id, d.len, d.tsv FROM t d, query
  WHERE d.owner_id = $1 AND NOT d.deleted AND d.tsv @@ query.q)
```

`lexeme_query`, from the schema, turns one term into a query that matches it exactly. `querytree` keeps the part of the query an index can use, which leaves out the excluded words, and writes each lexeme in single quotes. A query made only of excluded words has none left, so it ranks nothing, on any page.

</details>

<details><summary>Hint 2: the scores and the page</summary>

For each match, `CROSS JOIN LATERAL` over `unnest(m.tsv)` gives its terms with their weights; join them to `df` on the lexeme, compute each term's IDF times TF, and `sum` per note. Then a `page` step orders by score, then note id, takes `LIMIT` and `OFFSET`, and counts every match with `count(*) OVER ()`. That's a window function: it puts the number of all the rows on each row, and Postgres computes it before `LIMIT` cuts the page. Join the page back to the table for the title, the body and the tags, and order the rows again: a join doesn't promise to keep its input's order.

</details>

### Step 9: reindex with no downtime

Write `reindex`:

```js
// Rebuilds the index with no downtime, and returns { generation, notes }:
//   1. Under an advisory lock, taken on a connection of its own and released in a finally, drop the
//      retired generations and any half-built one a crash left: in one transaction, delete the row and
//      drop the table. A row left marked 'building' with no table would make applyEvent fail every event.
//   2. Create the next generation's table, then mark it 'building': from then on, applyEvent writes
//      every event to it as well as to the live one.
//   3. Backfill it from a snapshot of the notes database, taken after step 2 committed, writing each
//      note with its version, so a newer event already applied is never overwritten, and a tombstone,
//      with its version, for each note deleted before the snapshot. Then VACUUM (ANALYZE) the table,
//      so the planner has its statistics and the stats step can read the index alone.
//   4. Swap, in one transaction: the live generation becomes 'retired', the new one 'live'. The
//      retired table stays until the next reindex, for searches that started before the swap. Swap on
//      the lock's own connection: Postgres frees the lock when that connection dies, another reindex may
//      then start, and this one must not swap. If the new generation isn't 'building' any more, throw
//      instead of swapping.
// hook(stage) is for tests: it's called with 'building' after step 2 and 'batch' after each batch.
//
// TODO (Step 9).
export async function reindex({ pool, notesPool, batchSize = 500, hook = async () => {} }) {
  throw new Error('reindex: not written yet (Step 9)');
}
```

```bash
node --test --test-name-pattern='reindex|backfill|keep answering' test/ch35.test.mjs
```

`readNotesSnapshot` is complete: it reads every note with an owner, with its version, at one snapshot, a batch at a time, then passes `onDeleted` each note whose newest event is a delete. One test wraps the notes pool, and checks that the new generation was marked building when the snapshot's transaction began. Another pauses the backfill after its first batch, then updates, deletes and creates notes, and checks that the new generation ends with all of it. Others deliver an event just as the new table is created, make a reindex fail partway, and check that no connection still holds the lock afterward. One cuts the lock's connection while the new generation is being built. Another kills the reindex after its first statement, then after its second, and so on, and checks that events and searches still work each time. The reindex test also checks that you ran `VACUUM (ANALYZE)` on the new table. A table just filled has no statistics until autovacuum reaches it, so the planner guesses its plans, and none of its pages is marked all-visible yet, so the statistics query reads the table instead of only its index.

<details><summary>Hint 1: the order</summary>

Take `pg_try_advisory_lock` on a connection of its own, and hold it until the end; without it, refuse with an error whose `code` is `reindex_running`. Clean up the retired generations, and any building one a crash left, in one transaction: first delete their rows from `search_generations` (`RETURNING generation` gives you their numbers), then drop their tables. Create the next generation's table, insert its row as `building`, and only then call `hook('building')` and read the snapshot, writing each note with `upsertNote` and its version, and each deleted note with `tombstone` and its version. Run `VACUUM (ANALYZE)` on the new table, then swap in one transaction, on the lock's own connection: if the lock was lost, so was that connection, and the swap fails. Make the new generation live only `WHERE ... AND status = 'building'`, and throw if `rowCount` isn't 1. Unlock in a `finally`, on the lock's own connection, so a reindex that fails releases it too. If anything failed, the unlock included, give that connection back with the error, `lock.release(err)`: the pool then closes it, and a lock its session still holds goes with it.

</details>

### Step 10: run it for real

Make the two databases, add 40,000 notes from the corpus, and start the relay and the search service. Both use Chapter 26's Redis bus, so Redis must be running; `REDIS_URL` puts these 40,000 events in Redis's database 1, out of the stream your history and notifications services read. One Redis server has 16 numbered databases by default, and a client gets number 0 unless its URL ends in another:

```bash
createdb notes_e2e && createdb notes_search_e2e
DATABASE_URL=postgres://localhost/notes_e2e node migrate.mjs
DATABASE_URL=postgres://localhost/notes_e2e NOTES=40000 OWNERS=4 node search/seed.mjs
REDIS_URL=redis://localhost:6379/1 SEARCH_DATABASE_URL=postgres://localhost/notes_search_e2e node search/server.mjs &
REDIS_URL=redis://localhost:6379/1 DATABASE_URL=postgres://localhost/notes_e2e node relay.mjs &
```

`seed.mjs` writes each note with its outbox row, as the store does, so the relay publishes 40,000 events. Watch `curl localhost:8083/search/status` until `lastEventId` stops moving: one consumer took about 89 seconds. Then search as one of the seed owners, and time it:

```bash
OWNER=$(psql -tA notes_e2e -c "SELECT id FROM users WHERE email = 'seed-owner-1@example.com'")
time curl -s -H "x-user-id: $OWNER" 'localhost:8083/search?q=white+whale&limit=3'
```

Then measure the lag from commit to search, and run a reindex while the probe runs:

```bash
PROBES=200 DATABASE_URL=postgres://localhost/notes_e2e node search/lag.mjs &
SEARCH_DATABASE_URL=postgres://localhost/notes_search_e2e DATABASE_URL=postgres://localhost/notes_e2e node search/reindex.mjs
```

The reference reindexed 40,000 notes in 49 to 57 seconds; 200 probes, spread over the whole reindex, found every note in 14 to 152 ms, with a median of 64 ms. Stop the background processes with `kill %1 %2` when you're done.

## Break it

1. **Count tombstones in the statistics.** In `df`, in `search.go`, add `len(s.postings[term])` for each segment, without skipping deleted documents. `TestAddReplacesSameID` fails with `"n2" scored 0.211109171025, want 0.802591472227`, `TestDeleteLeavesTombstones` with a message like `Search("tombstone", 500) after deletes: "d00095" scored 2.098081529811, want 2.127927100081`, and `TestMergeDropsTombstones` with `Merge changed hit 0`: the deleted documents still made the term look commoner, until a merge dropped them.
2. **Take the snapshot first.** In `reindex`, insert the `building` row after the backfill instead of before it. The first reindex test fails with `mark the new generation building before the snapshot starts, or events in between are lost`, the backfill test with `an update after the snapshot, to a note already backfilled`, and the last reindex test with `the reindex that crashed left its half-built generation behind`. The new generation never received the events that came during its build, and one that crashed was never marked, so nothing would know to clean it up.
3. **Let Postgres fold the CTEs.** In `searchNotes`, remove both `MATERIALIZED`. Every test still passes. On Step 10's data, a search for "said" takes 16 to 18 seconds instead of about 60 ms. Run `EXPLAIN ANALYZE` on the query with an owner's id and see the `df` subquery run once per term of every match.
4. **Trust the highlighter.** In `toHighlight`, return `raw` with the marks replaced, without escaping it. The snippet test fails with `the note's own HTML must come back escaped, never as markup: <mark>search</mark> <img src=x onerror=alert(1)> & "quotes`: a page that renders it runs the note's script.

## Check

**1. A query has a word that's in 2 of 10,000 documents and a word that's in 6,000. Which counts more in BM25, and why? And what does BM25 do with a document that uses the common word 40 times?**

<details><summary>Answer</summary>

The rare word: its IDF is ln(1 + 9,998.5 / 2.5), about 8.3, while the common word's is ln(1 + 4,000.5 / 6,000.5), about 0.51, so finding the rare word says far more about whether the document is relevant. As for the 40 repeats, TF saturates: with k1 = 1.2 it approaches 2.2 times the IDF, however many repeats there are, and a long document is marked down too. Forty uses of a common word can't outweigh one use of a rare one.

</details>

**2. Why does the Go engine leave a deleted document in its segment, and what would go wrong if `Search` skipped it in the postings but still counted it in N and df?**

<details><summary>Answer</summary>

A sealed segment's postings never change, so Lucene can read them without locks, keep them in files and merge them later (the lab, simpler, guards everything with one read-write lock); a delete only marks the document as a tombstone, and a merge drops it. If the statistics still counted it, every term in the deleted document would look commoner and the collection bigger, so scores would be off until the next merge, and a merge would change results nobody had touched. Lucene accepts that drift for speed; the lab counts live documents only.

</details>

**3. Why does the search service apply events from the outbox, instead of the notes app writing to the index after each save?**

<details><summary>Answer</summary>

Dual writes break two ways. A crash between the two writes leaves the index without the change, forever. Two concurrent updates can reach the database in one order and the index in the other, and the index keeps the older version with no error. The outbox writes the event in the note's own transaction, so it exists exactly when the write committed, and each event carries a version: the index applies it only if it's newer than what it has, so repeats and late arrivals change nothing.

</details>

**4. In `reindex`, why must the new generation be marked building before the snapshot starts, and why does each backfilled note carry its own version?**

<details><summary>Answer</summary>

Once the generation is marked building, every event the consumer applies goes to it too. An event applied before the mark was for a write that committed before it, so the snapshot, which starts after the mark, has it. In the other order, a write that commits after the snapshot but is applied before the mark reaches neither. The version is the note's newest event id in the snapshot: an event that arrives later with a higher version replaces the backfilled row, and one with the same or a lower version changes nothing, so the backfill and the events can interleave in any order. The snapshot also gives each note deleted before it a tombstone, with its delete's version, so an old event for it, delivered again later, can't bring it back.

</details>

**5. Why does the service mark matches with control characters and escape everything, instead of asking `ts_headline` for `<mark>` tags?**

<details><summary>Answer</summary>

`ts_headline` returns the note's own text, and that text can contain HTML: a note with an `<img onerror>` would run its script in every reader's page that renders the snippet as HTML. So the whole snippet must be escaped. If the marks were already `<mark>` tags, escaping would turn them into visible text. Marking with two control characters, removed first from the note's own text, lets the service escape everything, and then turn only those characters into tags.

</details>

## Hard problems

**1. OpenSearch through the events.** Run OpenSearch in Docker, and write a consumer that indexes notes from the same bus, with the event id as an external version, so that OpenSearch itself refuses an older version with a conflict. Reindex into a new index and swap an alias. Done when the same searches return the same notes in roughly the same order as your Postgres service, and your write-up explains where their scores differ and why (its analyzer, its title boost, its per-shard statistics).

<details><summary>Answer</summary>

Index each note with `version_type=external` and `version` set to the event id: a write with a version at or below the stored one gets a 409, which the consumer treats as already applied, like the Postgres `WHERE d.version < excluded.version`. A delete is a delete with the same external version; OpenSearch keeps deleted documents' versions for a while (`index.gc_deletes`, 60 seconds by default), which is shorter than a tombstone row, so a very late update could bring a note back. For the reindex, create `notes_v2`, mark it building in your own state so the consumer writes to both, backfill, then move the alias `notes` from `notes_v1` to `notes_v2` in one `_aliases` call. Scores differ because the standard analyzer doesn't stem by default, because each shard computes its own document frequencies, because Lucene drops the `(k1 + 1)` factor, so its scores are 2.2 times smaller, and because it stores each document's length in one byte, so lengths, and scores, are approximate.

</details>

**2. Design drill: the search bar's suggestions.** Design typeahead for a search engine with a billion queries a day: suggestions after each keystroke, ranked by popularity and freshness, in under 100 ms. Done when your design covers where the weights come from, how the prefix table is built and updated, how it's sharded and cached, and what the browser does; compare it with AlgoMaster's Design Search Autocomplete System and Jordan has no life's Typeahead Suggestion video.

<details><summary>Answer</summary>

Weights come from the query log: count each query over a sliding window, with recent days weighted more, and drop rare or unsafe ones. A batch job (Chapter 37) builds, for every prefix up to some length, its top ten, and writes them to a key-value store; a stream job can add trending queries between builds. Shard by prefix, but the shortest prefixes are the hottest, so replicate those widely, or cache them at the CDN: they're the same for everyone. The browser debounces by 100 to 200 ms, cancels stale requests, and caches answers per prefix. Personal suggestions, such as the user's own recent searches, are merged in on the client or by a small per-user service.

</details>

**3. Design drill: Yelp and Uber.** Design "restaurants near me" for Yelp, and finding the nearest drivers for Uber. Both need a *geospatial index*, one that finds rows by their place on the map, usually by cutting the map into small areas called cells. Done when your designs show the geospatial index each uses, how a query covers the edges of a cell, and why the two differ: a restaurant moves never, a driver every few seconds. Compare them with AlgoMaster's Geohash and Design Uber, and Jordan has no life's Yelp, Uber and GeoSpatial Indexes videos.

<details><summary>Answer</summary>

A geohash turns a point into a string whose prefixes are ever smaller cells, so "near" becomes a prefix query on a B-tree; a query must read the neighboring cells too, since a point near an edge has neighbors in the next cell. A [quadtree](https://algomaster.io/learn/system-design/quad-tree) cuts a square into four, and each crowded one into four again, so busy areas get smaller cells. PostGIS, Postgres's extension for maps, uses an *R-tree*: a tree in which each node is a rectangle around everything below it (Ref: DDIA: chapter 3 page 87). It's built on GiST, Postgres's framework for tree-shaped indexes. Yelp's places rarely change, so a precomputed index, even a read-only copy per region, works. Uber's drivers report every few seconds, so the index lives in memory, keyed by cell, with each location update moving a driver between cells, and old positions expiring; it's sharded by region, and a request reads a cell and its neighbors.

</details>

**4. A faster backfill.** The reference writes each note with its own `INSERT`. Write a batch at a time instead, with `unnest` of arrays, and compare two ways to build the indexes: before the load, as the reference does, or after it, with `CREATE INDEX CONCURRENTLY`. Done when a table shows the time to reindex 40,000 and 200,000 notes each way, the consumer's lag during each, and the write-up says which you'd ship.

**5. Weights that fall.** Suggestions from the last seven days of queries need weights that go down as old queries leave the window. Add `Remove(term, weight)` to the trie. Done when a test of random adds and removes always matches a brute-force answer, and your write-up says what a removal costs and how you'd bound it.

<details><summary>Answer</summary>

When a term's weight falls, a node's list may now be missing a term that should take its place, and the list alone doesn't know which. Recompute each list on the path from its children's lists, bottom up: a node's top k is the best k among its own term and its children's top k lists, so the cost is the path length times the children's list sizes, not the size of the subtree. A term whose weight reaches zero is removed, and a node left with no term and no children is removed too.

</details>

## Write-up

In `notes/ch35.md`, write three things. First, BM25 in your own words, with one worked score from the lab's corpus: its terms' IDFs, TFs and the sum. Second, the order of a reindex, and the one sentence that explains why it loses nothing. Third, your Step 10 numbers: a search's time, the lag, and the reindex's time, and what you'd change first if notes grew tenfold.

## At work

For a search feature in a product you work on:

1. Find where its index lives, and how it's kept in step with the source data: dual writes, events, change data capture or a batch job.
2. Find how it's rebuilt, and whether searches work while that happens.
3. Find how it ranks, and whether anyone measures its lag.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find an index that can silently fall out of step, or show one user's data to another, report it through your team's usual channel, never in this public repo.
