# 34 · Payments and ledgers: double entry, retries and reconciliation

Money must never be made, lost or moved twice: every cent that leaves one account lands in another, and a retry, a late webhook or a lost answer changes nothing. You'll build a double-entry ledger in Go on Postgres, make its transfers safe to retry, take card top-ups through a fake provider whose webhooks arrive late, twice and out of order, and reconcile its settlement file against your books.

## You already know money's traps

You've seen `0.1 + 0.2` print `0.30000000000000004`, disabled a Pay button after one click, and shown "processing" until a payment page redirected back. Each of those has a server side.

| On the frontend | On the server |
| --- | --- |
| `0.1 + 0.2 === 0.30000000000000004` | Money kept in whole cents, as integers, never as floating point |
| `Intl.NumberFormat` turning 1250 cents into "$12.50" | Format at the edge; store 1250 |
| Disabling Pay after the first click | An idempotency key stored with the transfer, so a retry finds the first one |
| A checkout redirect back to `?success=true` | Never trusting the redirect: the provider's webhook, or a question to its API, decides |
| A statement with a running balance | A ledger: postings that never change, and a balance that is their sum |
| A "processing" badge on a payment | A payment's states: created, pending, then succeeded or failed, then perhaps refunded |

## The path of a top-up

Alice adds $20 to her wallet with a card. Money moves in the real world over a day or two, and the ledger records each step only when it's sure:

1. The app records the top-up under a key, then asks the provider to charge the card with the same key. Nothing moves in the ledger yet.
2. Seconds later, or minutes, the provider's webhook says the charge succeeded. Now the ledger records that the provider owes us $20, and that we owe Alice $20.
3. The next day, the provider pays out: $20 minus its fee lands in our bank, in one payout with every other charge it settled. A settlement file lists each charge in that payout.
4. Reconciliation compares the file with the ledger, line by line, and records the payout: the bank gets the money, the fees account the fee, and the provider no longer owes us.

![The ledger records a top-up only when it is sure](../images/ch34-top-up.png)

## Money is an integer

Money needs exact arithmetic, and binary floating point can't hold most decimal fractions exactly. Three ways to store it:

**Floating point.** A `float64` of dollars, such as 12.5.

- Example: ten payments of $0.10 sum to 0.9999999999999999 in JavaScript.
- Pros: none worth having for money.
- Cons: sums drift by fractions of a cent, so totals stop matching, and comparisons such as "is the balance at least the price?" give wrong answers at the edges.

**A decimal type.** Postgres's `numeric`, or a decimal library in the app.

- Example: `numeric(12, 2)` stores 12.50 exactly.
- Pros: exact, and reads like money in SQL.
- Cons: every layer needs a decimal type, and Go and JavaScript have none built in, so JSON and code are where mistakes creep back in. Divisions still need a rule for the last cent.

**Integers of the smallest unit**, the lab's choice. Store 1250 for $12.50, as a 64-bit integer, with the currency beside it.

- Example: `Posting{Account: "wallet:alice", Amount: -1250}`, and the account's currency is USD.
- Pros: exact, fast, and the same in every language, as long as JSON carries it as an integer or a string. A signed 64-bit integer of cents reaches about 92 quadrillion dollars.
- Cons: each currency has its own number of decimal places: 2 for the US dollar, 0 for the Japanese yen, 3 for the Kuwaiti dinar (ISO 4217). Format only at the edge, with the currency's own exponent.

Division needs a rule even with integers. Split $10 three ways and you get 333, 333 and 333 cents, with one cent left over: give it to one of them, by a rule you write down, so the parts sum to the whole. Fees need one too: the lab's fake provider keeps 30 cents plus 2.9%, rounded to the nearest cent.

## Double entry

The obvious ledger is one balance column: `UPDATE accounts SET balance = balance - 500` for Alice and `+ 500` for Bob. It works until something goes wrong: a bug, a crash between the two updates, or someone asking where Alice's money went last March. Three ways to keep the books:

**A balance column only.** Each account has a number, and each payment changes two.

