# 33 · Bookings and flash sales: no oversell, holds that expire

When a thousand people press Buy for the last hundred seats in the same second, each seat must go to exactly one of them, and the other nine hundred must hear "sold out". You'll reproduce the oversell in Go on Postgres, fix it three ways and measure each, hold seats while buyers pay, and put a Redis gate in front so most of the crowd never reaches the database.

## You already know this race

You've seen a double-click submit a form twice, and a React state update read a stale value. Both are the same race as an oversell, on a smaller stage.

| On the frontend | On the server |
| --- | --- |
| `setCount(count + 1)` twice in one handler, which adds one, not two | Read-modify-write on a counter: two buyers read 57 sold, and both write 58 |
| `setCount(c => c + 1)`, the updater form | An atomic update in the database: `SET sold = sold + 1` |
| Disabling the Buy button after the first click | A lock or a condition in the database: a button protects one person, not two |
| A form that shows "that username is taken" after you submit | A unique constraint: the database refuses the second row |
| A checkout timer: "your seats are held for 10:00" | A hold that expires, and a sweeper that frees expired holds |
| "You're in the queue" during a sneaker drop | A gate or a waiting room that lets in only as many buyers as there are seats |

## The path of a ticket

A sale has a few parts, and the lab builds each of them.

1. A buyer presses Buy. A gate in Redis hands out one token per seat, and a buyer who gets none is told "sold out" at once. A token here is only a count in Redis that goes down by one, not a string sent to the browser.
2. A buyer with a token reaches Postgres, which sells a seat in a way that can't sell it twice: a row lock, a conditional `UPDATE`, or a unique constraint.
3. For reserved seating, where each buyer chooses a numbered seat, the buyer first holds that seat for ten minutes while paying. With general admission, any place will do, so there's nothing to choose and a count of tickets is enough.
4. Confirming the hold turns it into a ticket. A hold that runs out, or that the buyer releases, keeps its seat until the sweeper comes.
5. The sweeper frees every hold that has ended, and gives its token back to the gate.

![A sale passes the gate, then Postgres decides](../images/ch33-sale-path.png)

## The oversell

`BuyNaive` in the lab sells the next seat in three steps, inside one transaction:

1. Read the show's counter: `SELECT sold, capacity FROM shows`.
2. If seats are left, take seat `sold + 1`.
3. Write the counter back as that number, and insert the ticket.

Alone, it's correct. With two buyers at once, both can read 57 before either writes. Both then write 58, and both get seat 58. This is a lost update: a read-modify-write cycle in which the second write doesn't include the first (Ref: DDIA: chapter 7 page 242-243). You met it in Chapter 21 with two likes; here the crowd is a thousand buyers.

Postgres's default isolation, Read Committed, allows it. Each statement sees the rows committed before it starts, so both reads see 57. The second `UPDATE` waits for the first buyer's row lock, then writes 58 anyway: it was told to write a number, not to add one.

In the lab's run, 1,000 buyers for 100 seats on 20 connections all got a ticket: 1,000 tickets. Between 57 and 71 seats were sold twice or more, in eleven runs. The counter ended between 41 and 62. Each time it was checked, it was below the highest seat sold, so it even went backwards: a buyer who read an old value wrote it after others had written newer ones.

A second form of the bug counts rows instead of reading a counter: `SELECT count(*) FROM tickets`, and insert if the count is below capacity. Two buyers who count 99 both insert. Neither changed a row the other read, so no lock helps unless you lock something both touch. This is write skew, with a phantom: the row that would change the decision doesn't exist yet when each buyer reads (Ref: DDIA: chapter 7 page 246-251).

## Three ways to sell each seat once

Each fix stops the second buyer from acting on what it read before the first buyer's sale.

**A row lock (pessimistic).** Read the counter with `SELECT ... FOR UPDATE`, which locks the show's row until the transaction ends. The next buyer's `SELECT ... FOR UPDATE` waits, then reads the new value (Ref: DDIA: chapter 7 page 244). It's called pessimistic because it assumes buyers will collide, and makes each wait for the one before.

- Example: `BuyLocked`, the lab's Step 1: `BuyNaive` with `FOR UPDATE` added.
- Pros: any logic can sit between the read and the write, such as a per-buyer limit or a seat-choosing rule. It's easy to reason about: one buyer at a time.
- Cons: buyers queue on one row, and each holds the lock across several round trips (select, update, insert, commit). One code path that forgets `FOR UPDATE` brings the bug back. Two paths that lock rows in different orders can deadlock (Chapter 21).

**A conditional `UPDATE` (an atomic operation).** Put the check inside the write: add one to the counter only while seats are left, and return the new value as the seat number. With the ticket's `INSERT` in the same statement, a buy is one round trip (Ref: DDIA: chapter 7 page 243-244).

- Example: `BuyConditional`, Step 2. Its heart is this `UPDATE`, which returns the new count as the seat number, or no row when the show is sold out:

```sql
UPDATE shows SET sold = sold + 1 WHERE id = $1 AND sold < capacity RETURNING sold
```

- Why it's safe under Read Committed: when the `UPDATE` waits for another buyer's lock on the row, Postgres then checks the `WHERE` clause again against the row as that buyer left it. If that buyer took the last seat, `sold < capacity` is now false, and this `UPDATE` changes nothing. Only the row being changed is checked again: a condition read through a subquery, such as `(SELECT sold FROM shows WHERE id = 7) < capacity`, keeps the value it read before the wait. Written that way, the lab's 1,000 buyers got 114 to 119 tickets for 100 seats.
- Pros: the fastest of the three: one round trip, and the row stays locked only while one statement runs. Nothing can forget a lock.
- Cons: the rule must fit in SQL. Every buyer still waits, one at a time, for one hot row: a row that everyone writes. The counter is a second copy of the truth, so every path that sells must go through it.

**A unique constraint per seat (let the database refuse).** Give each seat a row, and make `tickets` unique on `(show_id, seat_no)`. A buyer picks a free seat and inserts a ticket for it; if another buyer got there first, the database refuses the insert, and the buyer picks again. Choosing a numbered seat turns "are any seats left?" into "is seat 17 taken?": one key in the unique index, which both buyers write, so the second is refused. Turning a check on rows that may not exist yet into something both writers touch is one cure for the phantom above (Ref: DDIA: chapter 7 page 250-251). Serializable isolation, below, is another.

