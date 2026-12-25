# 21 · Transactions and isolation

Two requests that change the same data at the same moment can each be right alone and wrong together. You'll make five such bugs happen in Postgres, fix each one, and learn what each isolation level and each lock actually prevents.

## The bug you already know

You've written this bug in React. A button's handler calls `setCount(count + 1)` twice, both calls read the same `count` from the render, and the counter goes up by one instead of two. The fix is `setCount(c => c + 1)`, which hands React the change instead of the result. Databases have the same bug and the same fix, plus several bugs that React state can't have, because two servers really do run at the same time.

Chapter 4 named the four promises of a transaction, ACID. Atomicity means a transaction that fails partway leaves no trace: the database rolls back everything it wrote. Consistency means the application's rules, such as "someone is always on call", hold before and after; the database helps, but the rules are the application's to keep. Durability means a committed write survives a crash (Ref: DDIA: chapter 7 page 223-227). This chapter is about the fourth, isolation: what one transaction can see and do while another runs at the same time.

Perfect isolation is serializability: the result of running transactions at the same time equals the result of running them one after another, in some order. It costs throughput, so databases offer weaker levels, and Postgres's default, Read Committed, is one of them (Ref: DDIA: chapter 7 page 225-226, 233, 236). Each weaker level allows some bugs, called anomalies. Bugs of this kind are hard to find by testing, because they need two requests to interleave in just the wrong way, and whether they do depends on timing; so this lab's tests force that interleaving on every run.

## Read Committed and snapshots

Read Committed promises two things. A transaction never reads another's uncommitted writes, which would be a dirty read: it could act on a value that is rolled back a moment later. And it never overwrites another's uncommitted writes, which would be a dirty write. If two people each save a new title and new tags for one note, dirty writes could leave one's title with the other's tags (Ref: DDIA: chapter 7 page 234-237). Postgres prevents dirty writes with a lock on each row a transaction changes, held until it ends; a second writer waits. It prevents dirty reads without locks: it keeps the old version of the row for readers until the writer commits.

Read Committed still lets a transaction see the database change between two of its own statements. A report that counts the engineers on call, then lists them, can say "2 on call" and then list 3, if someone committed in between. That's read skew, or a nonrepeatable read (Ref: DDIA: chapter 7 page 237-238). It's harmless if you just reload the page, and harmful for reports and checks that compare two reads. It's worst for a backup: one that runs for an hour could copy the notes as they were before a change, and their tags as they were after it.

Snapshot isolation fixes it: each transaction reads from one consistent snapshot, as of its first statement, however long it runs (Ref: DDIA: chapter 7 page 238-239). Postgres does this with multi-version concurrency control, MVCC. An update writes a new version of the row and marks the old one with the ID of the transaction that replaced it, and each transaction reads the versions that were committed when its snapshot began. Readers never block writers, and writers never block readers (Ref: DDIA: chapter 7 page 239-241). The price is the old versions, Chapter 16's dead rows. VACUUM can't remove one while an open transaction might still read it, so a snapshot held for hours lets tables grow. Postgres calls snapshot isolation Repeatable Read. The SQL standard names four levels: Read Uncommitted, Read Committed, Repeatable Read and Serializable. It did so before snapshot isolation existed, so each database maps the names differently (Ref: DDIA: chapter 7 page 242). Oracle's Serializable is snapshot isolation, and MySQL's Repeatable Read, its default, reads from a snapshot but doesn't stop a lost update. Look up what a level prevents in your database, not only its name.

Here is that report, with 102 as the ID of the transaction that puts carol on call. Switch from **Read Committed** to **Repeatable Read**, and watch which of carol's two versions the last query reads. **Back** and **Next** step through it.

![When the snapshot is taken decides whether a report agrees with itself](../images/ch21-versions.png)