- Example: Alice 1500, Bob 500, after Alice paid Bob 500.
- Pros: the simplest thing that works on a good day.
- Cons: no history, so no way to answer "why is this the balance?" A bug that changes one side only creates or destroys money, and nothing notices.

**Single entry: a log of changes per account.** Each account has its own list of changes, and its balance is their sum.

- Example: Alice's list says -500 on the 3rd, Bob's says +500.
- Pros: history for each account.
- Cons: nothing ties Alice's -500 to Bob's +500. If one entry is lost, both lists still look fine.

**Double entry**, the lab's choice, and accounting's for more than five centuries. Every transfer is a set of postings, each to one account, and they sum to zero. Money is never made or destroyed: it only moves between accounts.

- Example: Alice pays Bob $5 as one transfer of two postings, `wallet:alice +500` and `wallet:bob -500`.
- Pros: a transfer that doesn't balance is refused. The sum of every account's balance is always zero, so a check finds any bug that broke the rule. The postings are a full history.
- Cons: you must learn debits and credits, and every flow of money needs accounts on both sides, including the outside world.

Debits and credits are only the two sides. The lab writes a debit as a positive amount and a credit as a negative one, as Square's Books does. Each account leans one way, its normal side:

| Account | What it is | Normal side | A $20 top-up makes it |
| --- | --- | --- | --- |
| `provider:fake` | What the provider owes us: an asset | Debit | +2000: it owes us more |
| `wallet:alice` | What we owe Alice: a liability | Credit | -2000: we owe her more |
| `bank:operating` | Our money in the bank: an asset | Debit | unchanged until the payout |
| `fees:provider` | What the provider charged us: an expense | Debit | unchanged until the payout |

An account's balance in its normal direction is what people mean by its balance: Alice's wallet "has $20" because we owe her 2000 cents, stored as -2000. The lab's `Balance` returns it that way. Here are the lab's transfers, each summing to zero:

| Event | Debits (+) | Credits (-) |
| --- | --- | --- |
| Alice's $20 top-up succeeds | `provider:fake` 2000 | `wallet:alice` 2000 |
| Alice pays Bob $5 | `wallet:alice` 500 | `wallet:bob` 500 |
| Bob's $5 top-up is refunded to his card | `wallet:bob` 500 | `provider:fake` 500 |
| The provider pays out $20 minus an 88-cent fee | `bank:operating` 1912, `fees:provider` 88 | `provider:fake` 2000 |

Postings never change. A mistake is fixed with a new transfer that reverses it, and both stay on the record, as accountants have always done (Ref: DDIA: chapter 11 page 460-461). The lab's schema refuses an `UPDATE` or `DELETE` on postings with a trigger, and checks at each commit that every transfer sums to zero.

The lab keeps each account's balance as a column too, updated in the same transaction as its postings, so a balance is one read instead of a sum over every posting. That's a second copy of the truth, which `Check` compares with the sum of the postings. A `CHECK` constraint on the column refuses a wallet that would be overdrawn: the database says no, as Chapter 33's unique constraint did.

## Safe to retry

A client sends a transfer, the connection drops, and it doesn't know whether the transfer happened. If it sends it again and both run, Alice pays twice. A database transaction doesn't help: the retry is a new transaction, on a new connection (Ref: DDIA: chapter 12 page 516-518). The fix is an id for the operation, chosen by the client and carried all the way to the database, which records each id once. Chapter 10 did this for HTTP requests; the lab does it inside the ledger, so every caller gets it.

`Post` takes a key with every transfer:

- The first time, it inserts the key into `transfers` and writes the postings, all in one transaction.
- Again with the same postings, in any order, it returns the first transfer with `Replayed` set, and writes nothing. It compares a hash of the postings, sorted, so a reordered retry is still the same request.
- Again with different postings, it returns `ErrKeyReused`: a client bug, not a retry. Stripe answers this case with an error too, for the same reason.
- If the first attempt failed, such as for insufficient funds, its transaction rolled back, key and all, so a retry can succeed later.
- Twenty copies at once: the first inserts the key, and the unique index makes the other nineteen wait until it commits, then find it.

