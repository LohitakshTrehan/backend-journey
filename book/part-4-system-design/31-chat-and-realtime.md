# 31 · Chat and realtime: WebSockets, ordering and presence

A chat message must reach people connected to other servers, in the same order for everyone, exactly once, even when a connection drops in the middle of a send. You'll build a WebSocket chat in Node: two servers joined by Redis, a gapless sequence per conversation in Postgres, presence from heartbeats, and a client that resends what wasn't acknowledged and drops what it has already seen.

## You already know realtime

You've polled an endpoint with `setInterval`, opened an `EventSource` for a progress bar, and shown a message grayed out until the server confirmed it. Each of those has a server side.

| On the frontend | On the server |
| --- | --- |
| `setInterval(() => fetch('/messages?after=41'), 3000)` | Short polling: a request every few seconds, most of them for nothing |
| `new EventSource('/events')` | Server-sent events: one long HTTP response the server writes events into |
| `new WebSocket('wss://...')` and `onmessage` | A connection the server holds open, and must track, for as long as the tab lives |
| A message shown at once with a temporary id, then marked sent | A client message id the server stores once, and an ack carrying the server's sequence number |
| Reconnecting after the laptop wakes up | Sending again whatever wasn't acked, and catching up from the last message seen |
| A green dot next to a name | Presence: heartbeats that keep a key alive in Redis |

## Four ways to hear from the server

HTTP is request and response: the server speaks only when asked. A chat needs the server to speak first, when someone else sends a message. Four ways to get there:

**Short polling.** The client asks every few seconds whether anything is new.

- Example: `GET /messages?after=41` every 3 seconds, answered at once, usually with nothing.
- Pros: plain HTTP, so every proxy, cache and load balancer handles it, and a server holds no state between requests.
- Cons: a message waits up to a whole interval, and most requests find nothing: a million idle clients polling every 3 seconds are 333,000 requests a second.

**Long polling.** The client asks, and the server holds the request open until something arrives or a timeout passes, then the client asks again at once.

- Example: `GET /messages?after=41` waits up to 30 seconds; a message at second 12 answers it then, and the client sends the next request.
- Pros: messages arrive almost at once, still over plain HTTP.
- Cons: the server holds a request per client, and each message costs a whole new request. Messages that arrive between one answer and the next request must be kept until it comes: in the database, which the `after=41` cursor reads, or in a buffer on the server.

**Server-sent events.** One HTTP response that never ends: the server writes events into it as text, `data:` lines with an `id:`. The browser's `EventSource` reconnects by itself and sends the last id it saw in a `Last-Event-ID` header, so the server can resume from there.

- Example: `GET /events` answers `200` with `Content-Type: text/event-stream`, then writes `id: 42` and `data: {"body":"hi"}` whenever a message arrives.
- Pros: plain HTTP, built-in reconnection and resume, and it suits one-way streams: notifications, live scores, an AI model's tokens. Chapter 30's "new posts" pill is one: the server can send an event when someone you follow posts, instead of the page polling for it.
- Cons: one direction only, so sending still takes a separate request; text only; and over HTTP/1.1 a browser allows only six of them per domain, which a few open tabs use up (HTTP/2 lifts that limit). And a proxy may buffer: it collects a response before passing it on, so events arrive late and in clumps. nginx does this by default, until the response carries `X-Accel-Buffering: no`.

**WebSockets**, the lab's choice. The client sends an HTTP request asking to upgrade; the server answers `101 Switching Protocols`, and the same TCP connection then carries small frames both ways (RFC 6455). Ping and pong frames check that the other side is still there. A browser answers a server's ping by itself, but its `WebSocket` API can't send a ping or see a pong, so the lab's clients send `heartbeat` frames of their own.

- Example: `new WebSocket('wss://chat.example.com/?user=ann')`, then `ws.send(JSON.stringify({ type: 'send', body: 'hi' }))` one way and `onmessage` the other.
- Pros: both directions on one connection, a few bytes of overhead per frame, and text or binary.
- Cons: the server must hold and track every connection, and a load balancer must allow connections that last hours. With nginx, for one, you must set the `Upgrade` and `Connection` headers yourself, or it won't pass the upgrade on. By default it also closes a connection when the server behind it has sent nothing for 60 seconds ([WebSocket proxying](https://nginx.org/en/docs/http/websocket.html)). Reconnecting, resuming and keeping order are yours to build, which is most of this lab. A browser sends its cookies with the upgrade request, and WebSockets aren't covered by CORS. So a server that signs users in with cookies must check the `Origin` header and refuse other sites (RFC 6455, section 10.2), or another page could open a socket as its visitor. Chapter 6's `SameSite=Lax` cookie keeps out pages on other sites, but not a page on another subdomain of the same site, such as `blog.example.com`, and a cookie marked `SameSite=None` lets any page in.

|  | Direction | Latency | Connection | Reconnect and resume | Through proxies |
| --- | --- | --- | --- | --- | --- |
| Short polling | Client asks | Up to the interval | None held | Nothing to resume | Always |
| Long polling | Client asks | Almost none | One request held | The next request's `after` | Usually, with timeouts |
| Server-sent events | Server to client | Almost none | One response held | Built in, `Last-Event-ID` | Usually; buffering proxies delay it |
| WebSockets | Both ways | Almost none | One socket held | Yours to build | Needs upgrade support |

When data is written, a server often updates copies of it straight away: a cache, a search index, a follower's feed. Pushing changes to the browser adds one more copy to that list, the one on the user's screen. The client reads its starting state once, then follows a stream of changes (Ref: DDIA: chapter 12 page 512). A device that was offline catches up the way a consumer of a log does, by asking for everything after the last position it saw. That position is the consumer's offset in Kafka, and the conversation's sequence number in this lab (Ref: DDIA: chapter 11 page 449). A phone with the app closed holds no socket at all: to tell its owner about a new message, the server sends a push notification through Apple's or Google's push service, as Chapter 32's notifications service does.

