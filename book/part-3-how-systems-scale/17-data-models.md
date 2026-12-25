# 17 · Data models: relational, document and wide-column

The same data can live as tables joined at read time, as documents that nest what belongs together, or as wide rows copied once per query. You'll store one small app all three ways, in Postgres, MongoDB and Cassandra, and measure which calls each makes cheap and which it makes expensive.

## You already choose a data shape

On the frontend you have made this choice many times. Redux's docs tell you to normalize state, with each entity stored once by id. A REST endpoint for one page returns a nested JSON blob. A screen that must render instantly reads a view model someone computed ahead of time. Each has a database counterpart:

| On the frontend | In a database | The model |
| --- | --- | --- |
| Normalized state: each entity once, by id, and lists of ids | Tables, with keys that point at other tables, joined when you read | Relational |
| One nested JSON response that renders a whole page | One document per thing, with its parts inside it | Document |
| A view model per screen, recomputed whenever its data changes | One table per query, written to on every change that query can see | Wide-column |

Normalized state is easy to update and awkward to render, and a nested blob is the reverse. Databases make the same trade, with more at stake: the shape decides how many reads a page costs, how many writes a change costs, and which questions can be asked at all.

## Three kinds of relationship decide it

The choice turns on the relationships in your data, which come in three kinds (Ref: DDIA: chapter 2 page 30-35). This chapter's app has all three:

- **One-to-many:** a note has many comments. They form a tree under the note, and a page loads the tree whole.
- **Many-to-one:** many notes and comments share one author. The author's name lives in one place, and everything that shows it points there.
- **Many-to-many:** a note has several tags, and a tag has many notes.