How long to keep keys is a choice. Stripe keeps them at least 24 hours, then may remove them. The lab keeps them forever, because they're also the transfer's name in its history.

## Two transfers, one deadlock

Alice pays Bob while Bob pays Alice. If each transfer updates its payer first, the first locks Alice's row and the second locks Bob's, then each waits for the row the other holds. Postgres notices after about a second and aborts one with `deadlock detected`. The fix is one order for every transfer: `Post` updates balances by account id, so both lock Alice's row first, and the second simply waits (Chapter 21 met deadlocks the same way).

A busier problem is the hot account. Every top-up touches `provider:fake`, and every payout `fees:provider`, so those rows are locked by most transfers, one at a time: Chapter 33's hot row again. Three ways out:

- **Split the account** into 16 sub-accounts, and post each transfer to one of them by its key. Pros: 16 times the room. Cons: a balance is now a sum of 16 rows.
- **Batch the hot side.** Post each transfer against one of several clearing accounts, and move their totals into the hot account once a second, in one transfer. Pros: one update a second on the hot row, and every transfer still sums to zero. Cons: the hot account's balance lags by up to a second.
- **Derive the postings from a log.** Write each transfer request once, to a log partitioned by its id, and let consumers apply the debit and the credit to each account's partition, dropping repeats by the request id. No transaction spans both accounts, and nothing is applied twice (Ref: DDIA: chapter 12 page 522-523). Pros: it scales out. Cons: balances are briefly out of step across accounts, and checking funds before a debit needs its own stage.

## Payments through a provider

A card payment involves a party you don't control, so your app never knows the outcome when it asks. The lab's top-up follows a pattern that survives a crash at any step:

1. **Record the intent first**, under the client's key, as a payment in state `created`. If the app crashes after this, a retry finds the record.
2. **Ask the provider to charge, with the same key.** If the answer is lost, a retry with the key gets the same charge back instead of a second one. Record the charge id, and move the payment to `pending`.
3. **Let the webhook decide.** The provider calls back when the charge succeeds or fails. Only then does money move in the ledger.

Webhooks are messages over the internet, with all of Chapter 26's troubles. Stripe's documentation says so plainly: an endpoint may receive the same event more than once, events aren't delivered in the order they were created, and an event's creation time shouldn't be used to order them. Each problem has a fix:

| What happens | What the lab does |
| --- | --- |
| The same event arrives twice | Record each event id in `webhook_events`; a second delivery finds it and does nothing |
| Two events say the same thing | The payment's state has moved on, so the second changes nothing; the ledger key `payment:<id>:topup` would refuse a second credit anyway |
| The refund arrives before the success | Apply both: credit the top-up, then reverse it, and mark the payment refunded; the late success is then older than the state, and ignored |
| A success arrives before we recorded the charge id | Find the payment by our key, which the event carries as its reference |
| A success and a refund arrive at the same moment | Lock the payment's row while deciding, so one waits for the other |
| An event names a payment we don't know | Fail, so the provider sends it again later, and don't record the event as handled |

The payment's states only move forward: `created`, `pending`, then `succeeded` or `failed`, then `refunded`. An event that would move a payment backwards is old news.

Two other ways to handle order:

- **Order events by their creation time.** Pros: simple. Cons: providers don't promise it, and clocks tie and drift, as Chapter 22 showed.
- **Treat every event as a nudge, and ask the provider for the charge's current state.** Pros: always right, whatever order events come in. Cons: an API call per event, and the provider's rate limits apply. Stripe's documentation suggests retrieving missing objects through its API.

## Reconciliation: trust, but verify

Webhooks get lost. Bugs happen. A provider can make a mistake too. So once a day, compare three records of the same money: your ledger, the provider's settlement file, and the deposit in your bank. Checking data against an independent record is auditing, and it's how you find corruption before it does damage (Ref: DDIA: chapter 12 page 528-531).