## The shape of a chat system

Each connection lives on one server, so the hard part is everything between servers. The lab's path for a message:

1. Ann's client sends `{ type: 'send', conversationId, clientMsgId, body }` to server A.
2. Server A stores it in Postgres, which gives it the conversation's next sequence number, its seq.
3. Server A publishes the message on the conversation's Redis channel. Every server subscribes, and each one passes it to the members connected to it.
4. Server A acks Ann with the seq. Her client stops holding the message for a resend.

![A message is stored, then published to every server, then acked](../images/ch31-chat-path.png)

Step 3 uses [Redis pub/sub](https://redis.io/docs/latest/develop/pubsub/), short for publish and subscribe. A **channel** is only a name. A client subscribes to it, or to a pattern of names such as `conversation:*`, and Redis passes on whatever is published there from then on. It stores nothing: a server that isn't connected at that moment never gets the message. Chapter 9's streams keep their entries, but the lab doesn't need that here, because Postgres already has every message.

Steps 2 and 3 are Chapter 26's dual write: a server can die after it stores a message and before it publishes it. The lab needs no outbox, because both ends can repair the loss. Ann got no ack, so her client sends the message again, and the server publishes a repeat too. If she never comes back, the message is still in Postgres, and the next sync finds it. Chapter 26's consumers had no way to see that something was missing, which is why they needed one.

The servers hold state: their sockets. WhatsApp reported more than 2 million TCP connections on one server in 2012, so a server can hold many, but a deploy or a crash drops them all at once. Every client then reconnects at once, so reconnections need Chapter 28's backoff with jitter, over a window that fits the crowd. Two million clients whose first tries are spread over one second still arrive at 2 million a second; spread over 100 seconds, they arrive at 20,000 a second. The lab's client spreads its first try over one second, enough for a lab; a server with a million clients needs a wider window, or deploys that close its sockets a few at a time.

The server also holds what a connection can't take yet. `ws.send` never waits: when a phone reads slowly, the bytes stay in the server's memory, and 10,000 phones that each fall 1 MB behind cost it 10 GB. A client can also send faster than Postgres stores, and then its frames pile up. The answer to both is **back-pressure**: the slower side makes the other one wait. So the lab's server reads a long history 25 messages at a time, and waits for each page to leave. It stops reading a client's socket while 100 of its frames wait to be handled, and TCP makes that client wait. Live messages can't wait, so a socket with over 1 MB unsent is cut off. Its client loses nothing: it reconnects and syncs. Without these limits, one client that asked 40 times for a history of 20,000 messages, and read nothing, ended a server with a 300 MB heap in 7 seconds.

## Getting a message to the right server

A message sent through server A must reach members connected to servers B to Z. Four ways:

- **Every server hears every conversation**, the lab's choice. Example: each server subscribes to the Redis pattern `conversation:*` and drops what it has no members for. Pros: no registry of who is where, and a new server needs no setup. Cons: every server receives every message, so with 50 servers and 10,000 messages a second, Redis sends 500,000. Redis pub/sub is also at-most-once: a server that's disconnected for a moment misses those messages for good. The lab's sync repairs that, but only once a client notices that a number is missing. In a Redis Cluster, this kind of pub/sub is broadcast to every node, so adding nodes doesn't spread it; sharded pub/sub (`SSUBSCRIBE`, from Redis 7) does, but has no pattern form, so the lab would move to the second option.
- **Servers subscribe to the conversations they need.** Example: when a member of conversation 42 connects to server B, B subscribes to `conversation:42`, and unsubscribes when the last one leaves. Slack's gateway servers subscribe this way to the channel servers that own each channel. Pros: traffic grows with interest, not with the number of servers. Cons: subscriptions change with every connect and disconnect, and a message published during a subscription change can be missed.
- **A registry of where each user is.** Example: when Bo connects to server B, B records `bo → B`; server A looks Bo up and sends to B directly. Pros: one hop, and only to the servers that need it. Cons: the registry must change on every connect, disconnect and crash, and a stale entry sends messages to a server Bo has left.
- **A partitioned log**, Chapter 26's Kafka, keyed by conversation. Example: messages go to the partition for conversation 42, and every connection server reads every partition, each in a consumer group of its own, and drops what it has no members for. In one shared group, each message would reach only one server, usually not the one holding the member's socket. Pros: durable, replayable, ordered within a conversation, and a server that was down reads on from its offset instead of missing messages. Cons: more latency and more to run, and every server still reads everything, as in the first option, unless conversations are assigned to servers.

Slack uses the second way at scale: channel servers own channels by consistent hashing (Chapter 20), and gateway servers, which hold the WebSockets, subscribe to the channel servers their users need. Slack reports delivering a message across the world in about 500 ms.

## One order for everyone

Everyone must see a conversation's messages in the same order, and that order must make sense. Timestamps can't promise that. Clocks on two servers disagree, by milliseconds or worse (Chapter 22), so a reply stamped by a server whose clock is behind can sort before the message it answers. A message stamped early can also arrive after later ones are already on screen, and land in the past. And timestamps have gaps by nature, so a client can't tell a missing message from a quiet moment. The lab gives each conversation one counter, and every message the next number. One place hands out the numbers, as a single leader increments a counter for each write in its log (Ref: DDIA: chapter 9 page 343-344). Five ways to make that number:

- **A counter row, locked**, the lab's choice. Example: `SELECT last_seq FROM conversations WHERE id = 42 FOR UPDATE`, then store the message as `last_seq + 1` and save the new count, in one transaction. Pros: no gaps and no repeats, because each append waits for the one before. Cons: one conversation's appends run one at a time, so a channel taking thousands of messages a second is a hot spot (Chapter 20).
- **A database sequence.** In Postgres, a sequence is a counter of its own, the one behind Chapter 4's `bigserial`. Example: `nextval('messages_seq')` takes the next number and never gives it back, even if the transaction rolls back. Pros: fast, with no row lock. Cons: one sequence shared by every conversation leaves each conversation's numbers full of gaps, and a rolled-back insert leaves gaps too, so a client can't tell a gap from a lost message.
- **The highest seq plus one, with a unique constraint.** Example: insert `max(seq) + 1`; if another append took that number, the insert fails and you try again. Pros: no lock held while you work. Cons: under contention most attempts fail and retry.
- **Redis `INCR`.** Example: `INCR seq:42` before the insert. Pros: one in-memory operation and no row lock, so it takes load off Postgres. Cons: it's outside the database's transaction, so a failed insert leaves a gap, and a Redis that loses its data starts counting again from 0.
- **Snowflake IDs** (Chapter 29). Example: each server makes IDs that sort by time. Pros: no coordination at all, and Discord orders its messages this way. Cons: two servers' clocks decide the order of two messages sent in the same moment, and IDs aren't consecutive, so a client can't detect a missing message from them.

Why insist on no gaps? Because then the client can detect a lost message: if it has 41 and receives 43, it knows 42 is missing, and asks for it.

## Delivering each message once

Networks lose messages and acks. A sender whose ack never came doesn't know whether the server stored the message. Three choices:

- **At most once.** Example: send once, never again. Pros: simple, never a duplicate. Cons: a lost message is gone. Redis pub/sub works this way.
- **At least once.** Example: send until acked. Pros: nothing is lost while the sender lives. Cons: a lost ack makes a duplicate.
- **At least once, then drop repeats**, the lab's choice: the effect of exactly once. Example: each message carries a `clientMsgId`, made once by the sender's client. The server stores one message per conversation, sender and id, as Chapter 10's idempotency keys did, and acks a retry with the seq it gave the first time. The id alone makes it a retry: with another text, it still gets the first message's seq, and the new text is dropped. Chapter 10 answers `422` to that. The lab doesn't compare the texts, because the client makes each id once, for one message. Each receiver drops any seq it has already seen. The sender's client sends a message again after any error but a refusal (not a member, or a bad message), because the server may have stored it before the error. So the server must refuse what it can never store. A NUL, the character with code 0, can't go into a Postgres text, so that insert would fail on every try, and the client would send the message forever. Pros: no loss and no visible duplicate. Cons: state on both ends, the server's unique key and the client's last seq.

Three things together make the lab's choice work: the copy Ann's client keeps, the id the server stores, and the last seq Bo's client has. Choose when server A dies. The later it dies, the more of the three are needed to get the message through once. Blue marks the one that each choice adds.

![Wherever server A dies, Bo sees the message once](../images/ch31-server-dies.png)

*[Click here to play with this interaction](../assets/ch31-server-dies/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#29c31219-761d).*

A message broker works the same way. It redelivers a message whose ack never arrived, and redelivery can change the order of messages (Ref: DDIA: chapter 11 page 445-446). So the lab's client hands on a message only when its seq is the next one. On a gap it asks the server for everything after the last seq it has.

That request is a sync, and the picture starts with one out: 42 never reached Bo, and 43 did. Press **The sync answers** to see what comes back. Then press **Start again**, and lose or repeat messages in any order you like.

![Bo's screen never skips a number, whatever the network does](../images/ch31-gap-and-sync.png)

*[Click here to play with this interaction](../assets/ch31-gap-and-sync/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#29c31219-761d).*

Many apps show a second kind of ack: delivered, then read, as WhatsApp's ticks do. Those are acks from the receivers' devices, not the server's, and Hard problem 2 builds them.

## Presence

A green dot means "this person has a connected device right now". Three ways to know:

- **Heartbeats with an expiring key**, the lab's choice. Example: every 5 seconds the client sends a heartbeat, and its server sets `presence:bo` to expire in 15 seconds. Pros: a crashed laptop, a phone in a tunnel and a server killed mid-flight all end in the same way: the key expires. Cons: someone who just left shows online for up to 15 seconds, and every user costs a write every 5 seconds.
- **Connect and disconnect events.** Example: mark Bo online when his socket opens, offline when it closes. Pros: instant, no periodic writes. Cons: a connection that dies without closing, a half-open TCP connection, never sends the event, so Bo stays online forever. The lab's servers also drop sockets that send nothing for 15 seconds, for this reason. The lab's client has the same blind spot: it learns that a connection died only when its operating system says so. Say the server loses power, or a home router restarts and its NAT, which rewrites addresses at the edge of a network (Chapter 7), forgets the connection. No close arrives. TCP keeps sending the client's heartbeats again, and can take many minutes to give up. A production client also expects an answer to its heartbeats, and reconnects when none comes.
- **Last seen.** Example: store when Bo was last active, and show "last seen 5 minutes ago". Pros: one write per activity, and no live state. Cons: it says when, not whether.

Telling people when presence changes is a fan-out, as Chapter 30's posts were: someone with 2,000 contacts going online would notify 2,000 people. So Slack sends each client presence only for the users visible on its screen. The lab answers presence when asked.

## Where the history lives

Three ways to keep a conversation's messages:

- **Postgres, keyed by conversation and seq**, the lab's choice. Example: `PRIMARY KEY (conversation_id, seq)`, so a page of history is one index range. Pros: transactions for the counter and the idempotency check, and one database you already run. Cons: one server's disk and write rate, until you shard by conversation (Chapter 20).
- **A wide-column store, partitioned by conversation and time.** This is Chapter 17's Cassandra, or ScyllaDB, which is compatible with it: rows that share a partition key are stored together, in order. Example: Discord stores messages in partitions of channel and time bucket, with Snowflake IDs inside each. In 2023 it reported moving trillions of messages from 177 Cassandra nodes to 72 ScyllaDB nodes. Pros: writes spread across many machines, and old buckets are never touched again. Cons: a busy channel makes a hot partition that slows its whole node, which Discord reported.
- **A store per device, until delivered.** Example: the server keeps a message only until every member's device has fetched it, and history lives on the devices. Pros: little to store, and it suits end-to-end encryption, where the server can't read messages anyway. Cons: a new device can't fetch old history from the server.

## Editing together: CRDTs and operational transformation

Chat appends messages, so one sequence number orders everything. A shared document is harder: two people change the same text at the same moment. Each person's copy works like a leader in multi-leader replication: it accepts edits at once, and the copies must agree afterward (Ref: DDIA: chapter 5 page 170-171). Three ways to merge:

- **Last write wins.** Example: keep the version with the later timestamp. Pros: simple. Cons: one person's edit silently disappears (Chapter 19).
- **Operational transformation**, which Google Docs and Etherpad use (Ref: DDIA: chapter 5 page 174). Example: the text is `cat`. Ann inserts `s` at position 3, making `cats`, while Bo deletes position 0, making `at`. Applied as sent, Ann's insert lands at position 3 of `at`, past its end. So a central server orders the operations and transforms Ann's against Bo's: her insert moves to position 2, and both see `ats`. Pros: small operations, and decades of use. Cons: in practice it relies on a central server to order the operations. Algorithms without one exist, but the first, published in 1989, had correctness problems found years later, and proofs for the rest are long and error-prone.
- **CRDTs**, Chapter 19's conflict-free replicated data types, merge concurrent edits by design (Ref: DDIA: chapter 5 page 174). Example: every character gets a unique id, such as `(ann, 7)`, and an insert says "after id `(bo, 3)`", not "at position 3". A delete marks a character as removed, a tombstone, instead of shifting the positions of the rest. Copies that apply the same operations end with the same text, in any order that keeps each operation after the ones it depends on: an insert after the character it follows, a delete after its insert. Pros: no central server is needed, edits work offline, and merges always succeed. Cons: an id per character and tombstones cost memory, and with some algorithms, words that two people type at the same spot can come out shuffled together: `milk` and `eggs` as `meiglgks` ([Interleaving anomalies](https://martin.kleppmann.com/papers/interleaving-papoc19.pdf)). Figma's multiplayer editing is inspired by CRDTs but keeps a central server that settles every conflict.

The picture sends Ann's and Bo's edits to `cat` in three ways. Switch between **As sent**, **Transformed** and **By id**, and look at what Bo's copy is told to do.

![Ann adds an s, Bo deletes the c: a position goes stale, an id doesn't](../images/ch31-three-merges.png)

*[Click here to play with this interaction](../assets/ch31-three-merges/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#29c31219-761d).*

Hard problem 1 builds a text CRDT and runs it over the lab's chat.

## What the lab builds

`store.mjs` keeps conversations, members and messages in Postgres; you write `append`, which hands out each conversation's next seq and stores a retry once. `server.mjs` is a chat server on the `ws` library; you write `onSend`, `deliver`, `onHeartbeat` and `isOnline`. The connection handling, frame parsing, `onSync` and the silent-socket sweep are complete. `client.mjs` is the client; you write `receive`, which keeps order and drops repeats, and `onOpen`, which resends and catches up after a reconnect. Reconnecting with Chapter 28's backoff, heartbeats and `requestSync` are complete. `rules.mjs` says what a message may be, and `cli.mjs` is a terminal client for trying it by hand; both are complete.

Client and server speak in frames, each a JSON object with a `type`. A client sends four kinds: `send` (a message), `sync` (everything after a seq), `heartbeat`, and `presence` (who's online?). A server sends five: `ack` (stored, with its seq), `message`, `synced` (a sync's answer is complete), `presence` (the answer) and `error`, which names the request that failed. Three error codes are refusals, so the client doesn't ask again: `not_a_member`, `bad_message`, and `bad_sync`, for a sync whose seq isn't a whole number.

A message's text is 1 to 4,000 characters, and its `clientMsgId` 1 to 100, with no NUL in either. Both sides check, with the same `rules.mjs`. The server refuses anything else with the code `bad_message`. The client refuses such a text before it sends it, which matters most for a long one. The server closes a connection that sends a frame over 64 KB. So a pasted log, sent again on each new connection, would close them all, and nothing behind it would ever be stored.

The lab's server believes the name in `?user=`. That stands in for a sign-in, and it's fine only on your own machine: anyone could read anyone's messages. A page can't add an `Authorization` header to a WebSocket, because the [constructor](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/WebSocket) takes only an address and protocol names. So a real chat checks the session cookie that arrives with the upgrade request, together with `Origin`. Or the client fetches a short-lived token over HTTP, and sends it in its first frame.

## Read alongside

**Core, this week:**

- **DDIA** chapter 12, "Pushing state changes to clients" and "End-to-end event streams", page 512-513, and chapter 11, "Acknowledgments and redelivery", page 445-446, and "Consumer offsets", page 449.
- **High Performance Browser Networking** (Ilya Grigorik, free online): [chapter 17, WebSocket](https://hpbn.co/websocket/).
- **AlgoMaster** System Design Interviews: [Pushing Real-time Updates](https://algomaster.io/learn/system-design-interviews/realtime-updates) and [Design WhatsApp](https://algomaster.io/learn/system-design-interviews/design-whatsapp).
- **Jordan has no life** (YouTube): [Design Facebook Messenger/WhatsApp](https://www.youtube.com/watch?v=IbwgUJcGMnA) and [Long Polling, Websockets, Server Sent Events - Who Wins?](https://www.youtube.com/watch?v=fIwOd4PToAY).
- **Free:** Slack's [Real-time Messaging](https://slack.engineering/real-time-messaging/), and MDN's [WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API).

**Go deeper:**

- **DDIA** chapter 5, "Collaborative editing", page 170-171, and "Automatic Conflict Resolution", page 174. Chapter 9, "Sequence Number Ordering", page 343-344.
- **High Performance Browser Networking:** [chapter 16, Server-Sent Events](https://hpbn.co/server-sent-events-sse/), and [chapter 15, XMLHttpRequest](https://hpbn.co/xmlhttprequest/), on polling and long polling.
- **AlgoMaster** System Design: [WebSockets](https://algomaster.io/learn/system-design/websockets), [Long Polling](https://algomaster.io/learn/system-design/long-polling), [Server-Sent Events (SSE)](https://algomaster.io/learn/system-design/server-sent-events), [Heartbeats](https://algomaster.io/learn/system-design/heartbeats), [CRDTs](https://algomaster.io/learn/system-design/crdts) and [Operational Transformation](https://algomaster.io/learn/system-design/operational-transformation). API Design: [Long Polling vs SSE vs WebSockets](https://algomaster.io/learn/api-design/long-polling-vs-sse-vs-websockets) and [WebSocket Protocol Design](https://algomaster.io/learn/api-design/websocket-protocol-design). System Design Interviews: [Design Slack](https://algomaster.io/learn/system-design-interviews/design-slack) and [Design Google Docs](https://algomaster.io/learn/system-design-interviews/design-google-docs).
- **Jordan has no life:** [12: Design Google Docs/Real Time Text Editor](https://www.youtube.com/watch?v=YCjVIDv0zQY).
- **Free:** RFC 6455, [The WebSocket Protocol](https://www.rfc-editor.org/rfc/rfc6455). MDN's [EventSource](https://developer.mozilla.org/en-US/docs/Web/API/EventSource). Redis's [Pub/sub](https://redis.io/docs/latest/develop/pubsub/), on its at-most-once delivery. Discord's [How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages). Figma's [How Figma's multiplayer technology works](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/). [crdt.tech](https://crdt.tech/), a guide to CRDTs and their papers.

## Lab

The lab is a Node project in `labs/ch31-chat/`, with `ws`, `pg` and `redis`. It needs the Postgres from Chapter 4 and the Redis from Chapter 8. Its tests make their own database from `TEST_DATABASE_URL` (named after it, plus `_ch31`) and their own Redis key prefix. They run two servers inside the test process, and the last test starts two more as processes of their own:

```bash
cd labs/ch31-chat
npm install
TEST_DATABASE_URL=postgres://localhost/notes_test node --test
```

The starter has these files:

- `store.mjs`: `append`, which you write; the schema migration, `createConversation`, `members`, `isMember` and `since`, complete
- `server.mjs`: `onSend`, `deliver`, `onHeartbeat` and `isOnline`, which you write; everything else, complete
- `client.mjs`: `receive` and `onOpen`, which you write; everything else, complete
- `schema.sql`, `rules.mjs`, `backoff.mjs` (Chapter 28's `backoffDelay`) and `cli.mjs`, complete
- `helpers.mjs`: the tests' database and key prefix, a Redis they can cut off, a raw socket that records frames, and a fake server for testing the client alone
- `chat.test.mjs`: 17 tests: 3 for the store, 6 for the servers, 1 for presence, 5 for the client and 2 end to end

At the start, all 17 fail. Each test has a 30-second timeout, so a message that never arrives fails with a message instead of hanging.

### Step 1: one number per message

Write `append` in `store.mjs`:

```js
    // Stores a message with the conversation's next seq: 1, 2, 3, with no gaps and no repeats,
    // however many servers append at once. A message whose sender already sent this clientMsgId in
    // this conversation is a retry: it's returned as it was stored, with duplicate: true, and
    // nothing new is written.
    async append({ conversationId, senderId, clientMsgId, body }) {
      // TODO (Chapter 31): in one transaction (inTransaction(pool, async (client) => { ... })):
      // 1. Lock the conversation's row and read its last_seq: SELECT ... FOR UPDATE. Every append to
      //    this conversation now waits here for the one before it to commit. No row: throw.
      // 2. Look for a message in this conversation from this sender with this clientMsgId. If there
      //    is one, this is a retry: return { message: toMessage(row), duplicate: true }, and write
      //    nothing.
      // 3. Otherwise seq = last_seq + 1: set the conversation's last_seq to it, insert the message
      //    with RETURNING ${COLUMNS}, and return { message: toMessage(row), duplicate: false }.
      // Inside the transaction, query with client only: pool.query would take a second connection,
      // and appends waiting for one while holding another can use up the pool.
      throw new Error('TODO: append');
    },
```

```bash
node --test --test-name-pattern '^store'
```

The second test runs 60 appends at once from three senders, and checks that they got seqs 1 to 60, each once. The third sends one message ten times at once, as a client retrying over several connections might. Inside the transaction, query with `client` only. A `pool.query` there takes a second connection, and 60 appends that each hold one while waiting for another use up the pool's ten. The tests' pool gives up on a connection after 5 seconds, so that mistake fails with `timeout exceeded when trying to connect` instead of hanging.

<details><summary>Hint 1: why the retry check comes after the lock</summary>

Two retries of one message can arrive together, on two servers. If both looked for an earlier copy before taking the lock, both would find none, and both would insert. With the lock taken first, the second waits until the first commits, then finds its row.

</details>

### Step 2: from one server to all

Write `onSend` and `deliver` in `server.mjs`:

```js
  // Stores the message, publishes it for every server, then acks the sender with its seq. A retry of
  // a message already stored gets the same seq, and is published again: receivers drop repeats.
  async function onSend(ws, userId, { conversationId, clientMsgId, body }) {
    // TODO (Chapter 31):
    // 1. If the user isn't a member (store.isMember), send { type: 'error', code: 'not_a_member',
    //    clientMsgId } and stop.
    // 2. Store it with store.append, take the members with store.members, and publish
    //    JSON.stringify({ message, to: members }) on channel(conversationId) with pub.publish. A
    //    duplicate is published too: a server may have died before publishing it the first time.
    // 3. Once the publish has answered (await it), call hooks.beforeAck?.({ userId, message, ws }),
    //    then send { type: 'ack', clientMsgId, conversationId, seq }. If the publish fails, let it
    //    throw: the sender gets an error instead of an ack, and its client sends the message again.
    throw new Error('TODO: onSend');
  }
```

```js
  // Called with each event published on any conversation's channel, by any server: sends the message
  // to every socket on this server whose user is in event.to.
  function deliver(event) {
    // TODO (Chapter 31): for each userId in event.to, send { type: 'message', ...event.message } to
    // every socket in local.get(userId), if there are any: a user can have several tabs and devices.
    // Send with sendFrame, not ws.send: it cuts off a client that reads too slowly.
  }
```

Every server subscribes once, when it starts, to every conversation's channel, and hands each event to `deliver`:

```js
  await sub.pSubscribe(`${prefix}conversation:*`, (message) => {
    try {
      deliver(JSON.parse(message));
    } catch (err) {
      log(`deliver: ${err.message}`);
    }
  });
```

```bash
node --test --test-name-pattern '^servers'
```

The tests connect raw sockets to two servers. A member on the other server must get the message, once, and so must each of the sender's own tabs and devices, while someone outside the conversation must get nothing. The stranger's test also sends frames that the complete code refuses: text that isn't JSON, JSON that isn't an object, such as `null`, messages that break the rules, and a conversation named instead of numbered. Each must get an error, and the server must go on. The order test sends 30 messages back to back on one socket. The server handles one connection's frames one at a time (`ws.queue` in the complete code), so they're stored in the order sent. Only syncs have a line of their own, because one can wait a long time for a slow phone. A third server's hook checks that the message has reached the other server before the ack goes out. A fourth server signs in to Redis as a user that may not `PUBLISH`, so its send must get an error instead of an ack. A fifth server's database fails once on cue, to check that each error frame names the request it answers, and that sending again then works. Then that server loses Redis: a send must get an error at once, and go through once Redis is back.

Three checks are about back-pressure. A slow client asks for a 14 MB history while live messages arrive, and must keep its connection. A client that reads nothing must be cut off: `sendFrame` does that, so `deliver` must send with it. And a client that sends 24 MB while its first message waits for a lock must be made to wait.

<details><summary>Hint 1: who gets the message</summary>

`event.to` lists every member, the sender included: her other devices need the message too, and her own client hands it on like any other, which is how her screen shows it with its seq. Only a second copy, such as a retry's, is dropped as a repeat.

</details>

### Step 3: presence

Write `onHeartbeat` and `isOnline`:

```js
  // A heartbeat keeps the user's presence key alive for presenceTtlMs more.
  async function onHeartbeat(userId) {
    // TODO (Chapter 31): set presenceKey(userId) to serverId, expiring after presenceTtlMs
    // milliseconds: pub.set(key, value, { expiration: { type: 'PX', value: presenceTtlMs } }). Await
    // it: when Redis is down it fails, and an error nobody awaits ends the whole server.
  }
```

```js
  // { userId: true or false } for each id: online means a heartbeat arrived within presenceTtlMs.
  async function isOnline(userIds) {
    // TODO (Chapter 31): read every user's presence key in one round trip (pub.mGet), and map each
    // id to whether its key exists (mGet gives null for a missing key). For an empty list, return {}
    // without asking: Redis refuses an MGET with no keys.
    return Object.fromEntries(userIds.map((userId) => [userId, false]));
  }
```

```bash
node --test --test-name-pattern '^presence'
```

The test's TTL is 400 ms. While heartbeats arrive every 130 ms, the user must be online every time the test looks, for three TTLs. After the last heartbeat, the user must go offline between 250 and 700 ms later, and the server must drop the silent socket. Asking about an empty list must answer `{}`, and asking about two users must give each their own answer. A second tab that opens and closes must not end the user's presence. One more server signs in to Redis as a user that may not write. Its heartbeats fail, and it must log each failure and go on, so await `pub.set`.

### Step 4: a client that survives a lost connection

Write `receive` and `onOpen` in `client.mjs`:

```js
  // Runs on every (re)connection: send again every message not yet acked, with its original
  // clientMsgId, and catch up on every conversation, from the last seq handed on.
  function onOpen() {
    // TODO (Chapter 31): write every pending message's frame again, as it was (the same
    // clientMsgId, so the server stores it once), then requestSync each conversation in lastSeq.
  }
```

```js
  // Hands a message on only if it's the next one for its conversation: drops a seq it already has,
  // and on a gap asks for the missing ones instead.
  function receive(message) {
    // TODO (Chapter 31): compare message.seq with the last seq handed on for its conversation
    // (lastSeq, 0 if none). At or below it: a repeat, so count it in stats.duplicates and drop it.
    // More than one above it: a gap, so count it in stats.gaps, requestSync, and drop it (the sync
    // sends it again, in order). Exactly one above: record it in lastSeq, count stats.delivered, and
    // call onMessage(message).
    onMessage(message);
  }
```

`requestSync`, which they call, is complete. It sends one sync at a time per conversation, and syncs again if a gap appeared while one was in flight:

```js
  // Asks for everything after the last seq handed on. If a sync is already in flight, its answer
  // may end before the message that showed the gap, so remember to sync again when it ends.
  function requestSync(conversationId) {
    if (syncing.has(conversationId)) {
      resync.add(conversationId);
      return;
    }
    syncing.add(conversationId);
    write({ type: 'sync', conversationId, afterSeq: lastSeq.get(conversationId) ?? 0 });
  }
```

```bash
node --test --test-name-pattern '^client'
node --test
```

The client tests use a fake server, so they decide exactly what arrives: repeats, a gap, a gap during a sync, a connection that dies before its acks, a reconnect with two conversations joined, and errors, some to retry and some refusals. They also check that a gap seen during a reconnect's sync waits for that sync, and that a client closed while it waits to reconnect stays closed. The rest is complete code: `join` never moves a position back, `send` refuses what the server would, and the waits keep growing against a server that closes every connection it accepts. The last test starts two real server processes, kills one with `SIGKILL` while Ann's 20 messages are in flight, and checks that Bo gets each of them once, in order. Then it stops the other with `SIGTERM`.

<details><summary>Hint 1: drop the message after a gap</summary>

When seq 43 arrives and you have 41, don't keep 43 in a buffer: drop it, and sync. The sync sends 42 and 43 in order. Dropping keeps the client simple, and costs only one message sent twice.

</details>

### Step 5: two servers, by hand

With Redis running, start two servers in two terminals, on one database:

```bash
createdb chat
DATABASE_URL=postgres://localhost/chat PORT=8031 SERVER_ID=one node server.mjs
DATABASE_URL=postgres://localhost/chat PORT=8032 SERVER_ID=two node server.mjs
```

Make a conversation for two new users, alice and bob, then join it as Alice through server one, and as Bob through server two, in two more terminals:

```bash
DATABASE_URL=postgres://localhost/chat node cli.mjs create general alice bob
node cli.mjs alice 1 ws://127.0.0.1:8031 ws://127.0.0.1:8032
node cli.mjs bob 1 ws://127.0.0.1:8032
```

Type in each. Give `cli.mjs` the id that `create` printed, not the name: a line sent to `general` comes back as `(server refused the message: not_a_member)`. In the reference's run, Alice's terminal showed both sides of the conversation. Each line she sent came back twice, in either order: as `(stored as #1)`, the ack, and as `#1 alice: hello bob`, her copy from Redis. `/who bob carol` printed `{ bob: true, carol: false }`. Then stop server one with `kill -9`, not Ctrl-C, so it can't close anything cleanly: `lsof -ti tcp:8031 -sTCP:LISTEN` prints its process id. Type another line as Alice. Her client printed `(connection lost: reconnecting to the next server)`, reconnected to server two, caught up, and stored the line as the next seq. Bob saw every message once, in order.

## Break it

1. **Take the lock away.** In `append`, drop `FOR UPDATE`. `store: concurrent appends get every seq once` fails with `duplicate key value violates unique constraint "messages_pkey"`: two appends read the same `last_seq` and both tried the same seq. The retry test fails the same way. The end-to-end tests still pass: the server answers anything that throws with an error frame whose code is `internal`, the client sends that message again, and a retry gets through. In production, this bug would show only as slow sends and `duplicate key` lines in the server's log.
2. **Deliver only on this server.** In `onSend`, replace `pub.publish(...)` with a direct call, `deliver({ message, to: members })`. `servers: a message reaches its members on both servers` fails with `timed out: a frame of type message for bo-8` (the number after `bo-` depends on which tests ran): Bo is on the other server. Members on the sender's own server still get it, which is why this bug survives a test with one server.
3. **Keep the repeats.** In `receive`, remove the check for a seq at or below the last one. `client: hands on each message once, in order, and drops repeats` fails with `each seq once, per conversation`: the fake server's repeats reach the app.
4. **Forget the unacked messages.** In `onOpen`, don't send the pending messages again. The reconnect test fails with `timed out: resends and a sync on the next server`, and the process test with `19 of ann's 20 messages never acked`. Everything in flight when server A died was lost, though Ann's screen would show those messages as sending forever.

## Check

**1. Why does a chat use WebSockets rather than server-sent events, and when would you choose server-sent events instead?**

<details><summary>Answer</summary>

A chat sends both ways, often: WebSockets carry both directions on one connection, with a few bytes per frame. Server-sent events carry only the server's side, so every message sent needs its own HTTP request. Choose server-sent events when the stream is one-way: notifications, live scores, a build log, a model's tokens. They're plain HTTP, pass through more proxies, and reconnect and resume with `Last-Event-ID` by themselves.

</details>

**2. Why does the lab number messages per conversation in Postgres instead of stamping them with the time?**

<details><summary>Answer</summary>

Two servers' clocks disagree, so a reply can be stamped earlier than the message it answers, and sort before it. A message stamped early can also arrive after later ones are on screen, and land in the past. One counter per conversation, handed out under a lock, gives every reader the same order: the order the server stored them in. Its numbers have no gaps, so a client that receives 43 after 41 knows that 42 is missing, which no timestamp could tell it.

</details>

**3. Ann's message reaches the server and is stored, but the ack is lost when her Wi-Fi drops. What happens next, step by step?**

<details><summary>Answer</summary>

Her client still holds the message as pending, because no ack came. When it reconnects, possibly to another server, `onOpen` sends it again with the same `clientMsgId`. `append` finds the stored message from Ann with that id and returns it with its original seq, without storing it again. The server publishes it again, and acks with that seq. Members who already have that seq drop the repeat. Nobody sees it twice, and nothing is lost.

</details>

**4. Server B is cut off from Redis for two seconds and misses three messages. How does Bo, connected to B, get them?**

<details><summary>Answer</summary>

Redis pub/sub is at-most-once, so B will never receive those three. Say Bo had 41, and 42 to 44 were lost: the next message to reach him is 45. His client sees the gap, drops 45, and asks for everything after 41. B reads 42 to 45 from Postgres and sends them in order. If nobody sends another message, Bo stays behind until his next reconnect, which syncs every conversation; Hard problem 3 closes that gap.

</details>

**5. Why does presence use heartbeats that expire, instead of marking a user offline when the socket closes?**

<details><summary>Answer</summary>

Many disconnections never close anything. A laptop lid shuts, a phone loses signal, or a server is killed, and no close event is sent. A half-open TCP connection can look open for a long time. An expiring key needs no event: if heartbeats stop arriving, for any reason, the key expires and the user shows offline. The price is a delay of up to the TTL, and a write per heartbeat.

</details>

## Hard problems

**1. A collaborative editor on a CRDT** (the Google Docs drill). Build a text CRDT: each character has an id of a replica and a counter, an insert names the id it follows, and a delete leaves a tombstone. Send operations over the lab's chat as messages. Done when a test makes 1,000 random inserts and deletes on three replicas, delivers each replica's operations to the others in shuffled orders, and all three end with the same text. Your write-up compares it with operational transformation on the `cat` example from this chapter, and gives the memory your CRDT uses per character.

<details><summary>Answer</summary>

Shuffled delivery is the test that matters: concurrent operations must commute, so applying them in different orders gives one result. Operations that depend on each other don't commute, so the test needs a buffer: hold an insert until the character it follows exists, and a delete until its character arrives. Over the real chat, the conversation's seq is one order for everyone, and it keeps each operation after the ones its sender had seen, if each replica sends its next operation only after the last one is acked. The lab's client doesn't wait: after an error it sends a message again after a backoff, while later ones go ahead, so a replica's delete can be stored before its own insert. Keep the buffer. Two inserts after the same character need a rule that every replica applies the same way, such as the larger id first, or two replicas end with the same characters in different orders. The memory cost is the id per character plus every tombstone, which never goes away unless all replicas agree to discard it.

</details>

**2. Read receipts and typing indicators.** Add `read` frames: each member records the highest seq they've read, and others see it. Add `typing` frames that reach the conversation but are never stored. Done when a test shows a member's read position surviving a reconnect, Ann seeing that Bo has read up to 7, and a typing indicator that expires 3 seconds after the last `typing` frame.

<details><summary>Answer</summary>

Store one number per member per conversation, the highest seq read, not a row per message: "read up to 7" covers 1 to 6 too. Ignore a read position lower than the stored one, since frames can arrive late. Typing indicators are worthless a few seconds later, so they go through pub/sub only, with a short expiry on the receiving side, like presence.

</details>

**3. Never stay behind.** In the lab, a member whose server missed messages catches up only when the next message arrives or they reconnect. Make the server notice its own gap: when its Redis subscription reconnects, tell its clients to sync every conversation. Done when a test kills one server's Redis connection (`CLIENT KILL`) for a moment, sends three messages meanwhile, sends none after, and the member on that server still gets all three within a second of the reconnect.

**4. Server-sent events as a second transport.** Add `GET /conversations/:id/events` with server-sent events for receiving, one stream per conversation with each event's `id:` set to its seq, and `POST /messages` for sending. Done when a client using `EventSource` reconnects after a dropped connection and resumes from `Last-Event-ID` without a sync frame, and your write-up compares the code with the WebSocket path. A browser sends back only the last event's id, so one stream for many conversations must pack every conversation's position into each id, such as `7:41,9:12`, which grows with the number of conversations. Over HTTP/1.1 a browser also allows only six streams per domain, so say what you'd do for a user in ten conversations.

**5. Design drill: a channel with 500,000 members.** Design one announcement channel with 500,000 members, 50,000 of them online, where an admin posts a few times a day and members react. Done when your design says where the seq comes from, how the post reaches 50,000 sockets on 100 servers within a second, how reactions are counted without a hot row (Chapter 30's like counts), and how members who were offline catch up. Compare it with AlgoMaster's Design Slack and Jordan has no life's Messenger video.

<details><summary>Answer</summary>

The seq is easy: a few posts a day hardly loads one counter row. The fan-out is the problem: it's Chapter 30's celebrity, so don't fan out per member. Publish the post once per server that has members online (subscribe per conversation, as the lesson's second routing option does), and let each server write it to its own sockets. Members who were offline read the channel's history when they return, as fan-out on read. Drop the lab's `to` list from the event, too: 500,000 member ids are megabytes per post, sent to every server, so each server should look up which of its own sockets belong to the channel's members. Reactions are a hot key. Split each count into several counters on different shards, as Chapter 20's Hard problem 1 did, add to one at random, and show an approximate total that sums them every second or so.

</details>

## Write-up

In `notes/ch31.md`, write three things. First, which transport you'd choose for the notes app's live updates (a note changed by another tab or another person) and why: polling, server-sent events or WebSockets. Second, what your Step 5 run showed when you killed a server, and why no message was lost or doubled. Third, which of the five ways to number messages you'd choose for a channel taking 5,000 messages a second, and what you'd give up.

## At work

For a realtime feature at work (live updates, notifications, chat, collaborative editing):

1. Find which transport it uses, and what happens when the connection drops: does it resume from a position, or reload everything?
2. Find whether a message can arrive twice or out of order, and what on the client handles it.
3. Find how presence or "online" status is decided, and how long a closed laptop shows as online.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this repo.
