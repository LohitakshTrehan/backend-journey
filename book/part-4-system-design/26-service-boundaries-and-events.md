# 26 · Service boundaries: monoliths, microservices and events

Splitting a system into services is mostly about where each piece of data lives, and how the other pieces hear that it changed. You'll split a history service out of the notes app, connected to it only by events, and get those events out of Postgres without losing one: first with an outbox that a relay polls, on a Redis stream, then on Kafka, and then with change data capture.

## You already split a frontend

A large web app is split too: a design system owned by one team, feature areas owned by others, maybe micro-frontends that deploy on their own. The pieces talk in two ways. A component calls a function or a hook and waits for the answer. Or something dispatches an event, such as a Redux action or a `CustomEvent`, and whoever cares reacts, without the sender knowing who that is. Backend services talk in the same two ways, with a network in between.

| On the frontend | Between services |
| --- | --- |
| A module boundary, and a team that owns it | A service boundary: its own code, its own deploys, its own database |
| Calling a function and awaiting its promise | A request: REST or gRPC, as in Chapter 10 |
| Dispatching an action that reducers react to | Publishing an event that other services consume |
| A function call that can't half-happen | A network call that can time out with no answer, and leave you not knowing whether it ran |
| One bundle, one deploy | Each service deployed alone, so old and new versions run side by side |

The last two rows are what make services hard. A request over a network can be lost, slow, or answered after you gave up, and a retry may run the operation twice unless it's made idempotent (Ref: DDIA: chapter 4 page 134). And because services deploy independently, every message between them must stay readable by older and newer versions of each other (Ref: DDIA: chapter 4 page 132), as Chapter 18 showed for protobuf.

## Monolith, modular monolith or microservices

There are three common shapes, and each is right somewhere:

| Shape | Example | Pros | Cons |
| --- | --- | --- | --- |
| Monolith | The notes app today: one process, one database, one deploy | Simple to build, test, debug and deploy; a transaction covers everything; a call is a function call | One team's bug or slow deploy blocks everyone; the whole app scales as one; the codebase tangles without discipline |
| Modular monolith | One deploy, but `notes/`, `history/` and `auth/` are modules with clear interfaces, and each owns its own tables | Most of a monolith's simplicity, with boundaries you can split along later | Boundaries are kept by discipline, not by the network; still one deploy and one scaling unit |
| Microservices | A notes service and a history service, each with its own database, deployed and scaled on its own | Teams ship independently; each service scales and fails on its own; each can choose its own storage | Every call can fail or time out; no transaction spans services, so a change to two of them needs an outbox or a saga, a chain of transactions with an undo for each (Chapter 23); data is copied and eventually consistent; much more to run and monitor |

The usual advice is to start with a monolith, keep its modules clean, and split a service out when a real force pushes: a team that needs to deploy on its own schedule, a part with very different load, or a part that must keep working when the rest fails. Splitting by technical layer (a "database service", a "validation service") is the classic mistake: every feature then needs a change in every service. Split by business capability instead: one service for one thing the product does, such as notes, billing or search, with everything it needs from routes to tables. Cut where little data crosses.

The history service in this chapter is a good first split. It owns data nobody else writes (versions and tag counts), it can lag a few hundred milliseconds behind without harm, and the notes app doesn't need anything back from it.

## Calls or events

Once there are two services, the notes app has two ways to tell the history service about a change:

| Way | Example | Pros | Cons |
| --- | --- | --- | --- |
| A synchronous call | The notes app calls `POST /history` on every write, and waits | Simple; the caller knows it worked | The write fails or slows down whenever the history service does; the notes app must know who to call |
| An asynchronous event | The notes app publishes `note.updated`; the history service consumes it whenever it can | The notes app keeps working when the history service is down; more consumers can join without changing the sender | The history service lags behind; the sender can't know when, or whether, a consumer acted |

A message broker in the middle buffers messages while a consumer is down or overloaded, redelivers them to a consumer that crashed, lets one message reach several consumers, and means the sender doesn't need to know who the receivers are (Ref: DDIA: chapter 4 page 137). Choose a call when the caller needs the answer to continue, such as checking a payment. Choose an event when it only needs to announce a fact.

Events and commands are different things. A command asks a service to do something: "send this email". It has one intended receiver, and it may be refused. An event says something already happened: "note 42 was updated". It can't be refused, and any number of services may react to it. Name events in the past tense, and keep them facts about the sender's own data.

## The dual write problem

The obvious way to publish an event is to write to the database, then publish to the broker. That's two writes to two systems, and nothing makes them both happen:

1. **Write, then publish.** The process crashes after the commit and before the publish: the note changed, and no one ever hears about it.
2. **Publish, then write.** The publish succeeds and the write fails or rolls back: everyone hears about a change that never happened.
3. **Two writers race.** Two updates to one note commit in one order and reach the broker in the other, and the copies disagree forever, with no error anywhere (Ref: DDIA: chapter 11 page 452-453).

Making both writes succeed or fail together is the atomic commit problem, and solving it across two different systems needs two-phase commit across them, which Chapter 23 explained (Ref: DDIA: chapter 11 page 453). Some older brokers, such as ActiveMQ and IBM MQ, can take part in one. Redis can't, and Kafka's support is new and off by default. It also costs extra disk syncs and network round trips (Ref: DDIA: chapter 9 page 360-361). The practical answer is to make the database the only thing the request writes to, and to get the event out of the database afterward.

The picture kills the process at every place, for the two orders above and for this lab's way, **Outbox and a relay**. There, the app writes the event as a row in a table, the **outbox**, in the note's own transaction, and a separate process, the **relay**, publishes the rows. Press **Earlier** and **Later** to try every place to die. Only one of the three ways never loses or invents an event.

