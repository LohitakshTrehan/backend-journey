# Design: shared notes, edited together

Status: draft, a worked example for Chapter 39
Author: notes app owner
Reviewers: security engineer, site reliability engineer, product manager
Last updated: 2027-11-08

## Context and scope

The notes app lets one person keep notes: Postgres stores them (Chapter 4), Redis caches them (Chapter 8), and an outbox feeds history, search and notifications with their changes (Chapters 26, 32 and 35). Users ask to share a note with a few colleagues and write in it together, seeing each other's changes as they type, as in a shared document.

This doc covers sharing a note with named users, editing it from several people and devices at once, edits made offline that merge on reconnect, and notifications about sharing. It changes how a note's body is stored and how edits reach the server. It doesn't change sign-in, search, history or attachments, which keep reading the same events.

## Goals and non-goals

### Goals

- Share a note with up to 49 other named users, each an editor or a viewer, and take the share back.
- Merge concurrent edits from several people and devices without losing anyone's text.
- Show each edit on the other open editors' screens within two seconds.
- Merge edits made offline when the device reconnects, however long it was away.
- Notify a user when a note is shared with them.

### Non-goals

- Public links, or editors who aren't signed in.
- Rich text: notes stay plain text with tags.
- Other people's cursors and selections on screen. A fast follow: a small release soon after the first, once the edit path is proven.
- Notes with more than 50 editors, such as a company-wide page.

## Requirements

### Functional

- `POST /notes/:id/shares` shares a note with a user by email, as an editor or a viewer; `DELETE /notes/:id/shares/:userId` takes it back. Only the note's owner can do either.
- An editor or viewer opens a shared note and receives every change live; an editor's changes reach everyone else's open copy.
- `PATCH /notes/:id` refuses a change to a shared note's body with a 409 that points to the collaboration service, so its text has one writer. It still changes the title and the tags, for the note's owner only, as before; the others see the change when they next open the note.
- A device that edited offline sends its changes on reconnect, and every copy converges to the same text.
- Removing a share closes that user's open connections to the note within 5 seconds.

### Non-functional

- Latency: an edit reaches the other open editors within 1 s at p50 and 2 s at p99, on the same continent. The client sends at most one batch a second, which costs half a second on average.
- Availability: 99.9% of edits acknowledged over 30 days: Chapter 38's availability SLO, with each edit counted as a request.
- Durability: an acknowledged edit is never lost: it's committed on the primary and on one of two synchronous standbys (`ANY 1`, Chapter 19), so losing one standby doesn't stop commits.
- Scale: 1 million daily users of shared notes, each sending about 300 edit batches a day, and at most 50 editors on one note.

## Estimates

Chapter 25's model, with an edit batch as a write: the editor sends its changes about once a second while someone types, about 5 minutes of typing a day. A read is opening a shared note, with its current text and recent changes. Check it with `node checkdoc.mjs designs/shared-notes.md`, which runs Chapter 25's checker.

```json
{
  "inputs": {
    "dailyActiveUsers": 1000000,
    "readsPerUser": 30,
    "writesPerUser": 300,
    "peakFactor": 3,
    "bytesPerWrite": 200,
    "bytesPerRead": 20000,
    "years": 5,
    "replication": 3,
    "hotFraction": 0.2,
    "perServerPerSecond": 2000,
    "targetUtilization": 0.7,
    "spares": 1
  },
  "claims": {
    "readsPerSecond": 350,
    "writesPerSecond": 3500,
    "peakReadsPerSecond": 1040,
    "peakWritesPerSecond": 10400,
    "storageBytes": "329 TB",
    "peakEgressBytesPerSecond": "21 MB/s",
    "cacheBytes": "120 GB",
    "servers": 10
  }
}
```

The numbers change the design in two places:

- **Writes outnumber reads ten to one,** the reverse of the notes app so far. Each edit batch is small, 200 bytes, but there are about 10,400 a second at the peak. Writing each one to Postgres as its own transaction is the cost to watch.
- **Storing every edit forever** would take 329 TB over five years with three copies. The design keeps each note's text as a snapshot, and keeps the edits behind it for only 30 days: about 5.4 TB of edits with three copies, plus the snapshots.

One input is a guess: `perServerPerSecond`, 2,000 edit batches a second for one collaboration server. Measure it with a load test before trusting the 10 servers.

## Design

### Overview

1. **Shares.** A `note_shares` table holds each note's users and their roles. Every open and every edit checks it.
2. **One owner per note.** A new collaboration service holds WebSocket connections (Chapter 31). Each note has one owner, a single copy of the service chosen by consistent hashing of the note's id (Chapter 20). Every editor of a note connects to its owner, so one process orders that note's edits.
3. **A CRDT for the text.** Each client keeps a replica of the note as a sequence CRDT (Chapter 31's Hard problem 1, as in the Yjs library). Edits from any replica merge in any order to the same text, so offline edits need no special case.
4. **An edit log and snapshots.** The owner appends each edit batch to `note_edits` with a sequence number per note, as Chapter 31 numbers a conversation's messages, and acknowledges it once committed. Every 500 edits, or 10 minutes after the last snapshot if there were edits since, it writes a snapshot: the CRDT's state and the plain text. It keeps a note's two latest snapshots.
5. **Events, as before.** A snapshot updates `notes.body` and writes Chapter 26's `note.updated` event to the outbox in the same transaction, so search, history and notifications keep working, a snapshot behind live typing (Ref: DDIA: chapter 12 page 490-494).

### API

- `GET /notes/:id/collab` returns `{ url, token }`: the owner copy's WebSocket address, and a token good for 60 seconds that names the user, the note and the role.
- On the socket: the client sends `sync` with the sequence number it has, and receives every edit after it; then `edit` with a client id and a batch, answered by `ack` with the batch's sequence number. Every editor of the note receives `edit` from the others.
- The share routes, above.

### Data model

- `note_shares (note_id, user_id, role, created_at)`, keyed by `(note_id, user_id)`.
- `note_edits (note_id, seq, client_id, batch_id, author_id, update bytea, created_at)`, keyed by `(note_id, seq)`, unique on `(note_id, client_id, batch_id)`, so a batch resent after a lost ack is stored once (Ref: DDIA: chapter 12 page 516-519).
- `note_snapshots (note_id, seq, state bytea, created_at)`: the CRDT's state as of `seq`.

### Flows

- **Typing.** The client batches its changes for up to a second, sends `edit`, and keeps it until the `ack`. The owner checks the role, inserts the batch with the next sequence number, commits, acks, and sends the batch to every other open socket of the note.
- **Reconnecting.** The client sends `sync` with the last sequence number it saw, receives what it missed, then resends its unacknowledged batches. A resent batch already stored is answered with its old sequence number. A client away longer than the edit log keeps, 30 days, gets the latest snapshot instead, and merges its unacknowledged changes into it through the CRDT: applying an update twice changes nothing, so a batch stored before still merges once.
- **An owner dies.** The hash ring gives the note to another copy. Clients reconnect, get the new address from `GET /notes/:id/collab`, and sync from Postgres; nothing acknowledged is lost, since every ack follows a commit.

## Alternatives considered

### Operational transformation on a central server

Each edit is an operation, such as "insert 'a' at 12", that the server transforms against concurrent operations before applying it, as Google Docs does.

- Pros: a well-proven approach for live editing; operations are small; the server's copy is the truth.
- Cons: the transformation functions are hard to get right; an offline client's edits must be transformed against everything it missed, all at once.
- Why not: offline editing is a goal, and a CRDT merges offline edits with no special case. The owner per note still gives the edits one order for storage.

### Last write wins, with a lock per note

An editor takes a lock on the note while typing; others see it read-only until the lock is released or expires.

- Pros: simple; no merging at all; the existing note model is unchanged.
- Cons: only one person types at a time; a lock left by a closed laptop blocks others until it expires; offline edits conflict and one of them loses.
- Why not: concurrent editing is the feature users asked for.

### Fan-out through Redis from any copy, with no owner per note

Clients connect to any copy, as in Chapter 31's chat, and copies relay edits to each other through Redis pub/sub.

- Pros: any copy serves any note, so no routing; already built for chat.
- Cons: two copies can commit edits of one note at once, so sequence numbers need a lock on a counter row, as Chapter 31's `append` locks a conversation's row; every edit crosses Redis once more.
- Why not: every edit would also update its note's counter row, about 20,800 row writes a second at the peak instead of 10,400, and a note's edits would be spread over every copy's memory instead of one.

### Snapshots only, without an edit log

The owner merges edits in memory and writes the whole note every few seconds.

- Pros: one row per note; no log to compact.
- Cons: edits acknowledged since the last write are lost if the owner dies; a reconnecting client must download the whole note instead of what it missed.
- Why not: the durability requirement says an acknowledged edit is never lost.

## Cross-cutting concerns

### Security and privacy

- The owner copy keeps each open note's share list in memory, so it checks every socket message without a query. Removing a share publishes a message to that copy through Redis pub/sub, as in Chapter 31, and the copy updates the list and closes that user's sockets, whether they were sending or only receiving. Pub/sub delivers at most once, and a copy that's cut off from Redis for a moment misses the message. So each copy also rereads the shares of all its open notes every 4 seconds, in one query: a removal takes effect within 5 seconds even when its message is lost.
- The collaboration token is short-lived and names one note: a leaked token can open a socket only within its minute, and that socket lasts until the share is removed.
- Edits record their author. Deleting an account replaces its id with a placeholder in old edits, and the edit log keeps only 30 days (Ref: DDIA: chapter 12 page 533-543).

### Reliability

- The SLO is the notes app's: 99.9% of edits acknowledged over 30 days, alerted on burn rate as in Chapter 38.
- An owner copy dying costs its notes' editors a reconnect, a few seconds; the hash ring moves only that copy's notes.
- If Postgres is down, edits can't be acknowledged: the editor keeps them locally and shows "not saved yet", and they merge when it returns.

### Observability

- Metrics: edits a second, ack latency at p50 and p99, open sockets per copy, notes per owner, and the lag from an edit to the next snapshot.
- Each edit's trace runs from the socket to the commit, with the note id as an attribute.

### Cost

- 10 collaboration servers at the peak, from the estimates, beside the app's 12 from Chapter 25.
- Storage: 30 days of edits, about 5.4 TB with three copies, instead of 329 TB, plus each note's two latest snapshots. Chapter 26's history keeps each snapshot's text as a version: at one a day per user, 20 KB each with three copies, that's 60 GB a day, so history needs its own retention.
- Postgres writes are the cost to watch: 10,400 small transactions a second at the peak. If it can't keep up, each owner commits the edits of all its notes together every 10 ms, as Chapter 16's group commit does: about 1,000 a second per owner, so about 10 per commit.

## Rollout

1. Build behind a flag per user, and turn it on for the team.
2. Migrate a note lazily: the first time it's shared, write its text as the first snapshot.
3. Open it to 1% of users, then 10%, watching the ack latency and the SLO's burn rate at each step.
4. To roll back, write a final snapshot of every shared note, then turn off the flag: shared notes become read-only for everyone but their owner, who keeps editing that text. Turning the flag on again starts each note's CRDT from its current text.

## Open questions

- Which CRDT library: build on Yjs's format, or write a simpler one for plain text?
- Should viewers see edits live, or only snapshots? Live costs a socket per viewer.
- What happens to a shared note when its owner deletes their account: does it go to the next editor?
- Chapter 32's watches notify on every `note.updated`, so a note being typed in would notify every 10 minutes: should shared notes notify only when shared, or send a digest?
- How long does history keep each snapshot's version: all of them for a week, then one a day?