The lab's `Reconcile` reads the provider's file, one line per settled charge or refund, and sorts each line:

| What the line shows | What it means | What `Reconcile` does |
| --- | --- | --- |
| A charge we have as succeeded, same amount | It matches | Counts it, and clears it from what the provider owes us |
| A charge we have as pending | Its webhook never came | Applies the success, then counts it as recovered |
| A refund we have as succeeded | Its webhook never came | Applies the refund, recovered |
| A different amount, a charge we have as failed, or a line settled in an earlier batch | Someone's wrong | Reports it as mismatched, and posts its money to a suspense account |
| A charge we have no payment for | Someone's wrong | Reports it as unknown, and posts its money to suspense |

Then it posts the payout as one transfer, under the key `settlement:` and the batch, so running it twice changes nothing. The bank gets the payout's full amount, because that's what arrived. Money it can't explain goes to `suspense:settlement`, never into a wallet and never out of sight, until a person looks. It also lists our succeeded charges that no file has paid yet, which usually means tomorrow's file, and after a few days means a problem.

The provider's file can recover a lost success, but not a lost failure: a failed charge is never settled. A payment stuck in `pending` for an hour needs a question to the provider's API. The lab's simulation prints how many are stuck.

## What the lab builds

`labs/ch34-ledger/` is a Go module, `ledger`, with pgx. `ledger.go` is complete: the schema, accounts, `Balance`, `Check`, and the request hash. `provider.go` is a complete fake provider: `Charge`, which can lose its answer; `Succeed`, `Fail` and `Refund`, which return the events for the tests to deliver in any order; and `Settle`, which writes the settlement file. You write `Post` in `post.go`; `StartTopUp`, `HandleWebhook`, `creditTopUp` and `debitRefund` in `payments.go`; and `Reconcile` in `reconcile.go`. `cmd/simulate` is complete: it runs a day of top-ups, transfers and refunds with webhooks lost, repeated and shuffled, then reconciles and checks the books.

## Read alongside

**Core, this week:**