*[Click here to play with this interaction](../assets/ch21-versions/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#6606516c-3da8).*

| Anomaly, in Postgres | Read Committed, the default | Repeatable Read, a snapshot | Serializable |
| --- | --- | --- | --- |
| Dirty read or dirty write | Prevented | Prevented | Prevented |
| Read skew: two reads disagree | Possible | Prevented | Prevented |
| Phantom read: a search run twice finds new rows | Possible | Prevented | Prevented |
| Lost update | Possible | Prevented: the second writer is aborted | Prevented |
| Write skew, including a decision based on rows that don't exist yet | Possible | Possible | Prevented |

Postgres accepts Read Uncommitted too, the standard's weakest level, which allows dirty reads, but runs it as Read Committed. A snapshot also hides rows inserted after it began, so a search can't find new rows the second time; Postgres's docs call that a phantom read, and its Repeatable Read prevents it, which the SQL standard doesn't require. But a decision based on rows that don't exist yet can still go wrong, as the section on write skew shows. At both Repeatable Read and Serializable, Postgres prevents a lost update by aborting the second writer: it ends that transaction with an error and undoes what it wrote. Postgres doesn't try again by itself, so your code must. The rest of this chapter explains the last two rows.

You choose the level for each transaction as it begins: `BEGIN ISOLATION LEVEL REPEATABLE READ` in SQL, or the `IsoLevel` field of pgx's `TxOptions` in Go. A transaction that doesn't ask runs at the default, Read Committed.

## Lost updates

A lost update happens when two transactions each read a value, change it in the application, and write it back: the second write erases the first. That cycle is called a read-modify-write. Two likes at once both read 10 and both write 11. The lab's `cmd/anomalies` makes it happen with two connections: `Both read 10 and wrote 11. n1 now has 11 likes, not 12.` There are four fixes (Ref: DDIA: chapter 7 page 242-246):

| Fix | How | When it fits |
| --- | --- | --- |
| An atomic update | `UPDATE notes SET likes = likes + 1 WHERE id = 'n1'`: the database reads and writes under the row's lock | The change can be written in SQL: the React fix |
| An explicit lock | `SELECT ... FOR UPDATE` locks the rows it reads until the transaction ends, so a second `FOR UPDATE` or write on them waits; plain reads don't | The new value needs application code |
| Automatic detection | At Repeatable Read, Postgres aborts the second writer: `ERROR: could not serialize access due to concurrent update (SQLSTATE 40001)` | You run at Repeatable Read and retry |
| Compare-and-set | `UPDATE notes SET body = 'new', version = version + 1 WHERE id = 'n1' AND version = 7`: no row updated means someone else got there first | Long edits, where a user holds data for minutes and no lock should last that long |

Each has its price:

- **An atomic update** costs the least: a second update waits only until the first commits.
- **An explicit lock** makes others wait for the whole transaction, and locks can deadlock. One code path that forgets `FOR UPDATE` brings the bug back.
- **Automatic detection** throws the second writer's work away, and every caller needs a retry.
- **Compare-and-set** works only if you check that a row was updated, then read again or ask the user, and if every write raises the version.

Postgres gives every error a five-character code, its SQLSTATE, so your code can test that instead of the message. 40001 is a **serialization failure**: Postgres couldn't let this transaction go on and still keep the promise of its isolation level, so it aborted it.

Pick a fix and watch what B does: wait, fail or try again. Every way but **Repeatable Read** runs at Read Committed. **Back** and **Next** go one step at a time.

![Two likes at once: one way loses a like, and four ways keep both](../images/ch21-two-likes.png)

*[Click here to play with this interaction](../assets/ch21-two-likes/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#6606516c-3da8).*

Compare-and-set is what Chapter 3's Hard problem 1 did over HTTP: a client sends `If-Match` with the ETag it read, and the server answers `412 Precondition Failed` if the note changed since.

## Write skew and phantoms

Write skew is subtler. A team's rule is that at least one engineer stays on call. Alice and Bob are both on call, and both feel ill, so each asks to go off call at the same moment. Each transaction counts two engineers on call, so each decides it's safe, and each updates a different row: its own. No row is written twice, so no lock conflicts, and the team ends with nobody on call (Ref: DDIA: chapter 7 page 246-248). Snapshot isolation doesn't help: each snapshot really did show two engineers. The lab's `cmd/anomalies` runs it at Repeatable Read and ends with `On call now: 0.`

Compare **Serializable**, which refuses Bob at the end, with **Lock the rows first**, which makes him wait. The fixes below explain both.

![Both check, then both write: a snapshot alone lets both through](../images/ch21-write-skew.png)

*[Click here to play with this interaction](../assets/ch21-write-skew/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#6606516c-3da8).*

The pattern always has three steps: a query checks a condition, the application decides from the result, and a write changes the condition, so that the earlier query would now answer differently. Booking a room twice, two players moving to one square, two sign-ups claiming one username and spending a balance twice all fit it (Ref: DDIA: chapter 7 page 249-250). When the check looks for rows that don't exist yet, such as "no booking overlaps this one", it's a phantom: a write in one transaction changes the result of a search in another (Ref: DDIA: chapter 7 page 250-251). The lab's phantom is a limit on pinned notes: one on the free plan, three on the paid one. A free user with nothing pinned pins two notes at once. Each request counts zero pins, decides there's room and inserts one, so the user ends with two. Neither count was wrong: the other pin didn't exist yet.

The fixes depend on whether there are rows to lock:

- **The rows exist.** Lock the rows the decision depends on, with `SELECT ... FOR UPDATE`, in a fixed order: both on-call rows. The second transaction waits. When it gets the locks, Postgres reads the newest version of each row and tests the condition again, so it no longer counts the engineer who went off call. This works at Read Committed. Don't combine it with Repeatable Read, where the second transaction keeps the snapshot from before its wait. If a row it locks has changed, Postgres aborts it. If none has, it goes on with old data, and can miss a row inserted while it waited.
- **They don't.** With a free plan's limit of one pinned note, the user starts with none, so there is nothing to lock. Materializing the conflict means locking a row that stands for the thing you're checking: the lab locks the user's row, which holds the limit, so two pins by one user take turns. It also makes other work wait: a new note for this user needs a weaker lock on the same row, because of its foreign key, and `FOR UPDATE` blocks even that. `FOR NO KEY UPDATE` lets it through, and two pins still take turns. The lab is lucky: a suitable row already exists. For room bookings there is none, so you'd add a table with a row for each room and each quarter of an hour, only to lock them. Those rows hold no facts about bookings. All code that books must remember to lock them, and nothing complains if some of it forgets. So treat it as a last resort (Ref: DDIA: chapter 7 page 251).

  Try **Lock the pins** with **Free: none pinned** and **Paid: two pinned** (a paid plan allows three), then **Lock the user's row**. Everything here runs at Read Committed. A lock works only on a row that exists.

  ![With no pins yet, locking the pins stops nobody](../images/ch21-pin-lock.png)

  *[Click here to play with this interaction](../assets/ch21-pin-lock/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#6606516c-3da8).*
- **A constraint can say it.** Two sign-ups claiming one username need neither: a unique index rejects the second (Ref: DDIA: chapter 7 page 250). Postgres can even refuse a booking that overlaps another, with an [exclusion constraint](https://www.postgresql.org/docs/16/rangetypes.html#RANGETYPES-CONSTRAINT).
- **Anything.** Run at Serializable and retry when Postgres aborts a transaction. Every transaction that touches this data must do the same, because Postgres checks Serializable transactions only against each other. If Alice's runs at Serializable and Bob's at Read Committed, both commit, and nobody is on call. Locks have the same weakness: they stop only code that takes them too.

## Serializable, three ways

There are three ways to make transactions serializable (Ref: DDIA: chapter 7 page 251-266):

|  | Actual serial execution | Two-phase locking, 2PL | Serializable snapshot isolation, SSI |
| --- | --- | --- | --- |
| How | One thread runs one transaction at a time. That's fast enough because each works on data in memory, and arrives whole, often as a stored procedure, a function kept in the database and run there. So none waits for a disk or the network midway | A reader takes a shared lock and a writer an exclusive one; all are held until commit, so a write waits for every reader and a read for every writer | Transactions run on snapshots without blocking; the database tracks what each read, and aborts one when reads and writes form a pattern that may have no serial order |
| Cost | One CPU core per partition; one slow transaction stalls all | Waiting, and deadlocks; throughput drops sharply under contention, when many transactions want the same rows | Aborts and retries under contention; little cost otherwise |
| Used by | VoltDB, a SQL database that keeps its data in memory; Redis; Datomic, a database that adds facts and never overwrites one | MySQL InnoDB and SQL Server at Serializable | Postgres at Serializable, since version 9.1 |

Two-phase locking takes its name from its two phases: a transaction acquires locks as it goes, and releases them all only when it ends (Ref: DDIA: chapter 7 page 257-258). Many transactions can hold a shared lock on one row at once, but only one an exclusive lock, as with Chapter 15's `sync.RWMutex`. Under 2PL, Alice's and Bob's transactions would each hold shared locks on both rows, then each wait to change a row the other had read. That's a deadlock, so the database aborts one, and the rule holds. (Chapter 23's two-phase commit is something else.) To stop phantoms, it also locks searches, not just rows: a predicate lock covers every row that matches a condition, even rows not yet written. Checking every condition against every write is slow, so real databases lock a range of an index instead, which covers at least as much. A transaction that looks for bookings of room 5 at noon might lock the index's entries for all of room 5's day. A booking for that evening then waits too, though it doesn't conflict (Ref: DDIA: chapter 7 page 259-261). 2PL is pessimistic: it assumes conflicts and prevents them. SSI is optimistic: it lets transactions run, and aborts one when the conflicts that happened could break serializability (Ref: DDIA: chapter 7 page 261-262). Postgres records what each serializable transaction read, including the index pages it searched, so it notices rows that didn't exist yet, and none of this blocks anyone (Ref: DDIA: chapter 7 page 262-265). One stale read is fine, because the reader can simply be ordered first. Now take the on-call rows. Alice's transaction read Bob's row before Bob's changed it, so Alice's must come first. Bob's read Alice's row before Alice's changed it, so Bob's must come first. Both can't be first: no serial order explains what they read, so Postgres aborts one. It doesn't check for the whole circle, though. It aborts one whenever a transaction read what a second then changed, the second read what a third then changed, and the third committed first. With three different transactions an order often exists, but looking for it would cost more than the extra aborts. The error can come at a read, a write or the commit. The tracking is cautious: it records index pages, not keys, and after a scan of a whole table it covers the whole table, so some transactions are aborted that didn't need to be.

The lab's `cmd/anomalies` shows the difference on the on-call rows. With `FOR UPDATE`, like 2PL, Bob's read waited until Alice committed, then saw one engineer on call, so Bob stayed. At Serializable, neither waited; both read two, and Bob's `COMMIT` failed with `ERROR: could not serialize access due to read/write dependencies among transactions (SQLSTATE 40001)`. Note where the error came: at commit, after every statement had succeeded. So don't send a response, or act on what a Serializable transaction read, until its `COMMIT` succeeds.

So which level? Read Committed is fast and simple, and enough for many apps, if you find each read-modify-write, and each check followed by a write, and fix it by hand. Use Repeatable Read when several queries must agree, as in a report or a backup; there, a transaction that only reads never needs a retry. Use Serializable when a rule depends on rows you can't easily lock. It spares you from finding every race, but every transaction on that data must use it, and be ready to run again.

## Deadlocks and retries

Locks bring deadlocks. If one transaction swaps notes n1 and n2 by updating n1 first, and another swaps them by updating n2 first, each holds one row's lock and waits for the other's. Neither can go on. Postgres checks for such a cycle once a transaction has waited as long as its `deadlock_timeout` setting says, 1 second by default, and aborts one of them with `ERROR: deadlock detected (SQLSTATE 40P01)` (Ref: DDIA: chapter 7 page 258). It's Chapter 15's deadlock, waiters waiting for each other forever, between transactions instead of goroutines. The cure for locks is the same everywhere: take them in one fixed order, such as by ID, and no cycle can form.

A transaction that Postgres aborts with 40001 or 40P01 is safe to run again from the start: nothing it wrote was kept, and this time it reads what the other one committed. A retry helper must still be careful (Ref: DDIA: chapter 7 page 231-232):

- Retry only those errors. A bug fails the same way every time, and so do most constraint violations. Postgres's docs note one exception: a unique-key violation (23505), or an exclusion constraint's (23P01), when the transaction picked the value from what it had read. Say two requests both see that the last invoice is number 41, and both insert 42. The loser's retry sees 42 and inserts 43. A username that's taken stays taken, so there a retry is no use.
- Retry the whole transaction, reading again, never just the last statement.
- Let the helper see the error: return the database's error from the function, wrapped with `%w` if you add words. If the function hides it, the helper sees only a commit that became a rollback, and can't tell that a retry would help.
- Keep side effects out: a transaction function that sends an email sends it once per attempt.
- Wait a little longer before each try, with some randomness, so two transactions that just collided don't collide again: the exponential backoff with jitter of Chapter 9's worker.
- Stop after a few attempts, because under overload retries add load.

## Read alongside

**Core, this week:**

- **DDIA** chapter 7, sections "The Slippery Concept of a Transaction", page 222-232, and "Weak Isolation Levels", page 233-251.
- **Jordan has no life** (YouTube): [Intro to ACID Database Transactions](https://www.youtube.com/watch?v=oGmxzUBCYtY), [Read Committed Isolation](https://www.youtube.com/watch?v=oS60pr8H1e0), [Snapshot Isolation](https://www.youtube.com/watch?v=Tgpa9TrxsfU) and [Write Skew and Phantom Writes](https://www.youtube.com/watch?v=eym48yrObhY).
- **AlgoMaster** SQL: [What is a Transaction?](https://algomaster.io/learn/sql-interview/what-is-a-transaction), [Isolation Levels](https://algomaster.io/learn/sql-interview/isolation-levels), [MVCC: Multi-Version Concurrency Control](https://algomaster.io/learn/sql-interview/mvcc), [Locking Mechanisms](https://algomaster.io/learn/sql-interview/locking-mechanisms) and [Deadlocks](https://algomaster.io/learn/sql-interview/deadlocks). API Design: [Concurrent Updates and Lost Updates](https://algomaster.io/learn/api-design/concurrent-updates-and-lost-updates) and [Optimistic Concurrency Control](https://algomaster.io/learn/api-design/optimistic-concurrency-control).
- **Free:** Postgres's [Transaction Isolation](https://www.postgresql.org/docs/16/transaction-iso.html) and [Explicit Locking](https://www.postgresql.org/docs/16/explicit-locking.html).

**Go deeper:**

- **DDIA** chapter 7, section "Serializability", page 251-266.
- **Jordan has no life**: [Achieving ACID: Serial Execution](https://www.youtube.com/watch?v=kN_rOaNZBng), [Database Internals: Two Phase Locking](https://www.youtube.com/watch?v=gB7qazeSD3k), [Serializable Snapshot Isolation](https://www.youtube.com/watch?v=4TAKYRzm_dA) and [What's VoltDb and Why Do We Care About It?](https://www.youtube.com/watch?v=K-UXF8Y72X8).
- **AlgoMaster** SQL: [ACID Properties](https://algomaster.io/learn/sql-interview/acid-properties) and [SQL Gotchas and Tricky Behavior](https://algomaster.io/learn/sql-interview/sql-gotchas-and-tricky-behavior). System Design: [ACID Transactions](https://algomaster.io/learn/system-design/acid-transactions). Operating Systems: [Race Conditions and Hardware Atomicity](https://algomaster.io/learn/operating-systems/race-conditions-and-atomicity), [Deadlock: Conditions, Detection, and Prevention](https://algomaster.io/learn/operating-systems/deadlock) and the synchronization [Interview Questions](https://algomaster.io/learn/operating-systems/synchronization-interview-questions). Newsletter: [What are ACID Transactions in Databases?](https://blog.algomaster.io/p/what-are-acid-transactions-in-databases).
- **Free:** Berenson and others, [A Critique of ANSI SQL Isolation Levels](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/tr-95-51.pdf), which defined snapshot isolation. Ports and Grittner, [Serializable Snapshot Isolation in PostgreSQL](https://arxiv.org/abs/1208.4179). Martin Kleppmann's [Hermitage](https://github.com/ept/hermitage), which tests what each database's levels allow. Jepsen's pages on [serializability](https://jepsen.io/consistency/models/serializable) and [snapshot isolation](https://jepsen.io/consistency/models/snapshot-isolation). Postgres's [error codes](https://www.postgresql.org/docs/16/errcodes-appendix.html).

## Lab

This lab stands alone, in Go, on the Postgres you installed in Chapter 4. From the repo root:

```bash
cd labs/ch21-transactions
go run ./cmd/anomalies
go test ./...
```

`cmd/anomalies` plays two users on two connections and runs their statements in the order that shows each bug: a lost update, read skew, write skew at Repeatable Read and at Serializable, a phantom and a deadlock. It works in a schema of its own in `notes_dev`. Here the word has Postgres's second meaning: a named group of tables inside one database, like a folder, so these tables can't clash with your app's. Set `DATABASE_URL` to use another database. The tests make their own database, `notes_test_ch21`, named after `TEST_DATABASE_URL`'s, as Chapter 20's did. The folder is a Go module, `transactions`:

- `db.go`, with the schema, the errors and `testHook`, complete
- `retry.go`, `likes.go`, `edit.go`, `report.go`, `oncall.go`, `pins.go` and `swap.go`, the starters: each except `retry.go` has a working version with the bug in it
- `anomalies_test.go` and `retry_test.go`, the 12 tests, and `helpers_test.go`, which makes the database

All 12 tests fail, each with a message that names its bug. The tests take about 3 seconds.

Bugs like these need two transactions to interleave just wrong, which depends on timing. In this book's sandbox, two goroutines started together on the starters lost an update in 990 of 1,000 runs and deadlocked in 11 of 30; in production, where requests don't start in step, such races are rarer and harder to reproduce. So the starters call `testHook` at the moment that matters, such as just after a read, and the tests use it to hold the first transaction there until the second arrives, for up to 200 ms. If the second never arrives, because it's waiting for a lock the first one holds, the first goes on after 200 ms. Keep every `testHook` call where it is, unless your fix removes the read it follows, as `LikeAtomic`'s does.

### Step 1: a retry helper

Write `InTx` in `retry.go`. It runs a function, `fn`, in a transaction at the isolation level you give it, and commits. When Postgres aborts the transaction with 40001 or 40P01, it waits a little and runs `fn` again in a new one. `backoff`, below it, is written, and says how long to wait. The tests make `fn` return the error Postgres sends for 40001 or 40P01 twice, then succeed, and check that `InTx` ran it three times. They also check that it begins at the level it's given, doesn't retry other errors, gives up after `maxAttempts`, and stops as soon as its context ends, even in the middle of a backoff, and that every connection goes back to the pool, whatever happened. One test makes a real serialization failure happen at `COMMIT`. Run `go test -run TestInTx ./...`.

### Step 2: lost updates

Fix `LikeAtomic`, `LikeLocked` and `Edit`. `LikeAtomic` takes one statement, and a check of how many rows it changed, because an `UPDATE` that finds no row isn't an error. `LikeLocked` keeps the arithmetic in Go, so it needs a lock, in the database: while the tests like a note, they add more likes from another connection, as a second copy of the app would, and a Go mutex can't stop that copy. `Edit` takes a compare-and-set on `version`, and a loop for the edit that loses. Run `go test -run 'TestLike|TestEdit' ./...`.

### Step 3: read skew

Fix `ShiftReport`, so both its queries see one snapshot. The test commits a new engineer between the two queries. Run `go test -run TestShiftReport ./...`.

### Step 4: write skew

`GoOffCallSerializable` and `GoOffCallLocked` both start as this function:

```go
// goOffCall is the starter for both functions below. It takes an engineer off call for a shift,
// unless fewer than two engineers are on call for it, when it returns ErrLastOnCall. If two engineers
// run it at once, both count two, and both go off call: write skew.
func goOffCall(ctx context.Context, db *pgxpool.Pool, shift, engineer string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var onCall int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM on_call WHERE shift = $1 AND on_call`, shift).Scan(&onCall); err != nil {
			return err
		}
		testHook("read")
		if onCall < 2 {
			return ErrLastOnCall
		}
		_, err := tx.Exec(ctx, `UPDATE on_call SET on_call = false WHERE shift = $1 AND engineer = $2`, shift, engineer)
		return err
	})
}
```

Fix the first with `InTx` at Serializable, and the second by locking the shift's on-call rows. The tests run the race twice: with two engineers on call, when exactly one may go, and with three, when both may. Run `go test -run TestOffCall ./...`.

### Step 5: a phantom

Fix `Pin`. The test pins two notes at once for a free user, who may pin one and has none yet, and then for a paid user, who may pin three and has two. Run `go test -run TestPinLimit ./...`.

### Step 6: a deadlock

Fix `Swap`. The test runs `Swap(n1, n2)` and `Swap(n2, n1)` at once, then 40 random swaps, and checks that the positions stay 1 to 4. Run `go test -run TestSwap ./...`.

### Step 7: everything

```bash
go vet ./...
go test -race ./...
```

All 12 tests pass.

<details><summary>Hint 1: finding the error code</summary>

pgx returns Postgres's errors as `*pgconn.PgError`, often wrapped. `var pgErr *pgconn.PgError; errors.As(err, &pgErr) && pgErr.Code == "40001"` finds one anywhere in the chain. `pgx.BeginTxFunc` returns the commit's error too, so checking its result covers both places.

</details>

<details><summary>Hint 2: locking rows you count</summary>

`SELECT count(*) ... FOR UPDATE` is refused: a count has no rows to lock. Select the rows themselves, as `SELECT engineer FROM on_call WHERE shift = '2027-01-04' AND on_call ORDER BY engineer FOR UPDATE` does for one shift, and count them in Go. Without `ORDER BY`, the order in which Postgres locks the rows isn't guaranteed. When the second transaction gets the locks, Postgres checks the locked rows again, so it no longer sees the engineer who went off call. The tests check, from another connection, that the rows really are locked.

</details>

<details><summary>Hint 3: which row stands for the pins</summary>

`Pin` already reads the user's row, for `max_pins`. Read it with `FOR UPDATE`, and that row becomes the lock every `Pin` for this user must take before it counts.

</details>

## Break it

1. **Snapshot instead of serializable.** In `GoOffCallSerializable`, use `pgx.RepeatableRead`. `TestOffCallSerializable` fails: `alice got <nil> and bob got <nil>: exactly one of them should go off call, and the other get ErrLastOnCall`. A snapshot doesn't stop write skew: each one really did show two engineers on call.
2. **Lock a count.** In `GoOffCallLocked`, keep the starter's `count(*)` query and add `FOR UPDATE` to it. It fails with `ERROR: FOR UPDATE is not allowed with aggregate functions (SQLSTATE 0A000)`.
3. **Lock the pins.** In `Pin`, lock the user's pins, with `SELECT 1 FROM pins WHERE user_id = ... FOR UPDATE`, instead of the user's row. The free user's race fails: `two pins at once for u1 (errors <nil> and <nil>) left 2 pinned; the limit is 1`. The paid user's race, which runs next, would pass, because two pins exist to lock.
4. **Retry the deadlock away.** Keep `Swap`'s starter as it was, and run it through `InTx` at `pgx.ReadCommitted` instead of `pgx.BeginFunc`. The deadlock is retried, the positions come out right, and the test still fails: `two swaps took 1.014s: Postgres found a deadlock after deadlock_timeout (1 s), and a retry hid it.` A retry is a safety net; lock ordering stops the deadlock from happening.

## Check

**1. Why is `UPDATE notes SET likes = likes + 1 WHERE id = 'n1'` safe at Read Committed, when a `SELECT` followed by an `UPDATE` isn't?**

<details><summary>Answer</summary>

The single statement reads and writes the row while holding its lock: a second `UPDATE` waits for the first to commit, then adds one to the new value. With two statements, both transactions read before either locks, so both compute from the same old value and the second write erases the first.

</details>

**2. Snapshot isolation stops read skew. Why doesn't it stop write skew?**

<details><summary>Answer</summary>

Each transaction reads a consistent snapshot, and each snapshot is correct: both really showed two engineers on call. The bug comes from deciding on data that another transaction is about to change, and the two transactions write different rows, so neither the snapshot nor the row locks see a conflict. Only something that tracks what each transaction read, a lock on it or SSI, catches it.

</details>

**3. A free user has no pinned notes. Why can't `FOR UPDATE` on the pins stop them from pinning two at once?**

<details><summary>Answer</summary>

There are no pin rows to lock, and the rows the two transactions insert don't exist when each one checks. That's a phantom. Locking the user's row, which every pin for that user must lock first, turns it into a conflict on one existing row: materializing the conflict. Serializable isolation would also catch it.

</details>

**4. Under heavy contention, would you expect 2PL or SSI to finish more transactions per second?**

<details><summary>Answer</summary>

Usually 2PL, when the contention is on the same few rows: optimistic methods perform badly under high contention (Ref: DDIA: chapter 7 page 262). SSI degrades by aborting, and every conflict costs a whole transaction that runs again, which adds load just when the system is busiest. 2PL degrades by waiting, and its deadlocks cost aborts too. With conflicts rare, SSI wins, because nobody waits. Measure your workload, as Hard problem 2 does.

</details>

**5. A transaction function charges a card through a payment API, then inserts an order. `InTx` retried it after a 40001. What went wrong, and how would you fix it?**

<details><summary>Answer</summary>

The card was charged twice: the retry rolled back the database's writes, but not the call to the payment API. Keep side effects out of the transaction function: commit the order first, as pending, then charge the card with an idempotency key from Chapter 10, so a retried charge is recognized and not repeated.

</details>

## Hard problems

**1. Your own Hermitage.** Hermitage, in the reading, is a set of tests that shows what each database's levels really prevent. Write a Go program that runs each anomaly of this chapter, lost update, read skew, write skew and a phantom, at each of Postgres's levels, and prints a table of which ones happened. Count the lab's pin race as write skew, as the table does; its phantom read row means a search run twice. Done when your program prints a table like this chapter's, and your write-up explains every cell that differs and what Postgres does that the SQL standard doesn't require.

**2. Locks or SSI, measured.** Write `PinSerializable` and `LikeSerializable`, versions of `Pin` and `LikeLocked` that run through `InTx` at Serializable, with no explicit locks. Keep the originals, whose tests check for their locks. With 50 goroutines, run 1,000 pins spread over 100 paid users, and 10,000 likes on one note, first with locks and then with SSI. Then add 20,000 pins by 10,000 other users, whose IDs sort among your 100, and run the pins again. Count the transactions, the retries, those that gave up after `maxAttempts`, and the time. Done when your write-up has both sets of numbers and says when SSI's aborts cost more than lock waits.

<details><summary>Answer</summary>

The likes all hit one row, so at Serializable most attempts conflict and run again, and some give up after ten tries; with a lock, each like waits its turn and none is wasted. The pins surprise. On a small table, SSI retried about half of them (501 retries for 1,000 pins here) and took twice as long as locks (529 ms against 245 ms). Postgres records reads by index page, not by key, and 300 pins fit in a page or two: every `Pin`'s count conflicts with every other `Pin`'s insert. With the 20,000 other pins, the 100 users' rows spread over many pages, and SSI needed 8 retries and beat locks, 118 ms against 178 ms, without anyone waiting. SSI's aborts cost more than waits when many transactions touch the same rows and each one does a lot of work before it commits.

</details>

**3. Serial execution.** Build what VoltDB does, in Go: one goroutine owns the on-call rota and the pins in memory, and every transaction is a function sent to it over a channel, run one at a time. Done when Go versions of the on-call and pin tests pass with no locks and no isolation level, and you measure transactions per second against Postgres. Explain why a slow transaction, or one that waits for a user, ruins it.

<details><summary>Answer</summary>

With one goroutine running every transaction, nothing ever interleaves, so no anomaly can happen and no lock is needed; that's why it's fast in memory. But every transaction waits for the one before it to finish. One that reads a disk, calls another service or waits for a user holds up all the others for that long. So serial execution needs short transactions, sent whole, on data that fits in memory, and it uses one CPU core per partition (Ref: DDIA: chapter 7 page 252-256).

</details>

**4. A deadlock detector.** Write an in-memory lock manager in Go with shared and exclusive locks per key, held until a transaction ends, as in 2PL. Keep a wait-for graph, a map from each waiting transaction to the ones it waits for, and when a cycle appears, abort the youngest transaction in it. Done when a test with a three-way deadlock resolves within 10 ms, a wait that closes two cycles at once ends with both broken, and no test with a waiting chain but no cycle aborts anything.

<details><summary>Answer</summary>

A cycle can only form when a transaction starts waiting, so check then: walk the graph from the new waiter, and if the walk returns to it, there's a cycle. One wait can close several, because many transactions can share a lock, so after an abort, check again from the same waiter until the walk finds none. Aborting the youngest wastes the least work. Postgres runs a similar cycle check, but only after `deadlock_timeout`, because most waits end on their own and checking every wait would cost more than it saves; which transaction it aborts is hard to predict.

</details>

**5. Interview practice.** Work through AlgoMaster's SQL lessons on [Isolation Levels](https://algomaster.io/learn/sql-interview/isolation-levels), [Locking Mechanisms](https://algomaster.io/learn/sql-interview/locking-mechanisms) and [Deadlocks](https://algomaster.io/learn/sql-interview/deadlocks), and Operating Systems' synchronization [Interview Questions](https://algomaster.io/learn/operating-systems/synchronization-interview-questions). Done when you can answer each question aloud in two minutes, with an example from this lab.

## Write-up

In `notes/ch21.md`, draw from memory the write-skew timeline for Alice and Bob at Repeatable Read and at Serializable. Make the table of anomalies and levels in your own words, with the fix you used for each bug in the lab. Then explain materializing a conflict, with the pin limit as your example.

## At work

For a service your team owns that writes to a database:

1. Find its isolation level: the database's default, or one the code sets.
2. Find one read-modify-write in the code, such as a counter or a status change, and decide whether two requests at once could lose an update. If they could, which fix fits?
3. Look for a check-then-write, such as a limit or a "must have at least one" rule, and decide whether it's open to write skew.
4. Find what the code does when the database reports a serialization failure or a deadlock: retry, fail the request, or nothing.

Log what you found in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a bug that could corrupt data or a security gap, report it through your team's usual channel, never in this public repo.