| Relationship | Relational | Document | Wide-column |
| --- | --- | --- | --- |
| A note and its comments | Two tables, joined on read | Comments nested in the note's document | Comments as rows in the note's partition, a group of rows stored together |
| An author's name | Stored once; joined on read | Copied into every note and comment | Copied into every row that shows it |
| Notes and tags | A link table (Chapter 4's join table), joined both ways | An array of tags in each note, with an index on it | A table keyed by tag, kept beside the notes |

The last two models copy data: the same fact is stored in several places, which is called denormalizing (Ref: DDIA: chapter 2 page 34). Copies make reads cheap: the name is already there. They make changes expensive: every copy has to be found and rewritten, and a copy that's missed stays wrong.

## Relational: each fact once

E. F. Codd's 1970 paper proposed keeping data as plain tables of rows, with no fixed paths through it. You ask for what you want in a declarative language, and a query planner picks how to fetch it, as `EXPLAIN` showed you in Chapter 4. The planner is written once, by the database's authors, and every application benefits. Before the relational model, each program chose its own path through the data, and had to be rewritten when the paths changed (Ref: DDIA: chapter 2 page 36-38). Add an index, and the queries that can use it speed up without changing.

The lab's Postgres store, `pg.go`, is complete: it's the baseline. Its four tables are normalized, as Chapter 4 called it: each fact is stored once. Its `RenameAuthor` shows what that buys:

```go
// RenameAuthor changes one row: every page and list joins to authors, so they all show the new name.
func (s *PgStore) RenameAuthor(ctx context.Context, authorID, name string) error {
	tag, err := s.db.Exec(ctx, `UPDATE authors SET name = $2 WHERE id = $1`, authorID, name)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}
```

The price is paid on reads. A note's page joins four tables in two queries: the note with its author and tags, then the comments with their authors. One query that joined everything would repeat the note's title and body in every comment's row. Postgres also checks the shape of every row you write, which is called schema-on-write, since the schema is enforced as data is written (Ref: DDIA: chapter 2 page 39-40), and a foreign key refuses a comment on a note that doesn't exist.

## Documents: the page in one read

A document database stores each record as one JSON-like document, in MongoDB's case a binary form called BSON. Documents of one kind live in a collection, MongoDB's counterpart of a table. A note's document can hold its comments, its tags and a copy of its author's name, so a page is one read of one document. This is called locality: what one page needs is stored together, so it comes back in one read, and it's the document model's real strength (Ref: DDIA: chapter 2 page 41). There's no fixed schema either: each document carries its own field names, and the code that reads them assumes a shape, which is called schema-on-read, since the structure is only interpreted when the data is read (Ref: DDIA: chapter 2 page 39-40).

Say notes gain a `pinned` flag. In Postgres, a migration adds the column, and from then on every row has it. In MongoDB, new code simply starts writing the field. But every reader must then handle old notes without it, until a job fills them in. You gain quick changes, and lose the promise that every record has the same shape. MongoDB can check a schema on write too, if you give it one.

Four limits come with the document model:

- **A document has a size limit.** MongoDB's is 16 MiB, so a note whose comments never stop growing needs another design, which is Hard problem 2.
- **Copies must be kept in step.** Renaming an author means updating every note and every comment that copied the name. MongoDB can do it with `updateMany`, which changes every document that matches, and an array filter, which picks the comments to change inside each one. In a relational store, that work doesn't exist.
- **An array has no unique key.** If a client's `AddComment` times out and is sent again, MongoDB adds the comment twice, unless the update also requires that no comment has that id. In Postgres the primary key refuses the second one, and in Cassandra it overwrites the first with the same values.
- **Many-to-many is where documents strain.** Tags work here, because a note's tags are a short array and MongoDB can index each element, which it calls a multikey index. A deeper web of links doesn't, such as users who follow users. Nest each followed user's profile, and every follower's document holds a copy to keep in step. Store only their ids, and showing the list means looking up every one: a join again, in the model that set out to avoid them.

This isn't new. IBM's IMS, first sold in 1968, stored records as trees too. It made many-to-many relationships hard, and the fixes people proposed for that were the relational model and its rival, the network model, in which records pointed at each other and each program followed those pointers by hand (Ref: DDIA: chapter 2 page 36-38).

Nesting has an alternative within MongoDB too. Its docs call nesting **embedding**, and the alternative **referencing**: each comment is a document of its own that holds its note's id, as a foreign key would. Comments can then grow without end, one can change without touching the note, and an author's name can live in one place. But a page needs a second query, or a join on the server with an aggregation stage called lookup, which needs an index of its own and which MongoDB's docs advise against relying on. And MongoDB, unlike a foreign key, accepts a comment whose note doesn't exist. So embed what is read together and stays small, as this lab does. Reference what grows without limit, changes on its own, or belongs to many documents.

## Wide-column: one table per query

Google's Bigtable paper, in 2006, described a table as a sorted map: from a row key, then a column, then a timestamp, to a value. For example, row `note42`, column `comment:7`, Monday at noon, holds that comment's text as it was then. Each row can have different columns, and any number of them, so one row can hold a note and its 1,000 comments, a column each. That's the "wide" in wide-column. Rows are kept in key order, so a range of keys is one scan. HBase, an open-source database, copied that design. Cassandra, its docs say, combined Bigtable's data and storage model with the way Dynamo, Amazon's key-value store, spreads data over many machines and keeps copies of it (Chapters 19 and 20). Its query language, CQL (Cassandra Query Language), makes the model look like SQL tables. What would be one wide row in Bigtable is a **partition** in Cassandra: a group of rows stored together, in order. Two kinds of key shape it:

- **The partition key** decides where a row lives. Rows with the same partition key form one partition, and sit together on the same machines, which Cassandra picks by hashing the key. So, unlike Bigtable's rows, partitions are in no useful order. A well-designed query names one partition, or a few.
- **Clustering columns** sort the rows inside a partition, so "the newest 10 notes with this tag" is a read from the start of one partition.

There are no joins. A query that filters on a column outside the key is refused unless that column has an index or you add `ALLOW FILTERING`, and a `SELECT` with no `WHERE` runs but reads every partition. The lab's tests forbid all three. So you start from the queries, not from the data: one table per query, keyed by what that query knows. Here is that method for one query of the lab, `NotesByTag`, which knows a tag and wants that tag's newest notes. In `PRIMARY KEY`, the first column is the partition key, and the others are the clustering columns, in sorting order:

```sql
CREATE TABLE notes_by_tag (
  tag text,            -- what the query knows: the partition key
  created timestamp,   -- clustering: newest first
  note_id text,        -- clustering too, so two notes made at the same moment are two rows
  title text,
  author_id text,
  author_name text,    -- a copy, so the list needs no second read
  PRIMARY KEY (tag, created, note_id)
) WITH CLUSTERING ORDER BY (created DESC, note_id ASC);
```

The picture asks that table four questions: two name a tag, and two don't. Compare **Newest 2 tagged db** with **Titled four**: only one says where to look.

![Name the partition, and the answer is the top of one list](../images/ch17-partition.png)

*[Click here to play with this interaction](../assets/ch17-partition/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#1e0a5bb0-a09b).*

Here is that partition again, beside the same notes in Postgres and MongoDB:

![The same notes, three shapes: joined when read, nested, or copied per query](../images/ch17-data-shapes.png)

`CreateNote` then writes the note once more for each of its tags, which looks wasteful until you remember Chapter 16. Cassandra stores each table as an LSM-tree, so a write is an append to a log and a memtable, and writing many rows is cheap. The idea is old: in the network model, standardized by a committee called CODASYL, the links between records were made when a record was inserted, so "the join was effectively done at insert time" (Ref: DDIA: chapter 2 page 37). A wide-column design brings that back on purpose.

Cassandra has three ways around those extra writes, and each has a price. A **secondary index**, say on `title`, finds rows by a column outside the key. But each machine indexes only its own rows, so a query that names no partition may have to ask them all (Chapter 20 compares that with an index that is itself split up). A **materialized view** is a second table with another key, which Cassandra keeps in step for you. Its own settings file calls views experimental, not recommended for production, and leaves them off. **`ALLOW FILTERING`** reads every partition and throws away what doesn't match, which is fine for a small table and slow for a big one. So the lab allows only tables designed for their queries: more writes, but every read knows where to go.

Two Cassandra rules surprise people from SQL:

- **Every write is an upsert.** An `INSERT` of a key that exists overwrites it silently; Cassandra's docs say there is "no means of knowing which action occurred". An `UPDATE` does the same: it creates the row it can't find. `IF NOT EXISTS` checks first. For that, the replicas, the machines that hold copies of the row, must agree on whether it exists. They use Paxos, a consensus protocol, a way for machines to settle on one answer (Chapter 23), and it costs extra round trips between them.
- **A batch is not a transaction.** Cassandra saves a logged batch on another machine before it runs it. If the first machine dies halfway, the batch is finished from that copy, so all its writes eventually happen. An unlogged batch skips that step: it's cheaper, and right for many rows of one partition, but across partitions a failure can leave half of it undone. Even a logged batch is isolated only within one partition: for a moment, a reader can find a new note under one tag and not yet under another. By default Cassandra refuses a batch over 50 KiB that touches more than one partition, so a big change takes several batches. Counters, the one kind of column you can increment, can't share a batch with other writes, and an increment that is retried can count twice.

One name trips people up: wide-column is not column-oriented. Bigtable, HBase and Cassandra keep a row's columns together on disk, within each column family, a group of columns declared together (in Cassandra, a table). So they're still row stores. Column stores keep each column in a file of its own, so a query that needs 3 columns of 100 reads only those 3 (Ref: DDIA: chapter 3 page 95-99). They're built for analytics: questions about millions of rows at once, such as "how many notes did each author write last month?"

A column's values also look alike, so they compress well. The price is paid by an app's everyday work: adding one note touches every column's file, and showing one note collects a piece from each. So apps keep their notes in a row store, and copy them to a column store such as BigQuery for reports. Here is one small table laid out both ways, with a query that needs a single column:

![The same nine values on disk: row by row, or column by column](../images/ch17-row-or-column.png)

## What the lab measured

The lab's tests count every call each store sends to its database, and every row or document it writes. This is the reference solution's run of the same workload on all three; yours may differ by a call or two:

| Operation | Postgres | MongoDB | Cassandra |
| --- | --- | --- | --- |
| Note page, 7 comments: calls | 2 | 1 | 1 |
| Notes by tag, 10 notes: calls | 1 | 1 | 1 |
| Tag counts: calls | 1 | 1 | 1 |
| Create a note with 3 tags: calls / rows written | 4 / 4 | 2 / 1 | 3 / 8 |
| Add a comment: calls / rows written | 1 / 1 | 2 / 1 | 3 / 2 |
| Rename an author with 3 notes and 11 comments: calls / rows written | 1 / 1 | 3 / 7 | 4 / 24 |

Reads are one call wherever the model fits, and the cost moves to writes. That pays when reads far outnumber writes, as with a note read 1,000 times for each rename of its author. Postgres's four calls for a note are `BEGIN`, two inserts and `COMMIT`; MongoDB and Cassandra read the author's name first, to copy it. A rename is one row in Postgres and 24 in Cassandra. Tag counts look equal, but they aren't: Postgres and MongoDB read every note's tags to count them, while Cassandra reads counters that every `CreateNote` already updated. Those counters all sit in one partition, so every new note writes to the same machines: a hot partition, which Chapter 20 is about.

## Graphs, briefly

One more model is worth knowing (Ref: DDIA: chapter 2 page 49-63). When almost everything connects to everything, such as people, places and events, a graph database stores vertices, the things, and edges, the connections between them. Its query language follows paths of any length. In Neo4j's, called Cypher, this finds everyone Ada reaches in one to three follows: `MATCH (a:User {id: 'ada'})-[:FOLLOWS]->{1,3}(b:User) RETURN DISTINCT b.name`. SPARQL is another, for data kept as three-part facts such as "Ada follows Grace". The gain is that you describe a path, not each join along it, and a new kind of connection needs no new table. The costs are one more database to run, and that a graph is hard to split over machines: wherever you cut it, many edges cross the cut.

Postgres can follow paths too, with a recursive query (`WITH RECURSIVE`): it starts from some rows, then repeats a join on what it just found, until a round finds nothing. Hard problem 4 uses it. Facebook's TAO is a well-known middle way: a social graph kept in MySQL, behind a cache of its own. It speaks in objects, such as a user or a post, and associations, such as "Ada likes this post". It answers a fixed set of questions quickly, such as a post's newest 50 comments, and doesn't try to follow long paths.

## Choosing

No model is simplest in general: it depends on the relationships in your data (Ref: DDIA: chapter 2 page 38-39). You've met one more already: a **key-value** store, such as Redis or Chapter 16's, finds a value by its key and knows nothing about what's inside. It's fast and simple, and it fits when you always know the key, as with a session or a cached page. Document, wide-column, graph and key-value databases are often grouped as **NoSQL**, a loose name that says only what they aren't. A rough guide:

| Your data and queries | A good fit |
| --- | --- |
| Many relationships, new questions every quarter, transactions | Relational, which is why it's the default |
| Self-contained records read and written whole: a profile, an order, a settings page | Documents, or a `jsonb` column in Postgres |
| Huge write rates, queries known in advance, many machines: messages, events, time series | Wide-column |
| Paths of any length through many connections | A graph database, or recursive SQL |

Real systems move between them. Discord stored its messages in MongoDB in 2015. At 100 million messages, the data and its index no longer fit in memory, and response times became unpredictable. By 2017 it had moved them to Cassandra, with one partition for each channel and 10 days, because a busy channel's partition would otherwise grow without end. In 2022 it moved again, to ScyllaDB, a Cassandra-compatible database written in C++. Cassandra runs on Java, and its garbage-collection pauses were one of the problems that kept paging the team on call. Inside Google, Bigtable keeps rows sorted by key. Spanner, a relational database, can interleave a child table's rows with their parent's: each note's comments are stored right after the note, which gives SQL the locality of a document. The models are converging: relational databases now store JSON, and document databases have learned joins (Ref: DDIA: chapter 2 page 41-42).

## Read alongside

**Core, this week:**

- **DDIA** chapter 2, section "Relational Model Versus Document Model", page 28-42, with all its subsections: "The Birth of NoSQL", "The Object-Relational Mismatch", "Many-to-One and Many-to-Many Relationships", "Are Document Databases Repeating History?" and "Relational Versus Document Databases Today".
- **Jordan has no life** (YouTube): [SQL vs NoSQL](https://www.youtube.com/watch?v=YgTLqO54UOA), [MongoDB vs. Apache Cassandra](https://www.youtube.com/watch?v=6bxin9cZL_w) and [Apache Cassandra](https://www.youtube.com/watch?v=ddw7_fp05pU), from the channel's Deep Dives. DDIA says little about wide-column stores; these fill that gap.
- **AlgoMaster** System Design: [SQL vs NoSQL](https://algomaster.io/learn/system-design/sql-vs-nosql), [Relational Databases](https://algomaster.io/learn/system-design/relational-databases), [Document Databases](https://algomaster.io/learn/system-design/document-databases), [Wide Column Databases](https://algomaster.io/learn/system-design/wide-column-databases) and [Denormalization](https://algomaster.io/learn/system-design/denormalization). System Design Interviews: [MongoDB](https://algomaster.io/learn/system-design-interviews/mongodb) and [Cassandra](https://algomaster.io/learn/system-design-interviews/cassandra).
- **Free:** MongoDB's [Data Modeling](https://www.mongodb.com/docs/manual/data-modeling/) and Cassandra's [Data Modeling](https://cassandra.apache.org/doc/5.0/cassandra/developing/data-modeling/index.html) guides.

**Go deeper:**

- **DDIA** chapter 2, sections "Query Languages for Data", page 42-48, and "Graph-Like Data Models", page 49-63. Chapter 3, section "Column-Oriented Storage", page 95-103, subsection "Column Compression": its box "Column-oriented storage and column families", page 99, says why wide-column isn't column-oriented.
- **Jordan has no life**: [What's HBase and how does it compare to Cassandra?](https://www.youtube.com/watch?v=ouxCE6ViVpw), [BigTable](https://www.youtube.com/watch?v=x2MdvCTWh3o), [Amazon DynamoDB](https://www.youtube.com/watch?v=FeFYLKJQxTs), [How are Graph Databases So Fast??](https://www.youtube.com/watch?v=Sdw_D-Gllac) and [Facebook TAO](https://www.youtube.com/watch?v=O3gv5eYfaWU).
- **AlgoMaster** System Design: [Key-Value Stores](https://algomaster.io/learn/system-design/key-value-stores), [Graph Databases](https://algomaster.io/learn/system-design/graph-databases) and [Common Database Types](https://algomaster.io/learn/system-design/database-types). SQL: [The Relational Model](https://algomaster.io/learn/sql-interview/relational-model), [Normalization](https://algomaster.io/learn/sql-interview/normalization), [Denormalization](https://algomaster.io/learn/sql-interview/denormalization) and [Working with JSON Data](https://algomaster.io/learn/sql-interview/working-with-json-data). System Design Interviews: [DynamoDB](https://algomaster.io/learn/system-design-interviews/dynamodb), [PostgreSQL](https://algomaster.io/learn/system-design-interviews/postgresql) and [Database Design](https://algomaster.io/learn/system-design-interviews/database-design). Newsletter: [SQL vs NoSQL: 7 Key Differences](https://blog.algomaster.io/p/sql-vs-nosql-7-key-differences), [15 Types of Databases](https://blog.algomaster.io/p/15-types-of-databases) and [How to Choose the Right Database](https://blog.algomaster.io/p/how-to-choose-the-right-database).
- **Free:** Codd's [A Relational Model of Data for Large Shared Data Banks](https://www.seas.upenn.edu/~zives/03f/cis550/codd.pdf). Redux on [Normalizing State Shape](https://redux.js.org/usage/structuring-reducers/normalizing-state-shape). MongoDB on [embedding or referencing](https://www.mongodb.com/docs/manual/data-modeling/best-practices/#link-related-data), [multikey indexes](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/), [the ESR guideline](https://www.mongodb.com/docs/manual/tutorial/equality-sort-range-guideline/) and [its limits](https://www.mongodb.com/docs/manual/reference/limits/). Cassandra's CQL [data definition](https://cassandra.apache.org/doc/5.0/cassandra/developing/cql/ddl.html), with static columns, and [data manipulation](https://cassandra.apache.org/doc/5.0/cassandra/developing/cql/dml.html), with batches and counters. Postgres's [JSON types](https://www.postgresql.org/docs/16/datatype-json.html). Google Cloud's [Bigtable overview](https://cloud.google.com/bigtable/docs/overview), its [schema design best practices](https://cloud.google.com/bigtable/docs/schema-design), and Spanner's [schemas overview](https://cloud.google.com/spanner/docs/schema-and-data-model), on interleaved tables. Discord's [How Discord Stores Billions of Messages](https://discord.com/blog/how-discord-stores-billions-of-messages) and [How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages).

## Lab

This lab stands alone, in Go, and needs three databases. Postgres runs as it has since Chapter 4. MongoDB 8 and Cassandra 5 run in Docker, which you installed in Chapter 11. In this book's sandbox they used about 120 MB and 760 MB of memory, with Cassandra's heap capped in `compose.yaml`. If you use Colima, its VM has 2 GB by default, so give it 4 GB first:

```bash
colima stop
colima start --memory 4
```

Then, from the repo root:

```bash
cd labs/ch17-data-models
docker compose up -d --wait
go test ./...
```

`docker compose up -d --wait` returns once both databases answer; Cassandra takes about a minute the first time. The folder is a Go module, `datamodels`:

- `model.go`, the types and the `Store` interface, and `pg.go`, the Postgres store; both complete
- `mongo.go` and `cassandra.go`, the starters
- `helpers_test.go`, `store_test.go` and `shape_test.go`, the 12 tests
- `compose.yaml`, which runs MongoDB and Cassandra

All 12 tests fail. Most tests run once per store, as a subtest named after it, and the Postgres subtests already pass. The tests make their own Postgres database, MongoDB database and Cassandra keyspace, its name for a group of tables, all named `notes_test_ch17` when `TEST_DATABASE_URL` names `notes_test`. Set `STORES` to test only some stores, such as `STORES=mongodb go test ./...`. This is the interface all three stores implement:

```go
// Store is what the app needs from its database. Times have millisecond precision, the finest that
// MongoDB and Cassandra keep. IDs are compared byte by byte, and each is new: what a repeated one does
// differs from store to store.
type Store interface {
	// Setup creates the tables, collections and indexes the store needs. Running it again is harmless.
	Setup(ctx context.Context) error
	CreateAuthor(ctx context.Context, a Author) error
	// CreateNote stores n. It returns ErrNotFound, and stores nothing, if n's author doesn't exist.
	CreateNote(ctx context.Context, n Note) error
	// AddComment adds c to its note. It returns ErrNotFound, and stores nothing, if the note or the
	// comment's author doesn't exist.
	AddComment(ctx context.Context, c Comment) error
	// NotePage returns everything a note's page shows. It returns ErrNotFound if the note doesn't exist.
	NotePage(ctx context.Context, noteID string) (NotePage, error)
	// NotesByTag returns up to limit notes that carry tag, from every author, newest first. Notes
	// made at the same time are ordered by ID. The limit is at least 1.
	NotesByTag(ctx context.Context, tag string, limit int) ([]NoteSummary, error)
	// RenameAuthor changes an author's name everywhere it shows: on their notes, on their comments,
	// and in lists. It returns ErrNotFound if the author doesn't exist.
	RenameAuthor(ctx context.Context, authorID, name string) error
	// TagCounts returns how many notes carry each tag.
	TagCounts(ctx context.Context) (map[string]int, error)
}
```

### Step 1: the baseline

Run the Postgres store alone, and read `pg.go` while it runs:

```bash
STORES=postgres go test ./...
```

Every test passes, or is skipped because it needs the other stores. Note how `NotePage` joins four tables, and how `RenameAuthor` changes one row.

### Step 2: documents

Write `mongo.go`. Design the note document first, as Go structs with `bson` tags, which name each field in the document as Chapter 15's `json` tags do, then the methods; the comments in the starter say what each needs. Run `STORES=mongodb go test ./...` as you go. The Go driver's guides show each call you need. A [projection](https://www.mongodb.com/docs/drivers/go/current/crud/query/project/) names the fields a query returns, so a list doesn't read whole documents. An [array update](https://www.mongodb.com/docs/drivers/go/current/crud/update/embedded-arrays/) with an array filter changes only the elements that match it. An [aggregation](https://www.mongodb.com/docs/drivers/go/current/aggregation/) is a pipeline of stages that runs inside the server, such as an unwind stage, which makes one document per array element, and a group stage. Two tests check the shape of your work: `TestNotePageReadsOnce` wants the page from one call, and `TestMongoQueriesUseIndexes` asks MongoDB's query planner how it runs each query that filters, and fails on two things. A collection scan reads every document. A sort in memory has to find every match before it can return the first. `TestNotesByTagReadsOnce` also checks that a list reads no more notes than its limit.

### Step 3: wide-column

Design the Cassandra tables on paper before you write any code: for each read, what it knows, which becomes the partition key, and what order it wants, which becomes the clustering columns. Then fill `cassandraSchema` and write the methods, with [gocql](https://pkg.go.dev/github.com/apache/cassandra-gocql-driver/v2), the Go driver for Cassandra: a `Batch` groups writes, and `Iter` and `Scan` read rows. This is the starter's schema, with the method in its comment:

```go
// cassandraSchema is run by Setup, one statement at a time.
//
// TODO: design one table for each read, keyed by what that read knows:
//   - NotePage knows a note's ID, and needs the note, its author's name and its comments, oldest
//     first, in one query: one partition per note.
//   - NotesByTag knows a tag, and needs that tag's newest notes first, each with its author's name.
//   - RenameAuthor knows an author's ID, and must find every row that copied that author's name.
//   - TagCounts needs every tag's count, in one query.
//
// A partition key says which rows live together; clustering columns sort the rows inside a partition.
// No secondary indexes, materialized views or ALLOW FILTERING: the tests check.
var cassandraSchema = []string{
	`CREATE TABLE IF NOT EXISTS authors (
	   id text PRIMARY KEY,
	   name text)`,
}
```

Run `STORES=cassandra go test ./...`. `TestCassandraQueriesNameAPartition` reads every statement your store sent, `Setup`'s included, and fails on `ALLOW FILTERING`, a secondary index, an unlogged batch, or a read or write without a `WHERE`. It also fails if a page or a list reads a table that is all one partition.

One more test, `TestErrorsAreErrors`, makes each call to the database fail in turn. A database that can't be reached is not a missing note, so your store must return the error, never `ErrNotFound` or an empty list. A rename that failed half way must be able to finish when it runs again.

### Step 4: compare

```bash
go test -run Compare -v ./...
```

`TestCompare` runs the same workload on all three stores and prints two tables, calls sent and rows written. Put yours in your write-up, beside the one in this chapter. Then run everything once more:

```bash
go vet ./...
go test ./...
```

All 12 tests pass. `docker compose down` stops the databases; add `-v` to delete their data too.

<details><summary>Hint 1: one document per note</summary>

Give the note document its `_id`, the author's id and a copy of their name, the title, body, tags and creation time, and an array of comments. Each comment has its own id, author id, a copy of the author's name, text and time. `NotePage` is then one `FindOne`. Keep the comments in order as you add them, with an update shaped like this:

```js
{ $push: { comments: { $each: [comment], $sort: { created: 1, _id: 1 } } } }
```

</details>

<details><summary>Hint 2: a page in one partition</summary>

Make `note_id` the partition key of a page table, and the comment's time and id its clustering columns, so each comment is a row in order. The note's own fields belong once per partition, not once per comment: declare them `STATIC`. A static column has one value for the whole partition, and a note with no comments is a partition with only its static values.

</details>

<details><summary>Hint 3: finding every copy of a name</summary>

`RenameAuthor` knows only the author's id, and no table you've designed so far is keyed by it. Add tables that are: the author's notes, with their tags and times, and the author's comments, with their note and time. From those, you can build the full primary key of every row that copied the name, and rewrite them in logged batches of a few dozen statements. Cassandra warns about a batch over 5 KiB and refuses one over 50 KiB, when it touches more than one partition, and `TestRenameAuthor` renames an author with 1,000 comments.

</details>

## Break it

1. **Forget the empty array.** In `CreateNote`, leave the comments field `nil`. The first comment then fails: `write exception: write errors: [Plan executor error during update :: caused by :: The field 'comments' must be an array but is of type null in document {_id: "r2-n"}]`, or another id, depending on which stores you run. Go's `nil` slice is stored as `null`, and MongoDB's push operator won't turn `null` into an array.
2. **A key that isn't unique.** In `notes_by_tag`, make the primary key `(tag, created)`, without `note_id`, and take `note_id` out of its `CLUSTERING ORDER BY`. `TestNotesByTag` fails with `want` listing four notes and `got` three: two notes made at the same moment had the same key, and the second insert silently overwrote the first. If your rename finds rows by `note_id`, as Hint 3 suggests, the rename tests fail too, with `Non PRIMARY KEY columns found in where clause: note_id`. Discord avoided this on purpose: its 2017 post says `created_at` "didn't make a great clustering key because two messages can have the same creation time", so it clustered by its time-sortable message IDs.
3. **Ask a question the tables can't answer.** With `cqlsh`, Cassandra's counterpart of `psql`, query your tag table by a column that isn't in its key, such as `author_id`: `docker compose exec cassandra cqlsh -e "SELECT note_id FROM notes_test_ch17.notes_by_tag WHERE author_id = 'ada';"`. Cassandra refuses: `Cannot execute this query as it might involve data filtering and thus may have unpredictable performance. If you want to execute this query despite the performance unpredictability, use ALLOW FILTERING`. Add `ALLOW FILTERING` to one of your store's queries, and `TestCassandraQueriesNameAPartition` fails instead.
4. **An index that finds but doesn't sort.** In `mongo.go`'s `Setup`, index the tags alone, `{tags: 1}`. `TestMongoQueriesUseIndexes` fails with `an index finds the notes, but MongoDB sorts them in memory (SORT in [PROJECTION_SIMPLE SORT FETCH IXSCAN])`. Read that list from its end: `IXSCAN` walks the index, `FETCH` loads the documents it found, and `SORT` orders them in memory, the step to get rid of. MongoDB's ESR (equality, sort, range) guideline gives the order of an index's fields: first those the query matches exactly, then those it sorts by, then those it compares with a range. So `{tags: 1, created: -1, _id: 1}` serves the whole query.

## Check

**1. Renaming an author is one call in Postgres and several in the other two stores. Why, and what goes wrong if one of those calls fails?**

<details><summary>Answer</summary>

Postgres stores the name once, and every read joins to it. MongoDB and Cassandra copied it into each note, comment and list row, so a rename must find and rewrite every copy. If a call fails halfway, some copies show the new name and some the old, and nothing in the database notices. In Cassandra, each logged batch eventually applies all its writes, but a big rename takes several batches, and a failure between them leaves a mix; running the rename again finishes it, since it only sets values. MongoDB's `updateMany` isn't all or nothing either: a failure keeps the documents it had already changed. To change them all or none, it needs a multi-document transaction, which MongoDB supports on a replica set (a primary and its copies) but not on this lab's single server. Otherwise, run the rename again, or have a job repair the copies later.

</details>

**2. `notes_by_tag` lists one tag's notes, newest first. How would you list one author's notes, and why not by adding `WHERE author_id = ?` to the same table?**

<details><summary>Answer</summary>

A query must name a partition, and this table's partitions are tags. An author's notes are scattered over every tag's partition, so finding them means reading the whole table, which is what Cassandra refuses without `ALLOW FILTERING`. Even that would miss a note with no tags, which is in no partition of this table. The answer is a second table keyed by author, written to by every `CreateNote`.

</details>

**3. Cassandra let an insert overwrite a row without an error. Why doesn't it check, and how could you make it?**

<details><summary>Answer</summary>

Checking would mean reading before every write, and Cassandra's writes are fast because they are appends that read nothing. (A counter is the exception: Cassandra reads its current value before it adds to it.) So `INSERT` and `UPDATE` are both upserts. Each write carries the time it was made, and when two set the same column of the same row, the later time wins. `INSERT ... IF NOT EXISTS` checks first, through Paxos among the replicas, at the cost of extra round trips. Usually the better fix is a key that can't collide, such as adding the note's id to the clustering columns.

</details>

**4. Why does the Cassandra store update its tag counters in a separate batch, and what happens if that batch is retried after a timeout?**

<details><summary>Answer</summary>

Cassandra refuses to mix counter updates with other writes in one batch: `Counter and non-counter mutations cannot exist in the same batch`. Its docs also say counter updates are not idempotent. A retry after a timeout, when the first attempt had in fact succeeded, adds the increments twice. Counters suit approximate numbers, and an idempotency key can't guard one, because a counter update can't be conditional: `Conditional updates are not supported on counter tables`. For an exact count, count rows that are safe to write again. `notes_by_tag` already holds one per note and tag, so `SELECT count(*)` on one tag's partition is exact, at the price of reading every row it counts.

</details>

**5. The document model is awkward for many-to-many relationships, because a document can't nest something that many other documents share (Ref: DDIA: chapter 2 page 38-39). The notes app has one. Which is it, and how does each store handle it?**

<details><summary>Answer</summary>

Notes and tags. Postgres keeps a link table, `note_tags`, and joins it either way. MongoDB keeps an array of tags in each note, with a multikey index that makes "notes with this tag" one indexed query. Cassandra keeps `notes_by_tag`, a copy of each note per tag. Each works because a note has only a few tags.

</details>

## Hard problems

**1. Documents in Postgres.** Write a fourth store, `JSONBStore`, that keeps each note as one `jsonb` document in Postgres, with a GIN index for the tags (an inverted index: for each tag, the rows that hold it). Add it to the tests' stores. Done when all 12 tests pass for four stores, and your write-up compares its calls with MongoDB's, and says what Postgres still gives you that MongoDB didn't.

**2. A note that never stops growing.** MongoDB's documents stop at 16 MiB, and a Cassandra partition gets slow long before its limit of 2 billion cells, a cell being one column's value in one row. Change both stores so a note can have 100,000 comments: in MongoDB, comments in their own documents, in buckets of 100; in Cassandra, a partition per note and bucket, as Discord buckets messages by time. Done when adding 100,000 comments works in both, a new method returns the newest 50 comments in a fixed number of calls however many comments a note has, and your write-up says which of the 12 tests had to change, and why.

**3. A rename that races.** In MongoDB and Cassandra, `AddComment` reads the author's name, then writes the comment. A `RenameAuthor` that runs between those two steps leaves a comment with the old name until her next rename. `CreateNote` has the same race. Reproduce it with a test hook that pauses `AddComment` between its read and its write. Then fix it. Done when your test fails on the old code every time, passes on yours 100 times in a row, and your write-up says what your fix costs.

<details><summary>Hint 1: order matters on both sides</summary>

Reading the name again after writing the comment isn't enough alone. If the rename looks for copies first and changes the author last, each side can still miss the other. Have the rename change the author, then look for copies. Have the comment write itself, then read the author again, and correct its own copy if the name changed.

</details>

**4. A path through notes.** Add links between notes, such as "note A mentions note B". In Postgres, write `Reachable(noteID, depth)` with `WITH RECURSIVE`. Done when it returns every note within 3 links on a graph of 1,000 notes, and your write-up explains what the same query would cost in your MongoDB and Cassandra stores.

**5. Model a chat app.** Design the tables for a chat service's messages in Cassandra: send a message, read a channel's newest 50, read older ones page by page, and show a user's unread count per channel. This is a talk-through: no code. Done when your write-up gives each table's partition key and clustering columns, the queries, and what happens to a channel with 10 million messages, and compares it with Discord's design.

**Interview practice:** AlgoMaster System Design Interviews: [Design WhatsApp](https://algomaster.io/learn/system-design-interviews/design-whatsapp).

## Write-up

In `notes/ch17.md`, draw the note page as each store keeps it: Postgres's tables, MongoDB's document and your Cassandra tables. Paste your `TestCompare` tables, and for each store, name the operation it made easy and the one it made hard. Then say which you'd choose for the notes app, and what would change your mind.

## At work

For a service your team owns or depends on:

1. Find its main datastore and its data model: relational, document, wide-column, key-value or something else.
2. Pick its most frequent read, and count the queries or calls it makes. Then do the same for one important write.
3. Find one place where data is copied, such as a cached name, a denormalized table or a search index, and how the copy is kept in step.
4. Ask its owners whether a copy has ever gone stale, and how they found out.

Log what you found, without system names.