- **DDIA** chapter 12, "Exactly-once execution of an operation", "Duplicate suppression" and "Operation identifiers", page 516-519. Chapter 11, "Advantages of immutable events", page 460-461.
- **AlgoMaster** System Design Interviews: [Design Payment System](https://algomaster.io/learn/system-design-interviews/design-payment-system) and [Design Digital Wallet Service](https://algomaster.io/learn/system-design-interviews/design-digital-wallet).
- **Jordan has no life** (YouTube): [29: Amazon Payment Gateway](https://www.youtube.com/watch?v=rT4sS4l51PY).
- **Free:** Modern Treasury's [Accounting for Developers, Part I](https://www.moderntreasury.com/journal/accounting-for-developers-part-i). Stripe's [Idempotent requests](https://docs.stripe.com/api/idempotent_requests) and [Receive Stripe events in your webhook endpoint](https://docs.stripe.com/webhooks), on duplicate and out-of-order events.

**Go deeper:**

- **DDIA** chapter 12, "Multi-partition request processing", page 522-523, and "Trust, but Verify", page 528-533.
- **AlgoMaster** API Design: [Idempotency Keys](https://algomaster.io/learn/api-design/idempotency-keys), [Webhooks](https://algomaster.io/learn/api-design/webhooks) and [Webhook Operations](https://algomaster.io/learn/api-design/webhook-operations). System Design Interviews: [Design Stock Exchange](https://algomaster.io/learn/system-design-interviews/design-stock-exchange). Low Level Design: [Design a Payment Gateway](https://algomaster.io/learn/low-level-design/design-payment-gateway) and [Design Stock Brokerage System](https://algomaster.io/learn/low-level-design/design-online-stock-exchange).
- **Jordan has no life:** [26: Robinhood Stock Trading Platform](https://www.youtube.com/watch?v=SAa6xFyATcw) and [27: High Throughput Stock Exchange](https://www.youtube.com/watch?v=dGYfpO3WJ1o).
- **Free:** TigerBeetle's [Financial Accounting](https://docs.tigerbeetle.com/coding/financial-accounting/). Square's [Books, an immutable double-entry accounting database service](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/). Stripe's [Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency) and its [Payout reconciliation report](https://docs.stripe.com/reports/payout-reconciliation).

## Lab

The lab is a Go module in `labs/ch34-ledger/`, with pgx. It needs the Postgres from Chapter 4. Its tests make their own database from `TEST_DATABASE_URL` (named after it, plus `_ch34`), and drop and create the tables before each test, with house accounts, a `cash` account that funds wallets in tests, wallets for alice, bob and carol, and a euro wallet for dana:

```bash
cd labs/ch34-ledger
TEST_DATABASE_URL=postgres://localhost/notes_test go test ./...
```

The starter has these files:

- `post.go`: `Post`, which you write
- `payments.go`: `StartTopUp`, `HandleWebhook`, `creditTopUp` and `debitRefund`, which you write; `Payment`, `Charger` and `paymentByKey`, complete
- `reconcile.go`: `Reconcile`, which you write; the `Report` type, complete
- `ledger.go`, `provider.go` and `schema.sql`, complete
- `cmd/simulate/main.go`, complete
- `helpers_test.go` and `ledger_test.go`: 15 tests, 1 to 4 per step

At the start, all 15 fail. Run them with `-race` too.

### Step 1: double entry

Write `Post` in `post.go`, without the replay for now:

```go
// Post writes a transfer: its postings, and each account's new balance, in one transaction. The
// postings must sum to zero, and no account may end up overdrawn if it can't be. Posting a key
// again with the same postings, in any order, returns the first transfer with Replayed set and
// writes nothing; with different postings, it returns ErrKeyReused. A transfer that fails leaves
// no trace, so its key can be used again.
//
// TODO (Step 1): check the postings, insert the transfer with its key and requestHash, change
// each account's balance in account id order (calling testHook("updated") after each), and
// insert the postings. Turn a violation of the no_overdraft constraint into ErrInsufficientFunds.
//
// TODO (Step 2): when the key is already there, return the first transfer, or ErrKeyReused.
func Post(ctx context.Context, db Beginner, key string, postings []Posting) (Transfer, error) {
	return Transfer{}, errNotWritten
}
```

```bash
go test -run 'TestPost(MovesMoney|RejectsBadTransfers|InsufficientFunds|NoDeadlock)' ./...
```

`TestPostNoDeadlock` pauses two transfers in opposite directions after each changes its first balance. In the wrong order, they deadlock every time.

<details><summary>Hint 1: the order of the work</summary>

Check the postings in Go first: a key, at least two postings, none zero, and a sum of zero. Then, in one transaction (`pgx.BeginFunc`): insert the transfer with `requestHash(postings)`; check that every account exists and that they share one currency; add each account's net change to its balance, in sorted id order; and insert the postings.

</details>

<details><summary>Hint 2: insufficient funds</summary>

The schema's `no_overdraft` constraint refuses the `UPDATE`. Look for it in the error, and return `ErrInsufficientFunds`:

```go
var pgErr *pgconn.PgError
if errors.As(err, &pgErr) && pgErr.ConstraintName == "no_overdraft" {
	return fmt.Errorf("%w: %s", ErrInsufficientFunds, id)
}
```

Returning an error from the function you pass to `pgx.BeginFunc` rolls the whole transaction back, key and all.

</details>

### Step 2: safe to retry

Give `Post` its replay: when the key is already in `transfers`, return that transfer, or `ErrKeyReused`.

```bash
go test -run 'TestPost(Replay|KeyReused|SameKeyAtOnce)' ./...
```

<details><summary>Hint 1: claim the key first</summary>

Make the transfer's `INSERT` the first statement, with `ON CONFLICT (key) DO NOTHING RETURNING id`. No row back means the key exists: read its id and `request_hash`, compare the hash, and return the stored postings with `postingsOf`. Twenty copies at once take turns at that `INSERT`: each waits for the one before to commit, then finds its row.

</details>

### Step 3: start a top-up

Write `StartTopUp` in `payments.go`:

```go
// StartTopUp records a top-up under our key, then asks the provider to charge the card, with the
// same key. Calling it again with the key, after a timeout or a crash, charges the card once. The
// money moves only when the provider's webhook says the charge succeeded.
//
// TODO (Step 3).
func StartTopUp(ctx context.Context, db *pgxpool.Pool, provider Charger, wallet string, amount int64, key string) (Payment, error) {
	return Payment{}, errNotWritten
}
```

```bash
go test -run TestStartTopUpOnce ./...
```

The test loses the provider's answer once: the provider made the charge, and the retry must find it, not make a second.

<details><summary>Hint 1: the order of the work</summary>

Insert the payment with `ON CONFLICT (key) DO NOTHING`, and read it back with `paymentByKey`. A different wallet or amount means `ErrKeyReused`. If it has a charge id, return it. Otherwise call `provider.Charge` with the same key, and on success record the charge id. Set the status to `pending` only if it's still `created`: a webhook may already have moved it on.

</details>

### Step 4: webhooks

Write `HandleWebhook`, `creditTopUp` and `debitRefund`:

```go
// HandleWebhook applies one event from the provider, once, in one transaction. Events can come
// late, twice, or out of order: a repeat changes nothing, and an event that's older than the
// payment's state is ignored. A refund that arrives before the success applies both.
//
// TODO (Step 4).
func HandleWebhook(ctx context.Context, db *pgxpool.Pool, ev Event) error {
	return errNotWritten
}
```

```bash
go test -run 'TestWebhook' ./...
```

`creditTopUp` and `debitRefund` are one `Post` each, with the postings from the lesson's table, under the keys `payment:<id>:topup` and `payment:<id>:refund`. Pass the transaction you're in as `Post`'s first argument: pgx makes it a savepoint inside yours.

<details><summary>Hint 1: one transaction, in this order</summary>

Insert the event's id into `webhook_events` with `ON CONFLICT DO NOTHING`; if that inserted nothing, return. Read the payment by `ev.Reference` with `FOR UPDATE`. Then decide from its state and the event's type, post what's needed, and save the new state with the charge id. An error anywhere rolls back the event's row too, so a retry tries again.

</details>

### Step 5: reconcile

Write `Reconcile` in `reconcile.go`, as the lesson's table describes.

```bash
go test -run 'TestReconcile|TestEverythingTogether' ./...
```

<details><summary>Hint 1: one line at a time</summary>

For each line: find the payment by charge id, with `FOR UPDATE`. No payment: unknown. A gross that isn't the amount (minus it, for a refund), or a payment that failed: mismatched. Otherwise insert the line into `settlement_lines`; if the charge and type are already there for another batch, mismatched. Then apply a missed success or refund with `creditTopUp` and `debitRefund`. Add each line's net and fee to the totals, and its gross to the provider's or to suspense.

</details>

### Step 6: a day of chaos

Run the simulation against a database it may empty:

```bash
DATABASE_URL=postgres://localhost/ledger_sim go run ./cmd/simulate
```

It creates the database if it's missing. In the reference's three runs (seeds 1 to 3), the provider lost about 1 answer in 11 for the 500 top-ups. Between 13 and 23 webhooks never arrived, and about a fifth of the rest came twice, in a shuffled order. The 2,000 transfers, a tenth of them sent twice, ran at 2,600 to 2,900 a second on 20 connections, and 65 to 96 were refused for insufficient funds (these vary from run to run). Reconciliation recovered every lost success and refund (16 to 19), left 0 to 5 payments pending whose failure was lost, and the books balanced: the provider owed nothing, and the bank plus the fees equaled what the wallets held. Try `-drop 0.3`, and more users and transfers.

## Break it

1. **Lock in posting order.** In `Post`, update the balances in the order of the postings instead of by account id. `TestPostNoDeadlock` fails with `two transfers between Alice and Bob in opposite directions: ERROR: deadlock detected (SQLSTATE 40P01). Change the balances in one order, such as by account id.`
2. **Hash the postings as they come.** In `requestHash`, in `ledger.go`, drop the `slices.Sort`. `TestPostReplay` fails with `the same transfer sent again: idempotency key reused with a different request`: a retry that listed the same postings in another order looked like a different request.
3. **Decide without the lock.** In `HandleWebhook`, read the payment without `FOR UPDATE`. `TestWebhookRepeatsAtOnce` fails with a message like `payment pair-1, whose success and refund arrived together, is succeeded, want refunded. Lock the payment while you decide.`: both events read `pending`, and the success saved its state last.
4. **Drop the suspense account.** In `Reconcile`, leave out the suspense posting. `TestReconcileMatches` fails with `postings don't sum to zero`: the bank got the whole payout, and the unexplained part had to go somewhere.

## Check

**1. Why does the lab keep money as whole cents in an `int64`, and what would floating point get wrong?**

<details><summary>Answer</summary>

Most decimal fractions, such as 0.1, have no exact binary form, so floating-point sums drift: ten payments of $0.10 add up to 0.9999999999999999. Totals stop matching, and a check such as "balance is at least the price" fails at the edges. Whole cents are exact in every language and fast to add. The rules move to two places: formatting, with each currency's number of decimal places, and division, where a written rule decides who gets the leftover cent.

</details>

**2. A client posts a transfer under a key, the response is lost, and it sends the same transfer again. What does `Post` do? And what if the first attempt had failed for insufficient funds, or the retry asked for a different amount?**

<details><summary>Answer</summary>

The retry's `INSERT` of the key finds it there, the hash of the sorted postings matches, and `Post` returns the first transfer with `Replayed` set, writing nothing. If the first attempt failed, its transaction rolled back, key and all, so the retry runs as new and succeeds if the money is there now. A different amount gives a different hash, and `ErrKeyReused`: the client reused a key for another request, which is a bug to surface, not a retry to absorb.

</details>

**3. A refund's webhook arrives before the success's. Walk through what `HandleWebhook` does with each.**

<details><summary>Answer</summary>

The refund event is new, so its id goes into `webhook_events`. The payment is `pending`, so the handler credits the top-up (the provider owes us, we owe the wallet), then debits the refund (the wallet gives it back), and marks the payment `refunded`: the wallet nets to zero, and both transfers stay on the record. When the success event arrives, its id is new too, but the payment is already past `succeeded`, so it changes nothing. The order didn't matter, because states only move forward.

</details>

**4. Why does `Post` change balances in account id order?**

<details><summary>Answer</summary>

An `UPDATE` locks the account's row until the transaction ends. If Alice pays Bob while Bob pays Alice, and each locks its payer first, the first holds Alice's row and waits for Bob's, while the second holds Bob's and waits for Alice's. Neither can go on, and Postgres aborts one with a deadlock error. With one order for everyone, both lock Alice's row first: the second waits for the first to commit, then runs.

</details>

**5. Reconciliation finds a settlement line for a charge you still have as pending, and another whose amount doesn't match yours. What does each mean, and where does the money go?**

<details><summary>Answer</summary>

The first means the success webhook was lost: the provider paid it out, so it succeeded, and `Reconcile` applies the success now (crediting the wallet) and clears it from what the provider owes. The second means someone's records are wrong, and the ledger can't tell whose. Its money arrived in the bank, so the bank gets it, but the matching credit goes to the suspense account, not to a wallet, until a person finds out why. Nothing is dropped, so the books still balance.

</details>

## Hard problems

**1. A wallet with holds** (the digital wallet drill). Add holds: `Hold(wallet, amount, key)` reserves money for a purchase that isn't final, `Capture(hold)` turns it into a payment, and `Void(hold)` releases it; a hold expires after an hour, as Chapter 33's seat holds do. A wallet then has a balance and an available balance. Done when a test shows two holds that together exceed the balance refused, a capture of less than the hold releasing the rest, and an expired hold freeing its money; compare with AlgoMaster's Design Digital Wallet Service.

<details><summary>Answer</summary>

Model a hold as a transfer to a per-wallet `holds:alice` account: available is the wallet's balance, and the hold moves money out of it at once, so the `no_overdraft` constraint still decides. A capture moves the captured amount from the hold account to the payee and the rest back to the wallet, in one transfer; a void or an expiry moves it all back. Every step has its own key, so retries are safe, and the hold account's balance is what's reserved.

</details>

**2. A hot account.** Measure it: run `cmd/simulate` with many more top-ups and transfers that each also pay a 1-cent fee to `fees:provider`, and compare transfers a second with and without the fee. Then split the fee account into 16 sub-accounts, chosen by a hash of the transfer's key. Done when your table shows the throughput before and after, and `Check` passes.

**3. Two currencies.** Let a wallet hold euros and dollars. An exchange is one transfer with four postings: the dollar wallet and an `fx:usd` account, and an `fx:eur` account and the euro wallet. Done when `Post` checks that the postings sum to zero in each currency, not across them, and a test converts $10 to euros at a rate with a rounding rule you document.

<details><summary>Answer</summary>

Group postings by their account's currency and require each group to sum to zero; the trigger needs the same change, joining postings to accounts. The `fx` accounts hold the exchange's position in each currency: their balances, valued at today's rate, are your gain or loss on currency. Round the converted amount once, by a written rule, and never convert back and forth inside one transfer.

</details>

**4. Chargebacks.** A cardholder disputes a top-up after spending the money: the provider takes the amount back, but the wallet is empty. Add a `charge.disputed` event, and post the shortfall to a `losses:disputes` expense account, with the wallet taking what it has. Done when a test disputes a spent top-up, the books balance, and the report shows the loss; your write-up says how you'd recover it.

<details><summary>Answer</summary>

The transfer has three postings: the wallet gives what it has, losses take the rest, and the provider account is credited the whole amount, because the provider took it back. Some systems let the wallet go negative instead, so the user's next top-up repays the debt first; that needs the wallet's `no_overdraft` relaxed for this one kind of transfer, which is why a separate losses account is usually simpler to audit.

</details>

**5. Design drill: a brokerage.** Design stock trading for an app like Robinhood: users buy and sell shares, orders go to an exchange, and trades settle a business day later. Done when your design shows the ledger: shares are just another currency, so a buy is cash out and shares in, each summing to zero. It also shows how an order's cash is held until it fills, what happens on a partial fill, and how you reconcile with the exchange's and the clearing firm's files. Compare with AlgoMaster's Design Stock Exchange and Jordan has no life's Robinhood and stock exchange videos.

<details><summary>Answer</summary>

Treat each stock as a currency, so a fill is two balanced pairs: the user's cash to the house's cash account, and the house's AAPL to the user's AAPL account. An order places a hold on cash (Hard problem 1) for its limit price; each partial fill captures part of it, and a cancel voids the rest. Until settlement, the house owes the clearing firm, which is another account. Reconciliation compares fills and positions with the exchange's and the clearing firm's reports daily, exactly as `Reconcile` does with the provider.

</details>

## Write-up

In `notes/ch34.md`, write three things. First, the lesson's four transfers drawn as two columns, debits and credits, in your own words, and what `Check` would catch if a bug dropped one posting. Second, what your Step 6 run printed, and what each line of its reconciliation means. Third, one place money or credits move in a product you know, and which of this chapter's tools it uses: keys, double entry, webhooks, reconciliation.

## At work

For a feature at work that moves money, credits, quotas or anything else counted:

1. Find whether a retry of the operation is safe, and what makes it so: a key, a unique constraint, or nothing.
2. Find whether the count is a single column or a history of changes, and how a wrong value would be noticed and corrected.
3. Find whether anything compares it with an independent record, as reconciliation does.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a way to lose or double money, report it through your team's usual channel, never in this public repo.