![Two writes can be cut apart; one transaction can't](../images/ch26-dual-write.png)

*[Click here to play with this interaction](../assets/ch26-dual-write/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#582c6aae-c7ca).*

## Four ways to get events out of a database

Each of these writes the event, or something it can be built from, in the same transaction as the change. They differ in who writes it and who reads it:

**1. The application writes an outbox row.** The store inserts a row into an `outbox` table inside the same transaction as the note, and a relay publishes outbox rows later. This lab's version:

```sql
BEGIN;
UPDATE notes SET title = 'Trip to Pune' WHERE id = '...';
INSERT INTO outbox (note_id, owner_id, type, payload) VALUES ('...', '...', 'note.updated', '{"title":"Trip to Pune", ...}');
COMMIT;
```

Pros: the event is exactly what the code means, in the shape consumers want; it works with any database; it's easy to test. Cons: every write path must remember to add the row; the outbox table grows until something deletes published rows; a polling relay adds delay and queries.

**2. A trigger writes the outbox row.** A trigger, Chapter 4's function that Postgres runs by itself on a write, inserts the outbox row, so the application code doesn't change. A row trigger runs once for each row changed, usually as part of the statement that changed it. A constraint trigger is a row trigger that can be deferred, which means it waits until the transaction commits. Example: a deferred constraint trigger on `notes` that inserts a `note.updated` row with the note as it stands at commit. Pros: no write path can forget it. Cons: the logic hides in the database, where it's harder to test and review. A row trigger on `notes` fires before the note's tags are written, so it must be deferred to commit, a less familiar feature. And triggers add work to every write, and tend to be fragile (Ref: DDIA: chapter 11 page 455). It's the least common of the four.

**3. Change data capture, or CDC, on the tables themselves.** A tool reads the database's own change log, such as Postgres's write-ahead log, and turns every insert, update and delete on `notes` into an event (Ref: DDIA: chapter 11 page 454-455). Debezium is the best-known tool. Pros: nothing changes in the application, and nothing is missed, even writes from scripts or other services. Cons: events are row changes (`notes` row 42 now has these columns), not business facts, so consumers depend on your table layout, and a schema change can break them; the reader needs the database configured for it, and care to run.

**4. Outbox plus CDC.** The application writes outbox rows as in way 1, and a CDC reader tails the log for inserts into the outbox only, instead of polling. Debezium's outbox event router does exactly this. Some databases offer the same idea built in: VoltDB lets transactions insert into a table that can't be queried, whose committed rows become a stream (Ref: DDIA: chapter 11 page 456-457). Pros: business-shaped events, and no polling; the rows can even be deleted right after they're inserted, because the log still holds them. Cons: you run both an outbox and a log reader.

A relay that reads the outbox can work in two ways, and this lab builds both:

| Relay | How it finds new rows | Pros | Cons |
| --- | --- | --- | --- |
| Polling | Every 100 ms: `SELECT ... WHERE published_at IS NULL ORDER BY id`, then marks what it published | Plain SQL, works anywhere, easy to understand | Adds up to the poll interval to every event; queries the database constantly, even when idle; marking rows is more writes |
| Log-tailing (CDC) | Postgres streams each committed insert to it through a replication slot | Events arrive milliseconds after the commit, in commit order; while idle, only a heartbeat every 10 seconds | Needs `wal_level = logical`; a stopped reader makes Postgres keep its log until the disk fills; more moving parts |

Why mark each row, when the relay could remember the last id it sent? Because an id is given out when its row is inserted, not when the transaction commits. Row 7 can commit after row 8. A relay that had already moved past 8 would never look back for 7, and that event would be lost.

"Change data capture in Postgres", below, explains the slot, `wal_level` and the heartbeat. In this lab's sandbox, polling every 100 ms delivered events to the history service in about 55 ms at the median and 105 ms at most, and ran 98 transactions in 10 idle seconds. Log-tailing delivered them in about 2 ms at the median, and ran 1, its heartbeat.

## At least once, so consumers must be idempotent

Every relay and broker here delivers each event at least once. The relay may publish a batch and crash before marking it. A consumer may handle an event and crash before acknowledging it, and the broker sends it again (Ref: DDIA: chapter 11 page 445). There are three guarantees a pipeline can aim for:

| Guarantee | How | When it fits |
| --- | --- | --- |
| At most once | Acknowledge before handling; never retry | Metrics where a lost point doesn't matter |
| At least once | Acknowledge after handling; retry on failure | Almost everything, with idempotent consumers |
| Effectively once (Chapter 9's exactly-once effect) | At least once, plus a consumer that ignores duplicates | The history service; anything that counts or charges |

Each has a price. At most once never duplicates an event and needs no retry logic, but any crash loses events. At least once loses nothing, but it delivers duplicates, and sometimes events out of order. Effectively once gets counts and charges right, but every consumer needs an idempotency key and a transaction around its effect.

Exactly-once delivery over a network isn't possible in general, but an exactly-once effect is: make applying an event idempotent (Ref: DDIA: chapter 11 page 478). The event's id is the key, as Chapter 10's idempotency keys were for requests. The history service inserts each event's version with `ON CONFLICT DO NOTHING`, in the same transaction as the rest of its change, so a second copy inserts nothing and changes nothing. The same pattern suppresses duplicate requests anywhere: give each operation a unique id, and let a unique constraint refuse a second copy (Ref: DDIA: chapter 12 page 517-519).

Events can also arrive out of order. When a consumer fails on one event and the broker redelivers it later, the events after it have already been handled (Ref: DDIA: chapter 11 page 445-446). This lab calls whatever carries its events a **bus**: a Redis stream in week 1, a Kafka topic in week 2, behind the same `publish` and `subscribe` functions. The Redis bus reorders events in exactly this way: event 2 fails, event 3 succeeds, and event 2 comes back after it. A failed event stays pending, delivered but not acknowledged, as in Chapter 9. The consumer reads its pending events again 10 seconds after a failure, and whenever it subscribes. So the history service keeps every version, ordered by event id, but changes a note's current tags only when the event is newer than the last one it applied. That comparison works because, for one note, outbox ids follow commit order: every write locks the note's row before it calls `recordEvent`, so a second write to the note waits for the first to commit before it takes an id. An older event that arrives late joins the history and changes nothing else. Parallel consumers reorder events too. Two copies of the history service in one Redis consumer group would each take the next entry as it came, so one note's events could be applied in either order; the same check keeps the current tags right. Kafka, which the next section compares, avoids this. It splits its events into partitions, puts all of one note's events in the same one, and gives each partition to one consumer of the group. So one note's events stay in order.

The picture starts with event 2 arriving last. Its outcome is "stale": older than the last event applied. Press **Start again**, which empties everything, then deliver the three in any order, and any of them twice.

![However the events arrive, the history and the tags come out right](../images/ch26-late-event.png)

*[Click here to play with this interaction](../assets/ch26-late-event/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#582c6aae-c7ca).*

## Redis Streams or Kafka

Both are logs: an append-only sequence of events that consumers read at their own pace, and that keeps events after they're read, so several consumer groups can each read all of them (Ref: DDIA: chapter 11 page 447-448). Kafka has four words of its own. A **topic** is a named stream of events, such as `notes.events`. It's split into **partitions**, and each partition is a separate ordered log, kept on one broker with copies on others. An event can carry a **key**, and events with the same key go to the same partition. An event's **offset** is its place in its partition: 0, 1, 2 and so on. Redis and Kafka differ in scale and in what they promise:

|  | Redis Streams | Kafka |
| --- | --- | --- |
| Example | `XADD notes.events * event {...}`, read with `XREADGROUP` | Topic `notes.events` with 3 partitions, each event keyed by note id |
| Order | One stream is one ordered log, but a group with several consumers handles its entries in parallel, so one note's events can be applied out of order (the lab's history service reads with one consumer) | Ordered within a partition only: the key decides the partition, so one note's events stay in order |
| Within a consumer group | Each event goes to one consumer; each is acknowledged on its own | Each partition goes to one consumer, which commits the offset it has reached |
| Keeping events | In memory, trimmed by length (`MAXLEN`); durable only as far as Redis's persistence | On disk, kept for days or by size, and replicated across brokers |
| Scale | One Redis node per stream | Many brokers, millions of events a second (Ref: DDIA: chapter 11 page 448) |
| Running it | Already in the stack (Chapter 9) | Another cluster to run; since Kafka 4.0, KRaft, its own Raft quorum, replaces ZooKeeper (Chapter 23) |
| Pros | Simple, fast, nothing new to run | Long retention and replay, high throughput, a large ecosystem, such as [Kafka Connect](https://kafka.apache.org/41/kafka-connect/overview/), which runs ready-made connectors that copy data in and out of Kafka, Debezium's among them |
| Cons | Memory-bound; a consumer that falls too far behind loses trimmed events | Operating it is real work; a slow event blocks the rest of its partition (Ref: DDIA: chapter 11 page 449); one busy key, such as a note edited constantly, makes a hot partition (Chapter 20) |

A Kafka consumer records an offset, the position in each partition it has handled up to, instead of acknowledging events one by one. That offset plays the role a log sequence number plays for a database replica, which is why a restarted consumer can resume where it left off (Ref: DDIA: chapter 11 page 449). It also means that when one event fails, the consumer can't skip it without losing its place: the lab's Kafka bus pauses that partition, and goes back to the failed event every 10 seconds until it works. Kafka also limits what it takes at once: it refuses a batch over about 1 MB, however few events are in it. After an outage, 100 edits of one long note can pass that, so the lab's bus sends them in smaller groups. Sent as one batch, they'd be refused every time, and the relay would never get past them.

Follow event 3 in the picture: in Redis it's handled before event 2, and in Kafka it can't be.

![Redis works around a failed event; Kafka stops its partition](../images/ch26-failed-event.png)

The Node client is a choice too. This lab uses KafkaJS, which is pure JavaScript with no dependencies and works with Kafka 4.1 in this book's tests. Its last release was in February 2023, though. Confluent is the company Kafka's creators founded. Its client, `@confluentinc/kafka-javascript`, is maintained and offers an API modeled on KafkaJS's, with some differences, but it's a native module, and its installer pulls in a version of `tar` that `npm audit` reports as vulnerable. For this lab, KafkaJS keeps the install simple; for a production service, Confluent's client is the safer long-term choice. Porting the bus is Hard problem 2.

## Events are a contract

Once another team consumes your events, their shape is an API, and Chapter 18's rules apply. Add fields; never remove or rename one that's in use; never change what a field means. Consumers ignore fields and event types they don't know, as the history service does. Put a version in each event (`"v": 1`), and publish a new event type, or a new topic, for a change old consumers can't read. Teams that share many event types keep their schemas in a schema registry, which refuses a new schema that would break consumers. Example: Confluent's Schema Registry checks each new Avro, Protobuf or JSON Schema for a Kafka topic against the ones before it. Pros: a breaking change fails when it's registered, not in a consumer at 3 a.m. Cons: one more service every producer depends on, and a schema format to adopt.

There's also a choice of how much each event carries:

| Style | Example | Pros | Cons |
| --- | --- | --- | --- |
| Notification | `{"type":"note.updated","noteId":"42"}` | Small; can't leak data or go stale | Every consumer calls back for the note: load, and a dependency the event was meant to remove |
| Carries the state | The note as it was after the write, as in this lab | Consumers need nothing else, and can rebuild their whole view from the events | Bigger; the note's shape becomes part of the contract |

## Change data capture in Postgres

Postgres writes every change to its write-ahead log before it changes the tables (Chapter 16's idea, at database scale). Replicas replay that log (Chapter 19). With `wal_level = logical`, Postgres can also decode the log into row changes for any client:

- A **publication** says which tables to send: here, inserts into `outbox` only.
- A **replication slot** remembers how far one reader has got, as a log position, an LSN (Chapter 19). Postgres keeps every bit of log the slot hasn't confirmed, even across restarts, so a reader that crashes misses nothing.
- The reader **acknowledges** each transaction after it has published it, which lets Postgres free the log before that point. If it crashes before acknowledging, Postgres sends that transaction again: at least once, as before.

The slot's guarantee is also its danger. A reader that stops makes Postgres keep log without limit: in this lab, 1,000 note writes held back about 2 MB, so a relay stopped for a weekend at 100 writes a second would hold back tens of gigabytes. Watch `pg_replication_slots`, alert when a slot falls behind, and drop slots you no longer use. Set `max_slot_wal_keep_size` too. Past that size, Postgres **invalidates** the slot: it deletes log the reader still needed, so the slot stops working, but the disk doesn't fill.

A reader that runs can hold log too. A slot moves only when its reader confirms a position, and Postgres sends this relay only the transactions that insert into the outbox; since version 15, it skips the rest. So a reader that confirms only the commits it's sent has nothing to confirm while nobody writes notes. The slot then holds every byte the server writes meanwhile: other tables, other databases, the history service's own writes. On a busy server, the alert for a slot that falls behind fires with nothing pending, and `max_slot_wal_keep_size` could even invalidate a healthy relay's slot. There are two ways to fix that.

**Answer Postgres's keepalives.** While a stream is quiet, Postgres sends its reader **keepalives**: small messages that say how far the log has got, and sometimes ask for an answer. A reader that has published everything before a keepalive can confirm the keepalive's own position. Example: the last note's commit ended at position 200, and writes to other tables have taken the log to 500. The keepalive says 500, nothing is waiting, and the relay confirms 500. Pros: the slot stays at the end of the log, and nothing extra is written. It also lets Postgres shut down, because a shutdown waits until every such reader has confirmed the whole log. With a relay that confirmed only commits, stopping Postgres hung in this lab's sandbox until the relay was killed, and new connections were refused all that time. Cons: the reader must be sure that nothing is half read or still being published, because confirming too far loses an event. The lab's relay works this way.

**Write a heartbeat.** Every few seconds, the reader writes something tiny that comes back through its own slot, and confirms that commit. Example: Debezium's `heartbeat.action.query`, usually an insert into a small heartbeat table. Pros: it needs nothing from the client library, which may not show you the keepalives. Cons: it writes even when nothing happens. Between two beats the slot still holds log, and a shutdown can still hang, because no beat can be written once it has begun.

The lab's relay writes a heartbeat too, to test the whole path. Every 10 seconds, it calls `pg_logical_emit_message`, which writes a tiny **logical message** to the write-ahead log: a note for the log's readers that changes no table. That costs one commit and about 120 bytes of log. The message takes the path an event takes: into the log, back through the slot as a transaction, and to the relay's handler, behind any event still being published. If it hasn't come back when the next one is due, the relay logs that, because something on the way is slow or stuck.

In the picture, each piece is one write to the log, and the bookmark is the position the slot has confirmed. The relay it shows confirms only the commits it's sent. Press **Other tables write** a few times: no event waits, and the log still piles up. Then send a **Heartbeat**, and the bookmark moves. The lab's relay answers keepalives as well, so its bookmark keeps up with other tables' writes by itself.

![A relay with nothing to send can still make Postgres keep its log](../images/ch26-slot-heartbeat.png)

*[Click here to play with this interaction](../assets/ch26-slot-heartbeat/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#582c6aae-c7ca).*

A slot only sees changes made after it was created. A system that holds a copy built from this data, such as a search index, a cache or the history service, is called a derived system. A new one starts from a consistent snapshot, taken at a known log position, and applies the changes from that position on, as Chapter 19's new replica did (Ref: DDIA: chapter 11 page 455). This lab sidesteps that: switching from the polling relay to CDC, start the CDC relay first, so its slot exists, and stop the poller once it has published everything older; any event both relays send is a duplicate that the history service ignores.

Event sourcing is a related idea, one level up. With CDC, the application updates rows as usual and the log of changes is extracted from the database. With event sourcing, the application's own record is an append-only log of business events, such as "note renamed", and current state is computed from them (Ref: DDIA: chapter 11 page 457-458). The outbox sits between the two: the notes table stays the source of truth, and the outbox records business facts about it. Event sourcing's pros: the whole history comes free, and a new view can be built by replaying the log from the start. Its cons: every read needs state computed from events, or a view kept up to date; events can only be added, never corrected; and every old version of every event must stay readable forever.

## What the lab builds

![Each service owns its database; only events cross between them](../images/ch26-split.png)

The notes app keeps its routes, its database and its tests. Its store gains one optional parameter: with `{ outbox: true }`, every create, update and delete also inserts an outbox row in the same transaction. A relay publishes those rows to a bus. The history service consumes them into its own database, and answers two new routes on its own port. It never reads the notes app's database, and the notes app never waits for it. It also starts empty, because it learns only from events. A note you made before Step 4 answers 404 on the history route, and its tags aren't counted, until the note next changes. A production service would load a snapshot of the existing notes first. The history service trusts the `X-User-Id` header it's sent, so anyone who can reach its port can read anyone's history. So in this lab it listens on 127.0.0.1, which only your own machine can reach, unless you set `HOST`. In production it must sit behind something that sets the header from a checked session, which Hard problem 1 builds with nginx. Never publish its port.

## Read alongside

**Core, this week (week 1):**

- **DDIA** chapter 4, "Dataflow Through Services: REST and RPC", page 131-136, and "Message-Passing Dataflow", page 136-139. Chapter 11, "Messaging Systems", page 441-446, and "Keeping Systems in Sync", page 452-453.
- **AlgoMaster** Microservices: [Monolith vs Microservices](https://algomaster.io/learn/microservices/monolith-vs-microservices), [When to Adopt Microservices (and When Not To)](https://algomaster.io/learn/microservices/when-to-adopt-microservices), [Synchronous vs Asynchronous Communication](https://algomaster.io/learn/microservices/sync-vs-async-communication), [Database-Per-Service Pattern](https://algomaster.io/learn/microservices/database-per-service) and [The Outbox Pattern and CDC](https://algomaster.io/learn/microservices/outbox-pattern-and-cdc). Kafka: [Commands vs Events](https://algomaster.io/learn/kafka/commands-vs-events) and [Designing Idempotent Consumers](https://algomaster.io/learn/kafka/designing-idempotent-consumers).
- **Jordan has no life** (YouTube): [Monolith Vs. Microservices + Docker + Kubernetes](https://www.youtube.com/watch?v=kDHb99gTByU).
- **Free:** microservices.io's patterns [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html) and [Polling publisher](https://microservices.io/patterns/data/polling-publisher.html). Martin Fowler's [Monolith First](https://martinfowler.com/bliki/MonolithFirst.html).

**Core, next week (week 2):**

- **DDIA** chapter 11, "Partitioned Logs", page 446-451, and "Change Data Capture", page 454-457.
- **AlgoMaster** Kafka: [Kafka vs Traditional Message Queues](https://algomaster.io/learn/kafka/kafka-vs-traditional-message-queues), [Record Keys and Partitioning](https://algomaster.io/learn/kafka/record-keys-and-partitioning), [Ordering Guarantees](https://algomaster.io/learn/kafka/ordering-guarantees), [Database Change Data Capture](https://algomaster.io/learn/kafka/database-change-data-capture) and [Debezium and the Transactional Outbox Pattern](https://algomaster.io/learn/kafka/debezium-and-the-transactional-outbox-pattern).
- **Jordan has no life:** [Kafka - Perfect For Logs?](https://www.youtube.com/watch?v=KGNlY7V9xA8) and [Debezium - Change Data Capture Made Easy](https://www.youtube.com/watch?v=6VbRlQ0rL3I).
- **Free:** Postgres's [Logical Decoding Concepts](https://www.postgresql.org/docs/16/logicaldecoding-explanation.html). microservices.io's [Transaction log tailing](https://microservices.io/patterns/data/transaction-log-tailing.html). Debezium's [Reliable Microservices Data Exchange With the Outbox Pattern](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/).

**Go deeper:**

- **DDIA** chapter 11, "Event Sourcing", page 457-459. Chapter 9, "Distributed Transactions in Practice", page 360-364, on why two-phase commit across a database and a broker is rare. Chapter 12, "The End-to-End Argument for Databases", page 516-520, on duplicate suppression with operation ids.
- **AlgoMaster** Microservices: [Decomposing a Monolith](https://algomaster.io/learn/microservices/decomposing-a-monolith), [Choreography vs Orchestration](https://algomaster.io/learn/microservices/choreography-vs-orchestration) and [Saga Pattern](https://algomaster.io/learn/microservices/saga-pattern). Kafka: [Event Versioning and Contract Evolution](https://algomaster.io/learn/kafka/event-versioning-and-contract-evolution) and [Understanding KRaft](https://algomaster.io/learn/kafka/understanding-kraft). System Design: [Delivery Semantics](https://algomaster.io/learn/system-design/delivery-semantics) and [Event-Driven Architecture](https://algomaster.io/learn/system-design/event-driven-architecture). System Design Interviews: [Keeping Data in Sync](https://algomaster.io/learn/system-design-interviews/keeping-data-in-sync).
- **Free:** Martin Fowler's [What do you mean by "Event-Driven"?](https://martinfowler.com/articles/201701-event-driven.html) and, with James Lewis, [Microservices](https://martinfowler.com/articles/microservices.html). Debezium's [Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html). Kafka's [Design](https://kafka.apache.org/41/design/design/) documentation. Redis's [Redis Streams](https://redis.io/docs/latest/develop/data-types/streams/). [KafkaJS](https://kafka.js.org/), and Confluent's [JavaScript Client for Apache Kafka](https://docs.confluent.io/kafka-clients/javascript/current/overview.html).

## Lab

This lab runs over two weeks. In week 1, you'll give the notes app an outbox, write the relay that polls it, and build the history service that consumes the events, on a Redis stream. In week 2, you'll move the events to Kafka, then replace the polling relay with change data capture, and measure the difference. From the repo root:

```bash
cp -R starters/ch26/. notes-app/
cd notes-app
npm install kafkajs@2.2.4 pg-logical-replication@2.7.0
DATABASE_URL=postgres://localhost/notes_dev npm run migrate
createdb notes_history
```

The copy adds these files and replaces none:

- `migrations/005_outbox.sql`, the outbox table, complete
- `outbox.mjs`: `recordEvent`, which you write, and `toEvent`, which builds an event from an outbox row
- `relay.mjs`: the polling relay, whose `runOnce` you write; `relay-cdc.mjs`: the CDC relay, whose message handler you write in week 2
- `bus-redis.mjs`, complete, and `bus-kafka.mjs`, whose publishing and consuming you write in week 2; `buses.mjs` picks one from the environment
- `pools.mjs`, complete: `servicePool`, which makes the database pool of the relay, the history service and the later chapters' services. Postgres ends a connection now and then, at a restart or a failover, and node-postgres reports it as an `error` event, which crashes a Node process that doesn't listen for it. This pool listens on every connection, idle or in use, logs the loss, and opens a new one. The Redis bus treats its own connections the same way.
- `history/`: the history service, with its own `schema.sql`, `store.mjs` (whose `applyEvent` you write), `app.mjs` (its routes) and `server.mjs`
- `compare.mjs`, which measures both relays, and `compose.kafka.yaml`, one Kafka broker, both complete
- `test/ch26.test.mjs`, 12 tests for week 1; `test/ch26-kafka.test.mjs` and `test/ch26-cdc.test.mjs`, 3 and 5 tests for week 2, which run only when you ask for them

All 108 earlier tests still pass, and the 12 new ones fail. The week 2 tests are skipped until Step 5 and Step 6.

### Step 1: the outbox

Write `recordEvent` in `outbox.mjs`. It takes the transaction's client, never the pool, so its row commits or rolls back with the note:

```js
// Adds one outbox row for a note write, on the transaction's client. `note` is the note after the
// write, as the store returns it: { id, title, body, tags, ownerId, createdAt, updatedAt }. For a
// delete, pass { id, ownerId }: the row's payload is null.
export async function recordEvent(client, type, note) {
  // TODO: insert one row into outbox, on `client` (never on the pool: the row must join the
  // store's transaction): note_id, owner_id, type, and the payload (null for 'note.deleted').
  // Await the query and let its error through: a note whose event can't be stored must not be saved.
  throw new Error('TODO: recordEvent');
}
```

Then give the Postgres store an optional second parameter, so `createPgStore(pool, { outbox: true })` records events and `createPgStore(pool)` behaves exactly as before. In `store-pg.mjs`, import `recordEvent`, and change the first line of `createPgStore`:

```js
export function createPgStore(pool, { outbox = false } = {}) {
```

In `create`, record the event after reading the note back, inside the same transaction:

```js
          await setTags(c, rows[0].id, tags);
          const note = await getWith(c, rows[0].id);
          if (outbox) await recordEvent(c, 'note.created', note);
          return note;
```

Do the same in `update`, with `'note.updated'`. `remove` needs more: today it runs one `DELETE` on the pool, outside any transaction. When `outbox` is on, run the delete in `inTransaction` instead, with `RETURNING owner_id`, and record `'note.deleted'` with `{ id, ownerId }` when a row was deleted. When `outbox` is off, leave the old code path exactly as it is.

```bash
node --test --test-name-pattern="outbox row" test/ch26.test.mjs
```

### Step 2: the polling relay

Write `runOnce` in `relay.mjs`, and check it with `node --test --test-name-pattern="relay publishes|failed publish|one relay" test/ch26.test.mjs`. The rest of the relay, the loop that calls it, is complete:

```js
  async function runOnce() {
    // TODO, all in one transaction on a client from pool.connect():
    // 1. BEGIN, then SELECT pg_try_advisory_xact_lock(RELAY_LOCK). If it returns false, another
    //    relay is at work: ROLLBACK and return 0. (The lock ends with the transaction.)
    // 2. Read up to batchSize rows WHERE published_at IS NULL, ORDER BY id.
    // 3. Publish them with bus.publish(rows.map(toEvent)), then set published_at = now() on them
    //    (WHERE id = ANY($1) takes an array), and COMMIT. Return how many you published.
    // On any error, ROLLBACK, ignoring an error from the ROLLBACK itself, and throw the first error.
    // Always release the client: with the error, client.release(err), when anything failed, so the
    // pool closes that connection instead of lending it out again.
    throw new Error('TODO: runOnce');
  }
```

The advisory lock makes one relay publish at a time. Two relays without it could each read the same unpublished rows and send them twice, or send two batches out of order. The lock is released when the transaction ends, so a relay that crashes frees it.

<details><summary>Hint 1: why publish before marking</summary>

If the relay marked the rows first and then crashed before publishing, those events would be lost: the rows say they were published. Publishing while the transaction that read the rows is still open, and marking and committing only after the bus has the events, means a crash in between leaves the rows unmarked, so the next run publishes them again. The publish itself isn't part of the transaction. A duplicate is safe, because the consumer ignores it; a lost event isn't.

</details>

### Step 3: the history service

Write `applyEvent` in `history/store.mjs`. It's where the consumer becomes idempotent, and where it copes with events that arrive late:

```js
export async function applyEvent(pool, event, { hook = async () => {} } = {}) {
  if (!KNOWN.has(event.type)) return 'ignored';
  // TODO, in one transaction on a client from pool.connect():
  // 1. Insert the event's version into note_versions, ON CONFLICT DO NOTHING. The event id is the
  //    idempotency key: if no row was inserted, this event was applied before. Call
  //    await hook('versioned') here, then ROLLBACK and return 'duplicate' if nothing was inserted.
  // 2. Lock the note's row in notes_current: insert it first if it's missing (ON CONFLICT DO
  //    NOTHING), then SELECT ... FOR UPDATE. Call await hook('read') after the SELECT.
  // 3. If its last_event_id is greater than this event's id, a newer event got here first:
  //    COMMIT (the version stays in the history) and return 'stale'.
  // 4. Otherwise, work out the tags before (none if the note was deleted) and after (none for
  //    'note.deleted'). In tag_counts, add 1 to the owner's count for each tag added. For each tag
  //    removed, lock the owner's count (SELECT ... FOR UPDATE), because an event for another note may
  //    be changing it, then delete the row if the count is 1, and subtract 1 if it's more. Update
  //    notes_current, COMMIT, and return 'applied'. Change the counts in one sorted order of tag,
  //    additions and removals together, so two events for different notes of one owner can't
  //    deadlock. Compare ids as BigInt: event.id is a string, and last_event_id a bigint.
  // On any error, ROLLBACK, ignoring an error from the ROLLBACK itself, and throw the first error.
  // Always release the client: with the error, client.release(err), when anything failed, so the
  // pool closes that connection instead of lending it out again.
  throw new Error('TODO: applyEvent');
}
```

The two `hook` calls are for the tests. Each lines up two concurrent calls at one stage: the first to arrive waits there for the second, for 300 ms at most. If your code locks correctly, the second can't arrive while the first holds the lock, so the first gives up waiting and finishes, and the test passes whichever call came first. Without the lock, both calls read the same state and the tag counts come out wrong.

<details><summary>Hint 2: the tag counts</summary>

Work with sets of tags. Before is the note's current tags, or none if it was deleted; after is the event's tags, or none for a delete. Add 1 for each tag in after but not in before, with an upsert (`INSERT ... ON CONFLICT (owner_id, tag) DO UPDATE SET count = tag_counts.count + 1`). For each tag in before but not in after, read the count with `SELECT count ... FOR UPDATE`, then delete the row if the count is 1, and otherwise subtract 1.

The lock matters, because an event for another note may be changing the same count. Say two notes share a tag, and two consumers delete both notes at the same moment. Without the lock, both run `DELETE ... WHERE count = 1` while the count is 2, so neither deletes the row. Then both subtract 1. The second one would make the count 0, which the table's `CHECK (count > 0)` refuses, and that event fails.

</details>

Run all of week 1's tests: `node --test test/ch26.test.mjs`.

### Step 4: run the split

Run the three processes side by side, each in its own terminal, from `notes-app/`. In `server.mjs`, and in Chapter 9's `worker.mjs`, which writes the notes that `POST /imports` brings in, change the store to `createPgStore(pool, { outbox: process.env.OUTBOX === 'true' })`, then:

```bash
OUTBOX=true node server.mjs
node relay.mjs
HISTORY_DATABASE_URL=postgres://localhost/notes_history node history/server.mjs
```

The app and the relay take `DATABASE_URL` (your `notes_dev`) and `REDIS_URL`, as in Chapter 9; the history service takes `REDIS_URL` and its own `HISTORY_DATABASE_URL`. If you run Chapter 9's worker too, start it as `OUTBOX=true node worker.mjs`, or the notes it imports send no events. Sign up, create a note tagged `travel`, and change it to add `family`, as in Chapter 6, then ask the history service, with the user id that `/auth/me` returns:

```bash
curl -s -H "x-user-id: <your user id>" localhost:8081/notes/<the note's id>/history
curl -s -H "x-user-id: <your user id>" localhost:8081/tags
```

In the reference's run, the history listed both versions within a second of the change, and the tags route answered `{"tags":[{"tag":"family","count":1},{"tag":"travel","count":1}]}`. Stop the history service, change the note twice more, and start it again: the two missed versions arrive, because the stream kept them.

### Step 5: Kafka (week 2)

Start one Kafka broker, in KRaft mode, from the Compose file:

```bash
docker compose -f compose.kafka.yaml up -d --wait
```

Write `publish` and the consuming loop in `bus-kafka.mjs`. Each event's key is its note's id, so all of one note's events go to one partition, in order. `inGroups`, at the top of the file, is complete: it cuts a long list of events into groups that Kafka will take.

```js
  async function publish(events) {
    if (events.length === 0) return;
    if (!connected) { await producer.connect(); connected = true; }
    // TODO: for each group that inGroups(events) returns, one producer.send({ topic, messages }),
    // with a message per event: its key is the note's id, and its value the event as JSON. Await
    // each send before the next, so the events stay in order, and let its error through: the relay
    // marks events as published once publish() returns.
    throw new Error('TODO: publish');
  }
```

The loop below handles one event at a time. `stuck` is a map the complete code keeps: each paused partition, with the offset of the event that failed there. A timer goes back to those offsets every 10 seconds, and resumes the partitions. In Chapter 23's log, you committed the offset you had just handled. Kafka wants the next one to read: after the event at offset 7, commit 8. Committing 7 would bring that event back after a restart.

```js
      eachMessage: async ({ partition, message, pause }) => {
        if (stuck.has(partition)) return;
        // TODO: parse message.value (a Buffer) as JSON, and await handler(event). Then commit the
        // offset of the next message to read: consumer.commitOffsets([{ topic, partition, offset }]),
        // where offset is message.offset + 1, as a string (offsets are strings: use BigInt).
        // If the handler throws: commit nothing, note where to come back to, with
        // stuck.set(partition, message.offset), call pause(), and log.
        throw new Error('TODO: eachMessage');
      },
```

```bash
KAFKA_BROKERS=localhost:9092 node --test test/ch26-kafka.test.mjs
```

Then run Step 4's relay and history service with `KAFKA_BROKERS=localhost:9092` set, and check the history again. The first consumer in a group takes a few seconds to join before it reads anything.

### Step 6: change data capture (week 2)

Turn on logical decoding, which needs a restart of Postgres:

```bash
psql -d notes_dev -c "ALTER SYSTEM SET wal_level = logical"
brew services restart postgresql@16
psql -d notes_dev -c "SHOW wal_level"
```

Write the message handler in `relay-cdc.mjs`. Everything around it, creating the publication and the slot, starting and stopping, and the heartbeat, is complete. So is the `acknowledge` helper the handler calls, which remembers the last position it acknowledged. The library has a timer that acknowledges every position that has arrived, even before the bus has its events, so the relay turns it off. Postgres's keepalives can ask "are you still there, and how far have you got?", and the relay answers them itself. When everything that arrived is published, it confirms the keepalive's own position. Otherwise it answers with the last position it confirmed. Postgres asks a reader for an answer once it hasn't heard from it for half of `wal_sender_timeout` (60 seconds by default), and drops a reader that stays silent for all of it. The last CDC test lowers it to 2 seconds. It checks that an idle relay stays connected, and that no answer confirms a write still waiting to be published. The handler you write:

```js
    const handle = async (message) => {
      if (failed) return;
      // TODO: message.tag is 'begin', 'relation', 'insert', 'message', 'commit' or another kind.
      // - 'begin': start an empty batch.
      // - 'insert' where message.relation.name is 'outbox': add toEvent(message.new) to the batch.
      // - 'commit': publish the batch (if it isn't empty), then acknowledge the transaction with
      //   await acknowledge(message.commitEndLsn), the helper above, even when there was nothing to
      //   publish: a heartbeat (below) is such a transaction. If either throws, acknowledge nothing:
      //   set `failed` to the error, log it, and call service.stop(), so Postgres sends this
      //   transaction again on the next start. Ignore every other tag.
      throw new Error('TODO: the CDC relay');
    };
```

```bash
CDC_TESTS=1 node --test test/ch26-cdc.test.mjs
```

Then switch over: start `node relay.mjs --cdc` with the same environment, which creates the slot, and stop the polling relay once both have caught up. Events both send in between are duplicates, which the history service ignores; stopping the poller first would lose any write made before the slot existed. If a publish fails, or Postgres ends the connection it reads from, `node relay.mjs --cdc` exits with status 1, so a supervisor (Chapter 13) can start it again; the slot keeps its place. Watch the slot while you write notes:

```sql
SELECT slot_name, active, pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn) AS bytes_behind FROM pg_replication_slots;
```

### Step 7: measure the difference

`compare.mjs` writes 100 notes, 20 ms apart, through each relay in turn, and measures how long each event takes from its commit to the history service. Then it counts each relay's transactions in 10 idle seconds: the polling relay's polls, and the CDC relay's heartbeats. It works in two databases of its own, `notes_compare` and `notes_compare_history`. At the end it drops them, its slot and its stream or topic, even when you stop it with Ctrl-C, so it leaves your notes, outbox and history alone:

```bash
export DATABASE_URL=postgres://localhost/notes_dev
node compare.mjs
KAFKA_BROKERS=localhost:9092 node compare.mjs
```

The reference's runs in the sandbox, three on each bus:

| Bus | Relay | Delay, median | Delay, max | Transactions in 10 s idle |
| --- | --- | --- | --- | --- |
| Redis stream | Polling every 100 ms | 54–57 ms | 99–107 ms | 98 |
| Redis stream | CDC | 1.5–2.2 ms | 8–12 ms | 1 |
| Kafka | Polling every 100 ms | 68–76 ms | 135–147 ms | 98–99 |
| Kafka | CDC | 2.8–3.1 ms | 8–12 ms | 1 |

Polling adds about half its interval on average, because an event waits for the next poll. CDC adds almost nothing, and while idle it makes only its heartbeat, about a hundredth of the polling relay's transactions. Copy your table into your write-up.

## Break it

1. **Mark, then publish.** In `runOnce`, mark the rows published and `COMMIT`, then publish in a new transaction. The test `a failed publish marks nothing` fails with `nothing marked after the failure`: the bus was down, and the rows already say they were published, so those events are lost for good.
2. **Forget `ON CONFLICT`.** Remove `ON CONFLICT DO NOTHING` from the version insert in `applyEvent`. A redelivered event now fails with `duplicate key value violates unique constraint "note_versions_pkey"`, and a consumer that retries it fails forever. The idempotency check is what turns at-least-once delivery into an effect that happens once.
3. **Publish without a key.** In `bus-kafka.mjs`, send messages without `key`. KafkaJS then spreads one note's events across partitions, and `events keyed by note keep their order` fails with `note n-a's events arrive in the order they were sent`, in 3 runs of 3. In one run, n-a's events arrived as 5, 17, 29, 1, 13, 25, 37, 9, 21, 33.
4. **Stop the CDC reader.** Create the slot, stop the relay, and write 1,000 notes with 500-character bodies. The query in Step 6 shows Postgres holding about 2 MB of log for the slot (1,980,728 bytes in the reference's run). Start the relay, and once it catches up, the number falls to 0. It stays close to 0 after that, whatever other tables and databases write, because the relay answers Postgres's keepalives. That number is how far the reader is behind. The log Postgres actually keeps for the slot starts at its `restart_lsn`, a little further back, and the log is shared by every database on the server; `wal_status` and `safe_wal_size` in the same view warn when it's running out of room. Left stopped, it grows until the disk fills.

## Check

**1. Why can't the notes app just call `bus.publish` after its `INSERT` commits?**

<details><summary>Answer</summary>

Because those are two writes to two systems, and nothing makes them both happen. A crash after the commit and before the publish loses the event; publishing first announces a change that may then roll back; and two concurrent updates can commit in one order and publish in the other. The outbox makes the event part of the database transaction, so it exists if and only if the change committed, and a relay delivers it afterward, retrying as long as it takes.

</details>

**2. The history service receives event 7 for a note after it has already applied event 9. How can that happen, and what should it do?**

<details><summary>Answer</summary>

Event 7 failed or timed out the first time, stayed unacknowledged, and was delivered again after event 9 had been handled. Or it happened during the switch from the polling relay to the CDC relay. Event 7 was written just before the slot existed, so only the poller could send it, at its next poll. Event 9 was written just after, and the CDC relay sent it at once. The service keeps version 7 in the history, ordered by event id, but must not let it overwrite the current state that event 9 set. That's why it stores the id of the last event it applied to each note, and treats anything older as stale.

</details>

**3. Why does the Kafka bus key every event by its note's id, and what does that cost?**

<details><summary>Answer</summary>

Kafka keeps order only within a partition, and the key decides the partition, so one note's events stay in order while different notes spread across partitions and consumers. The cost is that one busy key loads one partition, which a hot note or a hot user turns into a hot spot (Chapter 20), and that a slow or failing event holds up everything behind it in its partition.

</details>

**4. A teammate proposes a database trigger instead of the app-written outbox, so that nobody can forget to add the row. What would you check before agreeing?**

<details><summary>Answer</summary>

When the trigger fires, and whether the event is complete then: a row trigger on `notes` fires before the note's tags are written, so it needs to be a deferred constraint trigger that runs at commit. What it costs on every write. How it's tested, reviewed and deployed, since it lives in the database, not the code. Whether events from it are business facts or row changes, which consumers then depend on. A tested store method, or a CDC tool such as Debezium, often answers the "someone will forget" worry with less hidden logic.

</details>

**5. The CDC relay is down for a weekend. What happens to Postgres, and how do you protect it?**

<details><summary>Answer</summary>

The replication slot keeps every bit of write-ahead log since the relay's last acknowledgment, so the log grows at the write rate: at 100 writes a second and about 2 KB each, tens of gigabytes. If the disk fills, Postgres stops. Protect it by alerting on how far each slot is behind (`pg_replication_slots`), by setting `max_slot_wal_keep_size` so Postgres invalidates a slot before the disk fills, and by dropping slots nobody reads. An invalidated slot means the relay must start again from a snapshot.

</details>

## Hard problems

**1. Run the split in Compose.** Add the relay and the history service to Chapter 13's `compose.yaml`, with the history service's own database. Route `/history/` through nginx to the history service, with `auth_request` to a notes app route that checks the session cookie and returns the user's id in a header, which nginx passes on as `X-User-Id`. [`auth_request`](https://nginx.org/en/docs/http/ngx_http_auth_request_module.html) is an nginx directive: before it passes a request on, nginx asks another route about it. A 2xx answer lets the request through, and a 401 or 403 refuses it. The history service listens on 127.0.0.1, which inside a container means that container alone, so set `HOST=0.0.0.0` in its environment, and publish no port for it. Done when `curl` through port 8080 shows a signed-in user's history, answers 401 without a session cookie, and ignores an `X-User-Id` header sent by the client.

**2. Port the bus to Confluent's client.** Rewrite `bus-kafka.mjs` with `@confluentinc/kafka-javascript`, using its KafkaJS-compatible API. Done when the 3 Kafka tests pass with it, and your write-up lists every difference you hit, including what `npm audit` reports after installing it and why.

**3. Keep the outbox small, and try the trigger.** First, a cleanup job that deletes outbox rows published more than a day ago, in batches of 1,000, without slowing the relay's query. Under the CDC relay nothing sets `published_at`, so delete by age alone: the slot reads each insert from the log, not from the table, so a deleted row's event still arrives. Keep a day's rows anyway: if the slot is ever lost, the polling relay can send them again from the table. Then a second migration, on a copy of the database, that writes outbox rows from a deferred constraint trigger instead of `recordEvent`. Done when the cleanup keeps the table near a day's rows under Chapter 12's load test, and the trigger writes the same rows as `recordEvent` for a create, an update that changes only tags, and a delete; your write-up compares the two.

**4. Debezium for real.** Run Debezium Server, or Kafka Connect with Debezium's Postgres connector, against the notes database, with its outbox event router reading your `outbox` table and publishing to Kafka. [Debezium Server](https://debezium.io/documentation/reference/stable/operations/debezium-server.html) is one standalone program that reads the database and publishes, so it's the lighter start. Kafka Connect is a separate service that runs many connectors, as larger teams do. Done when the history service consumes Debezium's events, unchanged or with a small adapter, and your write-up says what Debezium gives you that `relay-cdc.mjs` doesn't, such as snapshots and schema changes.

**5. Design: the history service is down for six hours.** During a launch, the history service crashes and stays down for six hours. Walk through what happens at each stage, on the Redis stream and on Kafka, and what you'd change. Done when your answer covers the outbox, the relay, the bus's retention, the catch-up, and what users see.

<details><summary>Answer</summary>

The notes app doesn't notice: its writes only add outbox rows. The relay keeps publishing, so the unpublished backlog doesn't grow. The bus is where the two designs differ. A Redis stream trimmed at 100,000 events loses the oldest unread ones once six hours of events pass that number, and the history service comes back with gaps it can't see. Kafka keeps a week of events by default, so the consumer group's committed offsets still point at events it has. When the service returns, it works through the backlog, as fast as `applyEvent` goes, and the history is stale until it catches up: show users when the history was last updated. Changes: size the stream from the write rate times the longest outage you plan for, or use Kafka's retention; alert on consumer lag, the number of events the group hasn't handled yet; and make catch-up fast, for example by applying events in batches.

</details>

## Write-up

In `notes/ch26.md`, write three things. First, why the history service was a reasonable first service to split out, and one part of the notes app that would be a bad one. Second, your Step 7 table, with what each relay costs. Third, in your own words, the difference between at-least-once delivery and an effect that happens once.

## At work

For a system you know:

1. Find one place where a service writes to its database and then tells another system: publishes a message, calls an API, or updates a cache. Work out what happens if it crashes between the two.
2. Find a consumer of events or messages in your stack, and check what it does with a duplicate and with an event that arrives late.
3. Draw the services one user request touches, and mark which calls are synchronous and which are events.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