- Example: `AddSeatConstraint` and `BuyUnique`, Step 3. `INSERT ... ON CONFLICT (show_id, seat_no) DO NOTHING RETURNING id` returns no row when the seat was taken.
- Pros: no shared hot row. The rule holds for every code path, even a buggy one: the lab's naive buyer with the constraint in place sold exactly 100 tickets, and between 386 and 468 of its buyers got an error instead of a double-booked seat. It fits reserved seating, where buyers choose a seat.
- Cons: buyers who all want the same seat collide. In the lab, every buyer chases the lowest free seat, so each seat is fought over by everyone still buying, and the losers try again. A constraint can't be added to a table that already breaks it (Break it 3).

In the picture, Ada and Bob both want the last seat. Pick a way, step through it with **Back** and **Next**, and watch what Bob looks at when his wait ends. **Read, then write** is `BuyNaive`, and the other three are the fixes above.

![Every way makes the second buyer wait. The safe ones check once the wait is over](../images/ch33-four-ways.png)

*[Click here to play with this interaction](../assets/ch33-four-ways/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#e36b77c6-c0cb).*

Three more options, each with a place:

- **Serializable isolation** (Chapter 21). Keep `BuyNaive`, run it at `SERIALIZABLE`, and retry the transactions Postgres aborts. Example: a buyer whose read went stale gets `could not serialize access`, error 40001, and runs again. Pros: no locks or conditions to remember, and it also catches the counting form of the bug. Cons: with the lab's 1,000 buyers, 8 to 10 transactions aborted for each seat sold, and the database ran 6,200 to 7,400 statements, against the row lock's 3,200. It took 110 to 210 ms, about as long as the row lock or less, because each retry is short; the waste grows with what each transaction does.
- **Repeatable Read**, which in Postgres detects a lost update and aborts the second writer (Ref: DDIA: chapter 7 page 245). Example: the second buyer's `UPDATE` of the counter fails with `could not serialize access due to concurrent update`, and the code retries. Pros: as above, the code stays simple. Cons: about as many retries (8 to 11 aborts per seat sold, in the same runs), and it doesn't catch the counting form of the bug, write skew: counting tickets at Repeatable Read still sold a seat twice.
- **A version check (compare-and-set).** Read the counter with a version number, and update only where the version is still the one you read (Ref: DDIA: chapter 7 page 245). This is optimistic locking: it assumes nobody else will write, and finds out at the end. Example: `UPDATE shows SET sold = 58, version = 13 WHERE id = 7 AND version = 12`; if it changes no row, another buyer got there first, so read again. Pros: no lock held while the user thinks, which suits a form open for minutes. Cons: under a crowd, almost every check fails and retries, as with the unique constraint.

A uniqueness rule needs one place that decides which request came first. On one Postgres, that's its lock manager, the part that records who holds each lock and who waits for it. Across many machines, it takes consensus (Chapter 23), or routing every request for one seat to one partition (Chapter 20) (Ref: DDIA: chapter 12 page 521). That's one reason to shard a ticketing system by show: all of one show's seats live together, and one database decides for them.

## What contention costs

`cmd/race` runs 1,000 buyers at once for 100 seats on 20 connections, once for each way, and counts the statements each way sends. These are three runs on the 4-core sandbox, which other work shares, with Postgres on the same machine. Three more runs at a busier time took up to a quarter longer, in the same order. Your numbers will differ, but the order shouldn't.

| Way | Time for 1,000 buyers | p99 per buyer | Statements | Tickets | Seats sold twice |
| --- | --- | --- | --- | --- | --- |
| Naive | 650 to 742 ms | 639 to 731 ms | 5,000 | 1,000 | 57 to 69 |
| Row lock | 191 to 209 ms | 188 to 206 ms | 3,200 | 100 | 0 |
| Conditional `UPDATE` | 61 to 65 ms | 59 to 63 ms | 1,000 | 100 | 0 |
| Unique constraint | 1.95 to 3.14 s | 1.94 to 3.13 s | 97,896 to 99,564 | 100 | 0 |
| Naive, with the constraint | 288 to 339 ms | 286 to 336 ms | 3,972 to 4,136 | 100 | 0 |

Read the statements column first. The row lock sends five statements per sale (begin, select, update, insert, commit) and three per refusal: 3,200 in all. The conditional `UPDATE` sends one per buyer, and holds the lock for one statement instead of four, so it's about three times faster. The unique constraint sends about 100 per buyer. Everyone chose seat 1, one won, and the losers chose again, and again. Each round costs a loser two statements, a `SELECT` and an `INSERT`, and a buyer who never gets a seat goes through about 50 rounds. Spreading the choices fixes that (Hard problem 1).

The p99 is close to the total time for every way, because all 1,000 buyers arrive together and wait in one line. In a real sale they'd arrive over seconds, and the line would be shorter, but the order of the ways would hold.

## Holds that expire

With reserved seating, a buyer chooses seat 17, then spends a few minutes paying. Four ways to handle those minutes:

**Sell only after payment, with no hold.** Take the payment, then try to take the seat.

- Example: the seat map shows seat 17 free; the buyer pays; the conditional `UPDATE` finds it gone.
- Pros: no held inventory, nothing to expire.
- Cons: buyers pay for seats they don't get, and you refund them. In a busy sale, that's most buyers.

**A hold in Postgres, ended by the sweeper**, the lab's choice. One conditional `UPDATE` marks a free seat held by this buyer until a time. `Confirm` turns the hold into a ticket only before that time. A hold that runs out, or that the buyer releases, can't be confirmed, but keeps its seat until the sweeper frees it.

- Example: `HoldSeat` at 10:00 with ten minutes; another buyer's `HoldSeat` at 10:09 gets `ErrSeatTaken`, and so does one at 10:10. The sweep at 10:11 frees the seat, the next `HoldSeat` succeeds, and the first buyer's late `Confirm` gets `ErrHoldExpired`.
- Pros: the buyer knows the seat is theirs while paying. Every hold ends in one place, the sweep, which gives its token back to the gate. The same row lock that protects a sale protects a hold, so a late confirm and the sweep can't both win.
- Cons: a seat whose hold has ended waits for the next sweep, so run the sweeper every few seconds. Held seats can't be sold, so a bot can hold seats to block real buyers (limit holds per buyer). The expiry needs one clock: in production, let Postgres's `now()` decide. The lab passes `now` in, so its tests can move time instead of sleeping.

**A hold in Postgres that ends by itself.** `HoldSeat` treats a hold that has run out as free, and takes the seat over at once.

- Example: the seat held until 10:10 goes to the next buyer who asks at 10:10, with no sweep in between.
- Pros: no seat waits for a sweeper, and holds stay correct with no background job.
- Cons: a hold now ends in two places, a takeover and the sweep. With a gate in front, a takeover must give the old hold's token back itself. If it doesn't, the sweep later finds nothing to free, the token is lost, and the sale ends with an empty seat that the gate calls sold out.

In the picture, two seats are on sale behind a gate that starts with two tokens, one per seat. Compare **Only the sweep ends a hold** with **A buyer may take it over**: step through each with **Back** and **Next**, and add up the tokens left and the seats taken.

![A takeover that forgets the old token leaves a seat nobody can buy](../images/ch33-lost-token.png)

*[Click here to play with this interaction](../assets/ch33-lost-token/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#e36b77c6-c0cb).*

**A hold in Redis with a time to live**, such as `SET` on a key per seat, with `NX` (only if the key doesn't exist) and `PX 600000` (it expires after 600,000 milliseconds, ten minutes).

- Example: the key `seat:7:17` holds the buyer's id for ten minutes, and the sale is written to Postgres after payment.
- Pros: fast, and expiry comes free.
- Cons: two stores must agree. If Redis loses the key early, in a failover, two buyers can pay for one seat, so Postgres's constraint must still have the final word.

In the lab, the sweep is the only way a hold ends. `Release` sets the hold's end in the past, so it can't be confirmed, and the next sweep frees the seat. `Sweep` frees every hold that has ended, and `ReturnExpired` gives their tokens back to the gate. No later sweep will find a seat that is already free. So `ReturnExpired` finishes giving tokens back even if a deploy tells the sweeper to stop, or one show's Redis command fails.

Sell one show in one way. `BuyUnique` looks only for tickets, so it would sell seat 17 while Ada holds it, and `BuyConditional` hands out the counter's next number, whoever holds that seat.

`Confirm` is also safe to call twice. A payment provider can report one success twice (Chapter 34), and the second call must return the same ticket, not sell the seat again or fail. Each hold has its own id, and the ticket records it.

## A flash sale: keep the crowd off the database

In a flash sale, 10,000 buyers or more arrive in a second for 100 seats. Every way above keeps the database correct. The problem is load: 9,900 buyers who will hear "sold out" still each cost a database round trip, a connection from the pool, and a place in line. Four options:

**Let them all reach Postgres.** The conditional `UPDATE` is fast, and it's correct.

- Example: the "no gate" row in the table below: 10,000 buyers, 10,000 statements, done in 210 to 222 ms.
- Pros: one system, one source of truth.
- Cons: the database does 99 refusals for every sale. With 100,000 buyers, connections run out, and every other page that needs the database slows down too.

**A token counter in Redis, as a gate** (the lab's Step 5). Put one token per seat in a Redis key. Each buyer runs a small Lua script that takes a token only if one is left; only buyers with a token reach Postgres.

- Example: the "Redis gate" row below: the same 10,000 buyers sent 100 statements to Postgres instead of 10,000, and the p99 was 96 to 117 ms instead of 174 to 183 ms.
- Pros: a Redis script is one step in memory, far cheaper than a Postgres transaction, and no other command runs during it, so two buyers can't take one token. Postgres stays the judge; the gate only filters.
- Cons: the gate is a second copy of the count. If the app crashes between taking a buyer's token and selling the seat, the token is gone, and the gate says "sold out" with a seat still free. That lasts until a resync: counting the seats left in Postgres, and writing that number to Redis. Every hold that ends must give its token back, which `ReturnExpired` does after each sweep. A lost answer costs a token too: Redis took it, but the app hears only an error. A client that sends the command again by itself takes another token each time. go-redis does so up to 3 times by default, so the lab turns that off (`MaxRetries: -1`).

Redis's [`DECR`](https://redis.io/docs/latest/commands/decr/) takes one from a number and returns what's left. A plain `DECR` looks simpler than a script, but it doesn't stop at zero, so it takes a token even from buyers it turns away. After 500 refusals the counter reads -500, and a token given back makes it -499, still refusing everyone (Break it 4).

`DECR`, then `INCR` (add one) back when the count went below zero, is a common middle way. It never lets two buyers in on one token. But a returned token can hide: at an empty gate, one buyer's `DECR` makes the count -1, a token comes back and makes it 0, and the next buyer's `DECR` makes it -1 again, so that buyer is turned away while a seat is free. A crash between the two commands loses a token for good. The script does it all in one step, so it has neither problem.

The gate's two rows, from the same three runs of `cmd/race`, with 10,000 buyers for 100 seats and the conditional `UPDATE`:

| Way | Time for 10,000 buyers | p99 per buyer | Statements | Tickets |
| --- | --- | --- | --- | --- |
| No gate | 210 to 222 ms | 174 to 183 ms | 10,000 | 100 |
| Redis gate | 160 to 165 ms | 96 to 117 ms | 100 | 100 |

**A waiting room.** Buyers who arrive wait on a page with their place in line, and a fixed number per second are let into the purchase flow.

- Example: when a site is over its limit, Cloudflare's Waiting Room gives each new visitor a cookie and a page with an estimated wait that refreshes until they're let in. Shopify showed buyers a queue page during flash sales rather than a 429, because to a customer an error looks like the site crashing.
- Pros: fair, by arrival order. It protects every page in the flow, not just the last step, and a buyer can see how long the wait is.
- Cons: more parts: a queue, a signed pass that proves a buyer was let in, and a page that polls. Buyers wait even when seats are plentiful, unless the room opens only under load.

**Decide who may buy before the sale.** Buyers register in advance, and only those invited get a code.

- Example: for Taylor Swift's Eras Tour in November 2022, over 3.5 million people registered for Ticketmaster's Verified Fan presale, and about 1.5 million got codes. Bots and fans without codes still sent 3.5 billion requests, four times Ticketmaster's previous peak. Over 2 million tickets sold that day, the most for one artist in a single day.
- Pros: bots and scalpers are filtered before the sale, and the expected load is known.
- Cons: a slow, separate process, and those turned away are angry anyway. It also doesn't stop uninvited traffic from arriving.

When Redis is down, a gate must fail open (send everyone to Postgres) or closed (refuse everyone). The lab fails closed: Postgres would stay correct either way, but a flood is exactly what the gate is there to stop. Chapter 27's rate limit failed open, because there a missed limit costs little.

## When overselling is the plan

Not every system needs the strict rule. Airlines and hotels overbook on purpose, expecting some people not to come, and pay those they turn away (Ref: DDIA: chapter 12 page 526-527). A shop that sells one item too many can apologize and offer a discount, as it would if a forklift had crushed the last one. Such systems may check the limit after the fact and correct the rare mistake.

A concert seat is different. Found the week before, a double booking costs an apology and another seat; found at the door, when two people hold tickets for seat 17, no discount fixes it. So the lab enforces the rule before the sale. Make the choice on purpose, by asking what a mistake costs and how it gets fixed.

## What the lab builds

`labs/ch33-bookings/` is a Go module, `bookings`, with pgx and go-redis. `schema.sql` and `bookings.go` are complete: the tables, `Migrate`, `CreateShow`, `TicketsFor` and `ReportFor`, which counts tickets and double-booked seats. `naive.go` has the complete `BuyNaive`, which oversells. You write, in `sell.go`, `BuyLocked`, `BuyConditional`, `AddSeatConstraint` and `BuyUnique`; in `holds.go`, `HoldSeat`, `Confirm`, `Release` and `Sweep`; in `gate.go`, `Enter`, `BuyThroughGate` and `ReturnExpired`. `cmd/race` is complete: it races every way and prints the table above.

## Read alongside

**Core, this week:**

- **DDIA** chapter 7, "Preventing Lost Updates", page 242-246, and "Write Skew and Phantoms", page 246-251. Chapter 12, "Enforcing Constraints", page 521-524.
- **AlgoMaster** System Design Interviews: [Preventing Double Booking](https://algomaster.io/learn/system-design-interviews/preventing-double-booking) and [Design Flash Sale System](https://algomaster.io/learn/system-design-interviews/design-flash-sale).
- **Jordan has no life** (YouTube): [11: Design TicketMaster/StubHub](https://www.youtube.com/watch?v=sMgxHf9AU_U).
- **Free:** PostgreSQL's [Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html), its section on Read Committed, where the `WHERE` clause is checked again; and [Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html), on `FOR UPDATE`. `SELECT`'s [locking clause](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE) explains `NOWAIT` and `SKIP LOCKED`.

**Go deeper:**

- **DDIA** chapter 12, "Timeliness and Integrity", page 524-528, on constraints you can check after the fact.
- **AlgoMaster** System Design Interviews: [Design Movie Booking System](https://algomaster.io/learn/system-design-interviews/design-movie-booking-system), [Design Online Auction System](https://algomaster.io/learn/system-design-interviews/design-online-auction-system) and [Handling Hot Keys](https://algomaster.io/learn/system-design-interviews/hot-keys). API Design: [Concurrent Updates and Lost Updates](https://algomaster.io/learn/api-design/concurrent-updates-and-lost-updates) and [Optimistic Concurrency Control](https://algomaster.io/learn/api-design/optimistic-concurrency-control). SQL: [Locking Mechanisms](https://algomaster.io/learn/sql-interview/locking-mechanisms). Concurrency Interview: [Optimistic vs Pessimistic Locking](https://algomaster.io/learn/concurrency-interview/optimistic-vs-pessimistic-locking).
- **Jordan has no life:** [28: Bidding Platform (eBay)](https://www.youtube.com/watch?v=3aX-lC5_P1M).
- **Free:** PostgreSQL's [CREATE INDEX](https://www.postgresql.org/docs/current/sql-createindex.html), on building an index concurrently and the invalid index a failure leaves, and [INSERT](https://www.postgresql.org/docs/current/sql-insert.html), on `ON CONFLICT`. Redis's [Scripting with Lua](https://redis.io/docs/latest/develop/programmability/eval-intro/). Cloudflare's [Building Waiting Room on Workers and Durable Objects](https://blog.cloudflare.com/building-waiting-room-on-workers-and-durable-objects/). Shopify's [Surviving Flashes of High-Write Traffic Using Scriptable Load Balancers (Part I)](https://shopify.engineering/surviving-flashes-of-high-write-traffic-using-scriptable-load-balancers-part-i). Ticketmaster's [Taylor Swift | The Eras Tour Onsale Explained](https://business.ticketmaster.com/business-solutions/taylor-swift-the-eras-tour-onsale-explained/).

## Lab

The lab is a Go module in `labs/ch33-bookings/`, with pgx and go-redis. It needs the Postgres from Chapter 4, and for Step 5 the Redis from Chapter 8. Its tests make their own database from `TEST_DATABASE_URL` (named after it, plus `_ch33`), drop and create the tables before each test, and use a random Redis key prefix:

```bash
cd labs/ch33-bookings
TEST_DATABASE_URL=postgres://localhost/notes_test go test ./...
```

The starter has these files:

- `sell.go`: `BuyLocked`, `BuyConditional`, `AddSeatConstraint` and `BuyUnique`, which you write
- `holds.go`: `HoldSeat`, `Confirm`, `Release` and `Sweep`, which you write; the `Hold` type, complete
- `gate.go`: `Enter`, `BuyThroughGate` and `ReturnExpired`, which you write; `NewGate`, `Open`, `Left` and `GiveBack`, complete
- `bookings.go`, `naive.go` and `schema.sql`, complete
- `cmd/race/main.go`, complete: the race between every way, and the gate
- `helpers_test.go` and `bookings_test.go`: 16 tests, 2 to 5 per step

At the start, all 16 fail. The tests rush 1,000 buyers at once on 20 connections. To make each race happen on every run, they pause two buyers at chosen points through `testHook`, as Chapter 21's tests did, or hold a seat's row lock until both buyers have read it. Ticket ids start at 1001, so they never match seat numbers by chance. Five of the tests also put a second show beside the one on sale, and check that it stays as it was. Run them with `-race` too.

### Step 1: a row lock

Read `BuyNaive` in `naive.go`:

```go
// BuyNaive sells the next seat by reading the counter, then writing it back one higher. Two buyers
// who read the same value both get the same seat. It's here to show the oversell: don't copy it.
func BuyNaive(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	t := Ticket{ShowID: showID, BuyerID: buyerID}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var sold, capacity int
		err := tx.QueryRow(ctx, `SELECT sold, capacity FROM shows WHERE id = $1`, showID).Scan(&sold, &capacity)
		if err != nil {
			return err
		}
		if sold >= capacity {
			return ErrSoldOut
		}
		t.SeatNo = sold + 1
		testHook("chose")
		if _, err := tx.Exec(ctx, `UPDATE shows SET sold = $2 WHERE id = $1`, showID, t.SeatNo); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `
			INSERT INTO tickets (show_id, seat_no, buyer_id) VALUES ($1, $2, $3) RETURNING id`,
			showID, t.SeatNo, buyerID).Scan(&t.ID)
	})
	if err != nil {
		return Ticket{}, err
	}
	return t, nil
}
```

Then write `BuyLocked` in `sell.go`, the same function with the show's row locked when it reads the counter:

```go
// BuyLocked sells the next seat as BuyNaive does, but locks the show's row first, so buyers take
// turns: the next one reads the counter only after this one commits.
//
// TODO (Step 1): start from BuyNaive's body. Call testHook("chose") where it does.
func BuyLocked(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	return Ticket{}, errNotWritten
}
```

```bash
go test -run TestLocked ./...
```

`TestLockedTwoBuyersForTheLastSeat` sends two buyers for one seat and pauses the first at `testHook("chose")`. While it's paused, the test checks from another connection that the show's row is locked, and that another show's isn't. The second buyer should wait for the lock, then find the show sold out without reaching the hook.

`TestLockedThousandBuyers` also sends 100 buyers at once for 100 seats, and each must get one: a buyer who meets a lock waits. Then it makes buys fail, and expects each failure back as it is. `ErrSoldOut` means only that no seats are left, or that the counter is already past the capacity, as after an oversell.

### Step 2: one statement

Write `BuyConditional`:

```go
// BuyConditional sells the next seat in one statement: the UPDATE adds one to the counter only
// while seats are left, and the INSERT writes the ticket for the seat it returns.
//
// TODO (Step 2): one statement, so the show's row stays locked only while it runs. Return
// ErrSoldOut when it writes nothing.
func BuyConditional(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	return Ticket{}, errNotWritten
}
```

```bash
go test -run TestConditional ./...
```

`TestConditionalOneStatement` counts the statements each buy sends, and expects one. It counts with a pgx tracer, a function of the test's that pgx calls before every query. `TestConditionalThousandBuyers` makes the same checks as Step 1's.

<details><summary>Hint 1: one statement that does two things</summary>

A data-modifying `WITH` runs the `UPDATE`, and the `INSERT` reads what it returned. If the `UPDATE` changed nothing, the `INSERT` inserts nothing, and `QueryRow(...).Scan` returns `pgx.ErrNoRows`, which is your `ErrSoldOut`.

```sql
WITH seat AS (
  UPDATE shows SET sold = sold + 1 WHERE id = $1 AND sold < capacity RETURNING sold
)
INSERT INTO tickets (show_id, seat_no, buyer_id)
SELECT $1, sold, $2 FROM seat
RETURNING id, seat_no
```

</details>

### Step 3: let the database refuse

Write `AddSeatConstraint` and `BuyUnique`:

```go
// AddSeatConstraint makes Postgres refuse a second ticket for any seat. Running it again changes
// nothing, except to replace an index a failed CREATE INDEX CONCURRENTLY left invalid. It fails if a
// seat already has two tickets.
//
// TODO (Step 3): one transaction that takes an advisory lock first, as Migrate does. Every copy of
// the app runs this when it starts, and without the lock, one of two that start at once would fail.
func AddSeatConstraint(ctx context.Context, db *pgxpool.Pool) error {
	return errNotWritten
}
```

```go
// BuyUnique sells the lowest free seat with no lock and no counter: it chooses a seat with no
// ticket, and writes a ticket for it. If another buyer wrote one first, the constraint refuses this
// one, and the buyer chooses again, as often as it takes.
//
// TODO (Step 3): call testHook("chose") after each choice, before the INSERT.
func BuyUnique(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	return Ticket{}, errNotWritten
}
```

```bash
go test -run 'TestSeatConstraint|TestUnique' ./...
```

`TestUniqueTwoBuyersForOneSeat` pauses two buyers after both chose seat 2. One gets it; the other must choose again and get seat 3. Another buyer loses 200 seats in a row, and must still get the 201st. `TestUniqueThousandBuyers` takes a few seconds, because every buyer still in the race goes for the lowest free seat, as the lesson measured. `TestSeatConstraint` expects `AddSeatConstraint` to return Postgres's error when a seat already has two tickets. It then sets a trap. On a live table you'd build the index with `CREATE UNIQUE INDEX CONCURRENTLY` (Chapter 4), which lets writes go on meanwhile. When that build finds a seat already sold twice, it fails, but leaves behind an index marked invalid, which refuses nothing here. `CREATE UNIQUE INDEX IF NOT EXISTS` then skips it, because the name is taken.

The test expects `AddSeatConstraint` to replace that index. Name yours `tickets_one_per_seat`, as the test names its own. Postgres describes every index in the table `pg_index`, where `indisvalid` is false for an invalid one, and `to_regclass` finds an index by its name. So run `SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass('tickets_one_per_seat')`, and drop the index if that says false. Leave a valid one alone: running `AddSeatConstraint` again shouldn't build it again.

Every copy of the app runs `AddSeatConstraint` when it starts. If two start at once, both find no index, both create it, and the second fails. So do it all in one transaction that first takes an advisory lock, as `Migrate` does with `pg_advisory_xact_lock(33033)`. That's a lock on a number the app picks, held until the transaction ends, so the second copy waits and then finds the index. The test starts two at once.

<details><summary>Hint 1: the lowest free seat</summary>

A seat is free if it has no ticket. Look for the lowest one:

```sql
SELECT seat_no FROM seats s
WHERE s.show_id = $1
  AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.show_id = s.show_id AND t.seat_no = s.seat_no)
ORDER BY seat_no LIMIT 1
```

No row means sold out.

</details>

<details><summary>Hint 2: losing the seat without an error</summary>

`INSERT ... ON CONFLICT (show_id, seat_no) DO NOTHING RETURNING id` returns no row when another ticket has the seat, so `Scan` returns `pgx.ErrNoRows`: choose again. A plain `INSERT` would return a 23505 error instead, which works too, but you'd have to tell it apart from other errors. `ON CONFLICT` needs the unique index: without `AddSeatConstraint`, Postgres answers `there is no unique or exclusion constraint matching the ON CONFLICT specification`.

</details>

### Step 4: holds that expire

Write `HoldSeat`, `Confirm`, `Release` and `Sweep` in `holds.go`:

```go
// HoldSeat holds a free seat for a buyer for ttl from now. A held or sold seat returns
// ErrSeatTaken, even when its hold has run out: such a seat stays held until Sweep frees it.
//
// TODO (Step 4): one conditional UPDATE. The hold's ID comes from the hold_ids sequence.
func HoldSeat(ctx context.Context, db *pgxpool.Pool, showID int64, seatNo int, buyerID int64, now time.Time, ttl time.Duration) (Hold, error) {
	return Hold{}, errNotWritten
}
```

```go
// Confirm sells a held seat to the buyer who holds it, whatever h.BuyerID says, if the hold is still
// good at now. Confirming a hold again returns the ticket as it was sold, so a payment that reports
// success twice sells one seat.
//
// TODO (Step 4): mark the seat sold and write the ticket (with its hold_id) in one transaction. The
// ticket's buyer is the seat's held_by. Return ErrHoldExpired if the hold is gone and has no ticket.
func Confirm(ctx context.Context, db *pgxpool.Pool, h Hold, now time.Time) (Ticket, error) {
	return Ticket{}, errNotWritten
}
```

```go
// Release ends a hold at once, as when the buyer closes the page: it can no longer be confirmed,
// and the next Sweep frees the seat, whose token ReturnExpired then gives back to the gate. It
// changes nothing if the hold is no longer the seat's, or was confirmed.
//
// TODO (Step 4): one UPDATE that sets the hold's end to '-infinity', which is past on every clock.
func Release(ctx context.Context, db *pgxpool.Pool, h Hold) error {
	return errNotWritten
}
```

```go
// Sweep frees every seat whose hold has ended by now, run out or released, and returns how many
// it freed per show.
//
// TODO (Step 4): free and count in one statement, so two sweepers never free one seat twice.
func Sweep(ctx context.Context, db *pgxpool.Pool, now time.Time) (map[int64]int, error) {
	return nil, errNotWritten
}
```

```bash
go test -run 'TestHold|TestConfirm|TestSweep' ./...
```

`hold_ids` is a Postgres sequence, a counter kept by the database: `nextval('hold_ids')` gives each caller a different number, even when many ask at once. `HoldSeat` takes only a free seat, even when the buyer asking already holds it or bought it: a hold that has run out keeps its seat until `Sweep` frees it. A hold is good up to, but not at, its end, so `Confirm` needs the end to be after `now`. Match a hold by its id, not by its seat or buyer: a buyer may hold the seat again after a sweep, and the first hold's late payment must not confirm the second. The `Hold` comes from the caller, who could name any buyer. So the ticket goes to the seat's `held_by`, and a repeat returns the ticket's own row. `Release` is one `UPDATE` that sets `held_until` to `'-infinity'`, a time Postgres counts as earlier than any other, where the seat is still held by this hold. That ends the hold on every server, even one whose clock is slow. `Sweep` frees and counts in one statement: a `WITH` that runs the `UPDATE ... RETURNING show_id`, and a `SELECT` that groups what it returned. `TestHoldOneBuyerAtATime`, `TestConfirmTwiceAndRelease` and `TestSweep` hold a seat's row lock until two calls have both read it, so a check made in one statement and a write made in the next always collide.

The tests also make each function fail, and expect the failure back as it is: `ErrHoldExpired` for a lost connection would refund a buyer who has paid. `TestConfirmTwiceAndRelease` runs `Confirm` on a pool of one connection, so send every statement through the transaction.

<details><summary>Hint 1: the hold is one UPDATE</summary>

```sql
UPDATE seats SET status = 'held', hold_id = nextval('hold_ids'), held_by = $3, held_until = $4
WHERE show_id = $1 AND seat_no = $2 AND status = 'free'
RETURNING hold_id, held_until
```

Pass `now.Add(ttl)`. When 50 buyers run it at once, Postgres checks the `WHERE` clause again for each after the one before commits, so only the first matches.

</details>

<details><summary>Hint 2: confirming twice</summary>

In one transaction, mark the seat sold where it's held by this hold and the hold hasn't ended, and check `RowsAffected`. If it's 1, insert the ticket with the hold's id. If it's 0, look for a ticket with this hold's id: found means a repeat, so return it; not found means `ErrHoldExpired`. A second confirm that runs at the same time waits for the first one's lock, and then finds its ticket.

</details>

### Step 5: the gate

Write `Enter`, `BuyThroughGate` and `ReturnExpired` in `gate.go`. The tests need Redis:

```bash
TEST_REDIS_URL=redis://localhost:6379 go test -run 'TestGate|TestBuyThroughGate|TestReturnExpired' ./...
```

`TestGateEnter` gives a token back in the middle of a refused `Enter`, just after its first Redis command, and expects the next buyer to get it. `TestBuyThroughGate` rushes 2,000 buyers at a gate with 100 tokens, and expects exactly 100 statements to reach Postgres. `TestGateGivesBack` checks when a token goes back: after a failed buy, even one whose request was canceled, but not after a sale or a "sold out" from Postgres. A sold-out answer means the token stood for a seat that doesn't exist. So `BuyThroughGate` doesn't give that token back, and the gate's count comes down to the truth. The test also checks that the gate refuses everyone when Redis is down, and that a `GiveBack` that fails is reported. When only an `Enter`'s answer is lost, the buyer gets Redis's error, and neither asks again nor gives a token back. `TestGateKeepsEveryToken` follows one seat through a hold that runs out, a buyer turned away before the sweep, the sweep, and a release. `TestReturnExpired` also runs two of them at once, and each token must come back once. Then it stops a sweeper just after its sweep, and breaks one show's key in Redis. Every other token must still come back, and the caller must hear about the one that didn't.

<details><summary>Hint 1: a token only if there is one</summary>

```lua
local left = tonumber(redis.call('GET', KEYS[1]) or '0')
if left > 0 then
  redis.call('DECR', KEYS[1])
  return 1
end
return 0
```

Load it once with `redis.NewScript`, and call `Run`. Redis runs a script as one step, so no other buyer's command runs between the `GET` and the `DECR`.

</details>

<details><summary>Hint 2: giving back after a canceled request</summary>

If the buyer's context is canceled, a `GiveBack` with that context fails at once, and the token is lost. `context.WithoutCancel(ctx)` keeps its values but not its cancellation. `ReturnExpired` needs the same once `Sweep` has returned. `errors.Join` makes one error of several shows' errors.

</details>

### Step 6: race them

With every test passing, run the race against a database it may empty:

```bash
DATABASE_URL=postgres://localhost/bookings_race go run ./cmd/race
```

It creates the database if it's missing. It prints a row per way with its time, p50 and p99, statements, sales, refusals, errors, tickets, the counter, and double-booked seats, then the gate's two rows. Compare yours with the lesson's table, then try `-conns 5` and `-conns 50`, and `-buyers 5000`, which takes 15 to 25 seconds, most of it in the unique-constraint way.

## Break it

1. **Take the lock away.** In `BuyLocked`, drop `FOR UPDATE`. `TestLockedTwoBuyersForTheLastSeat` fails with `when the first buyer had chosen a seat, nothing held a lock on the show's row: lock it with FOR UPDATE when you read the counter`. `TestLockedThousandBuyers` fails with a message like `1000 buyers, 100 seats: Postgres has 1000 tickets (1000 tickets, 70 seats sold twice or more, counter at 52), want 100`; the numbers vary from run to run.
2. **Drop the condition.** In `BuyConditional`, remove `AND sold < capacity`. `TestConditionalOneStatement` fails with `a fourth buyer for 3 seats got {ID:1014 ShowID:2 SeatNo:4 BuyerID:4}, <nil>, want ErrSoldOut`, and `TestConditionalThousandBuyers` with 1,000 tickets. An atomic update keeps the counter right, but only the condition keeps it below capacity.
3. **Add the constraint too late.** After `cmd/race` has run (its last tables have no constraint), sell one seat twice by hand, then add the constraint, in `psql bookings_race`:

   ```sql
   INSERT INTO tickets (show_id, seat_no, buyer_id) SELECT show_id, seat_no, 0 FROM tickets WHERE seat_no = 7;
   CREATE UNIQUE INDEX tickets_one_per_seat ON tickets (show_id, seat_no);
   ```

   Postgres refuses with `ERROR:  could not create unique index "tickets_one_per_seat"` and `DETAIL:  Key (show_id, seat_no)=(1, 7) is duplicated.` On a live table you'd build the index with `CREATE UNIQUE INDEX CONCURRENTLY`, which doesn't block writes. Run that before cleaning up: it fails the same way, but leaves an invalid index behind (`\d tickets` marks it `INVALID`). Now `CREATE UNIQUE INDEX IF NOT EXISTS` answers `NOTICE:  relation "tickets_one_per_seat" already exists, skipping`, and a second ticket for seat 8 goes in without complaint. To recover, drop the invalid index, delete the duplicates with `DELETE FROM tickets t USING tickets u WHERE t.show_id = u.show_id AND t.seat_no = u.seat_no AND t.id > u.id`, and build the index again. The lab's `AddSeatConstraint` drops an invalid index itself.
4. **Count down with DECR.** In `Enter`, replace the script with `DECR`, letting a buyer in when the result is 0 or more. `TestGateEnter` fails with `5 buyers at a gate with 3 tokens: 3 got in and -2 tokens are left, want 3 and 0`. Each refusal took a token that wasn't there, and a token given back now only brings the count closer to zero.

## Check

**1. Two buyers run `BuyNaive` at once for the last two seats of a show, 98 of 100 sold. What does each read and write, and what do the tables hold afterward?**

<details><summary>Answer</summary>

Both read `sold = 98`, because Read Committed shows each statement the rows committed before it. Both choose seat 99. The first writes `sold = 99` and its ticket, and commits. The second's `UPDATE` waits for that row lock, then writes `sold = 99` again, and inserts a second ticket for seat 99. The tables hold two tickets for seat 99, none for seat 100, and a counter of 99: the show looks one seat short of sold out, while one seat is sold twice.

</details>

**2. Why is the conditional `UPDATE` safe without `FOR UPDATE`, even under Read Committed?**

<details><summary>Answer</summary>

An `UPDATE` locks each row it changes until its transaction ends, so two of them on one row take turns. When the second one gets the lock, Postgres checks its `WHERE` clause again against the row as the first one left it. If the first took the last seat, `sold < capacity` is false for the new row, and the second changes nothing. The decision and the write happen on the newest row, inside one statement, so nothing can come between them.

</details>

**3. In the lab, the unique-constraint way sent about 98,000 statements for 1,000 buyers. Why, and how would you bring that down?**

<details><summary>Answer</summary>

Every buyer chooses the lowest free seat, so all of those still buying fight for seat 1, then seat 2, and so on. Each fight has one winner, and every loser reads again and inserts again. A buyer who stays to the end chooses about 50 times, at two statements each, because about two seats sell in the time one round takes. Spread the choices: pick a random free seat, or let each buyer lock a free seat row with `FOR UPDATE SKIP LOCKED`, which skips seats other buyers hold, so no two buyers pick the same one.

</details>

**4. A buyer's payment succeeds at 10:00:01 for a hold that ended at 10:00:00. What does the lab do, and what should the business do?**

<details><summary>Answer</summary>

`Confirm` returns `ErrHoldExpired`, because the hold has ended, and no ticket is written. The seat may already be someone else's. The business should do what it would do for any failed sale: refund the payment, or, if the seat is still free, hold it again and confirm. A small grace period on the server, such as accepting confirms up to 30 seconds late while no one else holds the seat, turns most of these into sales. What it must not do is sell the seat twice.

</details>

**5. After a sale, the gate has given out all 100 tokens, but Postgres has only 99 tickets and no holds. How can that happen, and how would you repair it?**

<details><summary>Answer</summary>

A token was taken and never came back, in one of four ways. The process crashed between `Enter` and the buy. Or Redis took the token but its answer was lost, and a client that sends commands again by itself then takes several. Or the buy failed, and so did the `GiveBack`. Or a sweep freed a hold, and the sweeper was killed, or gave up when a deploy told it to stop, before the token went back. The gate then refuses buyers for a seat that's free. A Redis that restarts without its data is worse: a missing key means no tokens, so the gate says "sold out" with every seat free. The lab's design closes two other leaks: no buyer takes over a hold that has run out, and `Release` leaves the seat for the sweep, so every hold's token comes back through `ReturnExpired`. Repair it from Postgres, which is the truth: the right count is the capacity, minus tickets, minus seats still held. Set the gate to that when no buyer is between `Enter` and the database, such as during a short pause. Or run it often and accept a brief error: a buyer in between has a token but no ticket yet, so the count comes out too high. The extra buyers it lets in reach Postgres, which tells them "sold out", so no seat is sold twice. A token that comes back twice is harmless for the same reason, such as when a hold went through but its answer was lost. So when a buy may have failed, give the token back.

</details>

## Hard problems

**1. Spread the crowd.** Add `BuySpread`, which picks a random free seat instead of the lowest, and `BuySkipLocked`, which takes a free seat with `SELECT ... FOR UPDATE SKIP LOCKED` on the seat rows and marks it sold in the same transaction. Add both to `cmd/race`. Done when both sell exactly 100 tickets to 1,000 buyers in a copy of `TestUniqueThousandBuyers`, and your table shows the statements per buyer for each compared with `BuyUnique`'s.

<details><summary>Answer</summary>

With random seats, two buyers collide only when they pick the same seat, which is rare while many seats are free and common near the end; retries cluster in the last few seats. With `SKIP LOCKED`, a buyer never waits for a seat another buyer is taking: each locks a different free row, so almost nobody retries. Measured with the lab's 1,000 buyers, the statements per buyer fell from about 100 to 3.2, the row lock's count (begin, select, update, insert and commit for a sale), and would be one if you wrote it as a single statement. `SKIP LOCKED` is also how Chapter 32's dispatcher claimed deliveries: it's a queue pattern, and a pile of free seats is a queue.

</details>

**2. Four tickets per buyer.** Add a rule: no buyer may hold more than four tickets for one show. Done when a test runs 50 concurrent `BuyConditional` calls for one buyer and finds exactly four tickets, and your write-up explains why counting the buyer's tickets before inserting isn't enough.

<details><summary>Answer</summary>

Counting first is write skew: 50 transactions each count 3 and each insert a fourth, and none of them changed a row another read. Lock or write something they all share: a row per buyer and show, with a counter updated by a conditional `UPDATE` (`WHERE bought < 4`) in the same statement or transaction as the ticket; or lock that row with `FOR UPDATE` before counting. `SERIALIZABLE` also works, at the cost of retries.

</details>

**3. A virtual waiting room.** Before the gate, add a waiting room: arrivals join a Redis sorted set scored by arrival time, a ticker lets in 100 buyers a second in order, and each admitted buyer gets a signed token, valid for five minutes, that `BuyThroughGate` requires. Done when a test with 5,000 simulated arrivals admits them in arrival order, 100 a second on a fake clock, and a buy without a valid token is refused.

<details><summary>Answer</summary>

`ZADD` with `NX` records each arrival once; the ticker takes the next 100 with `ZPOPMIN` and a count of 100, which reads and removes them in one command, so two tickers can't admit the same buyers. A buyer's position is `ZRANK`, which the waiting page polls. The token holds the buyer's id and an expiry, and an [HMAC](https://developer.mozilla.org/en-US/docs/Glossary/HMAC) of both: a hash computed with a secret key, so only your server can make one. To check it, the server computes the hash again, with no lookup. The waiting room keeps the crowd away from everything, and the gate and Postgres still decide the sale.

</details>

**4. Design drill: Ticketmaster.** Design ticket sales for a stadium of 60,000 reserved seats, with 2 million people arriving in the first minute. Done when your design covers the seat map (how 2 million browsers see seats change), holds and their expiry, the waiting room, bots, payment, and where the per-seat decision is made; compare it with AlgoMaster's Design Movie Booking System and Jordan has no life's TicketMaster video.

<details><summary>Answer</summary>

Shard by show, so one show's seats live on one database and its constraint decides alone. Put a waiting room in front that admits a few thousand buyers a minute, after a bot check. Serve the seat map from a cache that's a few seconds old, pushed to browsers in batches (Chapter 31), and let the hold be the real check: a stale map costs a buyer a retry, never a double sale. Holds last a few minutes, with one hold per seat and a cap per buyer. Payment confirms the hold, safe to repeat (Chapter 34).

</details>

**5. Design drill: eBay.** Build bids on an auction: `Bid(auction, bidder, amount)` succeeds only if it's higher than the current high bid and the auction hasn't ended, in one conditional `UPDATE`. Done when 1,000 concurrent bids of random amounts leave the highest one as the winner, and a bid after the end is refused. Your write-up designs proxy bidding (the system bids for you up to a maximum) and the last-second "sniping" problem; compare with AlgoMaster's Design Online Auction System and Jordan has no life's eBay video.

<details><summary>Answer</summary>

`UPDATE auctions SET high_bid = new, high_bidder = who WHERE id = auction AND new > high_bid AND ends_at > now` is the whole rule, and the re-check after a lock wait makes it safe, as in Step 2. Keep every bid in a bids table too, for history and disputes. Proxy bidding stores each bidder's maximum and computes the price as one step above the second-highest maximum. Sniping is a business choice: some auction sites keep a hard end, and others extend it by a few minutes after a late bid.

</details>

## Write-up

In `notes/ch33.md`, write three things. First, your `cmd/race` table, and which way you'd ship for general admission and which for reserved seats, and why. Second, how long a hold should last in a product you know, and what the buyer sees when it runs out. Third, one read-modify-write in code you've written (a counter, a balance, a "last one wins" save) and which of this chapter's fixes it needs.

## At work

For a feature at work with a limit (stock, seats, quotas, a "max per user" rule):

1. Find where the limit is checked, and whether a lock, a condition in the write, or a constraint enforces it, or only a read before the write.
2. Find a "check, then act" in the code ("if it doesn't exist, create it") and whether a unique constraint backs it; if none does, propose one.
3. Find how a launch or a sale with a sudden crowd is handled: a gate, a queue, or nothing.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap or a race that can lose money, report it through your team's usual channel, never in this public repo.
