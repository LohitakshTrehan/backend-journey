# 34 · Payments and ledgers: double entry, retries and reconciliation

Money must never be made, lost or moved twice: every cent that leaves one account lands in another, and a retry, a late webhook or a lost answer changes nothing. You'll build a double-entry ledger in Go on Postgres, make its transfers safe to retry, take card top-ups through a fake provider whose webhooks arrive late, twice and out of order, and reconcile its settlement file against your books.

## You already know money's traps

You've seen `0.1 + 0.2` print `0.30000000000000004`, disabled a Pay button after one click, and shown "processing" until a payment page redirected back. Each of those has a server side.

| On the frontend | On the server |
| --- | --- |
| `0.1 + 0.2 === 0.30000000000000004` | Money kept in whole cents, as integers, never as floating point |
| `Intl.NumberFormat` turning 1250 cents, divided by 100, into "$12.50" | Store 1250, and format it only where someone reads it |
| Disabling Pay after the first click | An idempotency key stored with the transfer, so a retry finds the first one |
| A checkout redirect back to `?success=true` | Never trusting the redirect: the provider's webhook, or a question to its API, decides |
| A statement with a running balance | A ledger: postings that never change, and a balance that is their sum |
| A "processing" badge on a payment | A payment's states: created, pending, then succeeded or failed, then perhaps refunded |

## The path of a top-up

Alice adds $20 to her wallet with a card. Money moves in the real world over a day or two, and the ledger records each step only when it's sure:

1. The app records the top-up under a key, then asks the provider to charge the card with the same key. Nothing moves in the ledger yet.
2. Seconds later, or minutes, the provider's webhook, a request it sends to a URL of ours, says the charge succeeded. Now the ledger records that the provider owes us $20, and that we owe Alice $20.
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
- Cons: each currency has its own number of decimal places: 2 for the US dollar, 0 for the Japanese yen, 3 for the Kuwaiti dinar (ISO 4217). So keep the currency with the amount, and format it only for display, with that currency's number of places.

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

- Example: Alice pays Bob $5 as one transfer of two postings: one takes 500 cents from what we owe Alice, and one adds 500 to what we owe Bob. The next paragraphs show how the lab writes them as numbers.
- Pros: a transfer that doesn't balance is refused. The sum of every account's balance is always zero, so a check finds any bug that broke the rule. The postings are a full history.
- Cons: you must learn debits and credits, and every flow of money needs accounts on both sides, including the outside world.

Debits and credits are only the two sides of a transfer. The lab writes a debit as a positive amount and a credit as a negative one, as Square's Books does. Each account leans one way, its normal side, by what it records: an asset is something we own or are owed, a liability is something we owe, and an expense is money spent for good, such as a fee. A debit raises an account whose normal side is debit, and lowers one whose normal side is credit. A credit does the opposite. So when Alice pays $5, her wallet is debited: adding 500 to -2000 leaves -1500, and we owe her $5 less.

| Account | What it is | Normal side | A $20 top-up makes it |
| --- | --- | --- | --- |
| `provider:fake` | What the provider owes us: an asset | Debit | +2000: it owes us more |
| `wallet:alice` | What we owe Alice: a liability | Credit | -2000: we owe her more |
| `bank:operating` | Our money in the bank: an asset | Debit | unchanged until the payout |
| `fees:provider` | What the provider charged us: an expense | Debit | unchanged until the payout |

An account's balance in its normal direction is what people mean by its balance: Alice's wallet "has $20" because we owe her 2000 cents, stored as -2000. The lab's `Balance` returns 2000 for it, the balance in its normal direction. Here is a day in the lab, as transfers that each sum to zero:

| Event | Debits (+) | Credits (-) |
| --- | --- | --- |
| Alice's $20 top-up succeeds | `provider:fake` 2000 | `wallet:alice` 2000 |
| Bob's $5 top-up succeeds | `provider:fake` 500 | `wallet:bob` 500 |
| Alice pays Bob $5 | `wallet:alice` 500 | `wallet:bob` 500 |
| Bob's $5 top-up is refunded to his card | `wallet:bob` 500 | `provider:fake` 500 |
| The provider pays out both charges, less fees of 88 and 45 cents, and keeps back the refund | `bank:operating` 1867, `fees:provider` 133 | `provider:fake` 2000 |

At the end of the day the provider owes us nothing, Alice's wallet holds $15, and Bob's holds $5. The 1867 cents in the bank plus the 133 in fees make the 2000 the wallets hold.

The picture shows the same day as two bars: above, what we own, are owed or have spent; below, what we owe. Go through it with **Back** and **Next**. A transfer changes both bars by the same amount, or moves money within one.

![After every transfer, the two bars are equally long](../images/ch34-two-bars.png)

*[Click here to play with this interaction](../assets/ch34-two-bars/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#1f8c8f90-909b).*

Postings never change. A mistake is fixed with a new transfer that reverses it, and both stay on the record, as accountants have always done (Ref: DDIA: chapter 11 page 460-461). The lab's schema refuses an `UPDATE` or `DELETE` on postings with a trigger, and checks at each commit that every transfer sums to zero.

The lab keeps each account's balance as a column too, updated in the same transaction as its postings, so a balance is one read instead of a sum over every posting. That's a second copy of the truth, which `Check` compares with the sum of the postings. A `CHECK` constraint on the column refuses a wallet that would be overdrawn: the database says no, as Chapter 33's unique constraint did.

## Safe to retry

A client sends a transfer, the connection drops, and it doesn't know whether the transfer happened. If it sends it again and both run, Alice pays twice. A database transaction doesn't help: the retry is a new transaction, on a new connection (Ref: DDIA: chapter 12 page 516-518). The fix is an id for the operation, chosen by the client and carried all the way to the database, which records each id once. Chapter 10 did this for HTTP requests; the lab does it inside the ledger, so every caller gets it.

`Post` takes a key with every transfer:

- The first time, it inserts the key into `transfers` and writes the postings, all in one transaction.
- Again with the same postings, in any order, it returns the first transfer with `Replayed` set, and writes nothing. It compares a hash of the postings, sorted, so a reordered retry is still the same request.
- Again with different postings, it returns `ErrKeyReused`: a client bug, not a retry. Stripe answers this case with an error too, for the same reason.
- If the first attempt failed, such as for insufficient funds, its transaction rolled back, key and all, so a retry can succeed later. Stripe's v1 API differs here: once a request has started running, it saves the first answer, even an error, and returns it to every retry with that key. Its v2 API instead finishes the failed work on a retry, when it can.
- Twenty copies at once: the first inserts the key, and the unique index makes the other nineteen wait until it commits, then find it.

Give each client keys of its own. Two clients can both choose the key `1`, and the second would get an error, or the first one's transfer back. A client could even send `payment:7:topup`, the ledger's own key for crediting payment 7, and that top-up could then never be credited. So the server puts the sender in front, such as `user:7:<key>`, before it calls `Post`.

How long to keep keys is a choice. Stripe's v1 API removes them once they're at least 24 hours old. The lab keeps them forever, because they're also the transfer's name in its history.

## Two transfers, one deadlock

Alice pays Bob while Bob pays Alice. If each transfer updates its payer first, the first locks Alice's row and the second locks Bob's, then each waits for the row the other holds. Postgres notices after about a second and aborts one with `deadlock detected`. The fix is one order for every transfer: `Post` updates balances by account id, so both lock Alice's row first, and the second simply waits (Chapter 21 met deadlocks the same way).

A busier problem is the hot account. Every top-up and every refund changes `provider:fake`, so when top-ups come quickly, each one waits its turn for that row: Chapter 33's hot row again. A fee on every transfer would make a fees account hot the same way (Hard problem 2). Three ways out:

- **Split the account** into 16 sub-accounts, and post each transfer to one of them by its key. Pros: 16 times the room. Cons: a balance is now a sum of 16 rows.
- **Batch the hot side.** Post each transfer against one of several clearing accounts, accounts that money only passes through. Example: a top-up debits `clearing:3` instead of `provider:fake`, and once a second one transfer moves each clearing account's total into `provider:fake`. Pros: one update a second on the hot row, and every transfer still sums to zero. Cons: the hot account's balance lags by up to a second.
- **Derive the postings from a log.** Write each transfer request once, with an id, to a log such as Chapter 26's Kafka. Example: a consumer reads "Alice pays Bob $5" and writes two messages with that id: "take 500 from Alice" to the partition for Alice's account, and "give 500 to Bob" to the partition for Bob's. Each partition's consumer applies its messages in turn, and skips an id it has seen. No transaction spans both accounts, and nothing is applied twice (Ref: DDIA: chapter 12 page 522-524). Pros: it scales out. Cons: for a moment Alice has paid and Bob hasn't been. Nothing in this design refuses a payment Alice can't cover, either: a consumer for her partition must check her balance first, and let only good requests into the log.

## Payments through a provider

A card payment involves a party you don't control, so your app never knows the outcome when it asks. The lab's top-up follows a pattern that survives a crash at any step:

1. **Record the intent first**, under the client's key, as a payment in state `created`. If the app crashes after this, a retry finds the record.
2. **Ask the provider to charge, with the same key.** If the answer is lost, a retry with the key gets the same charge back instead of a second one. Send the key as the charge's reference too: a string of ours that the provider keeps, and repeats in every event and settlement line about that charge. Record the charge id, and move the payment to `pending`.
3. **Let the webhook decide.** The provider calls back when the charge succeeds or fails. Only then does money move in the ledger.

Webhooks are messages over the internet, with all of Chapter 26's troubles. Stripe's documentation says so plainly: an endpoint may receive the same event more than once, events aren't delivered in the order they were created, and an event's creation time shouldn't be used to order them. Each problem has a fix:

| What happens | What the lab does |
| --- | --- |
| The same event arrives twice | Record each event id in `webhook_events`; a second delivery finds it and does nothing |
| Two events say the same thing | The payment's state has moved on, so the second changes nothing; the ledger key `payment:<id>:topup` would replay the first credit anyway, writing nothing |
| The refund arrives before the success | Apply both: credit the top-up, then reverse it, and mark the payment refunded; the late success is then older than the state, and ignored |
| A success arrives before we recorded the charge id | Find the payment by our key, which the event carries as its reference, and record the event's charge id on it |
| A success and a refund arrive at the same moment | Lock the payment's row while deciding, so one waits for the other |
| An event names a payment we don't know | Fail, so the provider sends it again later, and don't record the event as handled |
| An event names our payment, but another charge, or another amount | Fail with `ErrEventMismatch`, and record nothing, so it comes again until a person looks into it |

The payment's states only move forward: `created`, `pending`, then `succeeded` or `failed`, and from `succeeded` to `refunded`. An event that would move a payment backwards is old news, and so is a refund of a charge that failed: it moved no money, so there's nothing to give back.

The last row is about what our key doesn't prove. It names the payment, not the charge. If the provider once made a second charge under the same key, and then refunds that one, its refund must not take Alice's $20. The amount matters too. Stripe's `charge.refunded` also reports a refund of part of a charge, such as $5 of the $20, and taking back all $20 would be wrong. The lab refunds a payment whole or not at all. To post partial refunds, keep how much of each payment has been refunded so far, and debit only what each event adds to it. The payment is `refunded` once that reaches its amount.

In the picture, the refund has just arrived, before the success. Try to break it: press **Deliver: succeeded** now, press either button twice, or press **Start over** and try another order. Two records protect the payment: the event ids seen, and its state.

![In either order, and however often they arrive, the two events end the same way](../images/ch34-webhook-order.png)

*[Click here to play with this interaction](../assets/ch34-webhook-order/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#1f8c8f90-909b).*

A refund can also come for money the user has already spent: Alice tops up $20, pays it all to Bob, then the provider refunds her card. The refund's `Post` breaks the wallet's `no_overdraft` constraint, so `HandleWebhook` fails, and the provider sends the event again and again until it gives up. A real system avoids most of these by starting refunds itself, only for money the wallet still holds, and holding that money first (Hard problem 1). A refund it didn't start, such as a chargeback, when the cardholder disputes the charge with their bank, goes to a person, or to a losses account (Hard problem 4).

Before trusting a webhook at all, check that it came from the provider: anyone who can reach the endpoint could post a made-up success. Stripe signs every delivery with a secret only it and you know. The signature is an [HMAC](https://developer.mozilla.org/en-US/docs/Glossary/HMAC) (hash-based message authentication code): a hash of the message computed with that secret, so nobody without the secret can make one. Stripe computes it over a timestamp and the raw request body, and sends both the timestamp and the hash in its `Stripe-Signature` header. Compute it again before anything else, from the bytes as they arrived: parsing the JSON and writing it out again can change them, and then the hashes differ. Refuse an old timestamp too (Stripe's libraries allow five minutes), so someone who copies a request can't send it again later. Stripe also asks endpoints to answer 2xx quickly and to do the work from a queue: store the event in an inbox table, answer, then apply it in a worker. An inbox is Chapter 26's outbox turned around: events received, and not yet handled. The lab calls `HandleWebhook` directly, with no HTTP in between, so there's no signature to check, and it applies each event in one transaction.

Two other ways to handle order:

- **Order events by their creation time.** Example: apply an event only if its `Created` is later than that of the last event applied to the payment. Pros: simple. Cons: providers don't promise it, and clocks tie and drift, as Chapter 22 showed.
- **Treat every event as a nudge, and ask the provider for the charge's current state.** Example: on any event, fetch the charge from the provider's API, and set the payment to the status it returns. Pros: always right, whatever order events come in, and a forged event can't move money, because the answer comes from the provider. Cons: an API call per event, and the provider's rate limits apply. Stripe's documentation suggests retrieving missing objects through its API.

## Reconciliation: trust, but verify

Webhooks get lost. Bugs happen. A provider can make a mistake too. So once a day, compare three records of the same money: your ledger, the provider's settlement file, and the deposit in your bank. Checking data against an independent record is auditing, and it's how you find corruption before it does damage (Ref: DDIA: chapter 12 page 528-531). The lab compares the first two, and takes the file's word for the third. In production, also check that the payout on your bank statement equals the file's total.

The lab's `Reconcile` reads the provider's file, one line per settled charge or refund. A line has the charge's id, our key as its reference, and three amounts. Gross is the whole charge, fee is what the provider keeps, and net is gross minus fee, which is what reaches the bank. Alice's $20 top-up is one line: gross 2000, fee 88, net 1912. A refund's line has gross -2000, no fee and net -2000. The payout is the sum of every line's net. Money that `Reconcile` can't match goes to a suspense account, `suspense:settlement`: a place for money that has arrived without a known reason, until a person finds one. It sorts each line:

| What the line shows | What it means | What `Reconcile` does |
| --- | --- | --- |
| A charge we have as succeeded or refunded, or a refund we have as refunded, same amount | It matches | Counts it, and clears it from what the provider owes us |
| A charge we have as pending | Its webhook never came | Applies the success, then counts it as recovered |
| A charge whose id we never recorded | The provider's answer and its webhook were both lost | Finds the payment by our key, the line's reference, records the charge id, and applies the success: recovered |
| A refund of a charge we have as succeeded | Its webhook never came | Applies the refund, recovered |
| A refund the wallet can no longer cover | The user spent the money first | Reports it as blocked, posts its money to suspense, and reconciles the rest of the file |
| A different amount, a charge we have as failed, a line repeated in the file, or a line settled in an earlier batch | Someone's wrong | Reports it as mismatched, and posts its money to a suspense account |
| A charge we have no payment for, by charge id or by key | Someone's wrong | Reports it as unknown, and posts its money to suspense |

Reconciliation runs while webhooks and transfers keep arriving, so it takes its locks in the order they do. First it locks every payment the file names, in id order, as a webhook locks its payment before any account. Otherwise a webhook that holds one payment and waits for `provider:fake` deadlocks with a reconciliation that holds `provider:fake` and waits for that payment. Then it locks every account the file may change, in id order, as `Post` does. Those are the wallets of those payments, and the four house accounts, meaning our own: `bank:operating`, `fees:provider`, `provider:fake` and `suspense:settlement`. Otherwise a reconciliation that has just credited Bob's lost top-up holds his wallet and waits for Alice's, while a transfer from Alice to Bob holds hers and waits for his. Each `Post` inside the reconciliation then asks only for locks it already holds.

In the picture, payment 1 is a top-up of Alice's and payment 2 is one of Bob's. Read each row from the left: the first three ask for their locks in one order. The red one goes back, and that's the deadlock.

![Everyone takes locks from left to right, so nobody waits in a circle](../images/ch34-lock-order.png)

A refund the wallet can't cover fails only its own `Post`, which pgx runs in a savepoint: a mark inside the reconciliation's transaction. When that `Post` fails, Postgres rolls back to the mark, undoing only that transfer, and the reconciliation goes on. Without the savepoint, one failed statement would abort the whole transaction. The line is reported as blocked and stays recorded as settled in this batch, because the provider did take that money back, and the rest of the file still posts.

`settlement_lines` also remembers that the line was blocked. Run the same file again, and the line is blocked again, even if the wallet has the money by now. Otherwise the second run would take the refund from the wallet, and its payout would differ from the one already posted. The refund's webhook may still get through later, once the wallet can cover it. The wallet has then paid, but this file already moved the refund to suspense. So `provider:fake` and `suspense:settlement` are each wrong by the refund, in opposite directions, until a person posts a transfer between them.

Then it posts the payout as one transfer, under the key `settlement:` and the batch, so running it twice changes nothing. Two runs at once are safe too: the second waits for the first's locks on the payments, then finds the work done. The bank gets the payout's full amount, because that's what arrived. Money it can't explain goes to `suspense:settlement`, never into a wallet and never out of sight, until a person looks. It also lists, oldest first, our succeeded and refunded charges that no file has paid yet, which usually means tomorrow's file, and after a few days means a problem.

All of this is one transaction, and it holds its locks until it commits. `provider:fake` is one of them, so every top-up's webhook waits for the whole file. When every line matches, that's short: a file of 10,000 lines took about a second on the 4-core sandbox, which other work shared. Lost webhooks cost far more, because each one adds a transfer. A file of 1,000 lost successes took 2.6 to 2.8 seconds, and one of 2,000 took 8.3 to 10.

The cause is one row changed many times in one transaction. Until the transaction ends, Postgres keeps every version of `provider:fake`'s row, and each new transfer reads its way past them all. In SQL alone, a loop that read one account, changed it and added a posting, 4,000 times, took 32 seconds in one transaction. With a commit after each, it took less than a second. So a real job first recovers the lost webhooks, one transaction each, as a webhook would. Then it matches the file and posts the payout.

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

- **DDIA** chapter 12, "Multi-partition request processing", page 522-524, and "Trust, but Verify", page 528-533.
- **AlgoMaster** API Design: [Idempotency Keys](https://algomaster.io/learn/api-design/idempotency-keys), [Webhooks](https://algomaster.io/learn/api-design/webhooks) and [Webhook Operations](https://algomaster.io/learn/api-design/webhook-operations). System Design Interviews: [Design Stock Exchange](https://algomaster.io/learn/system-design-interviews/design-stock-exchange). Low Level Design: [Design a Payment Gateway](https://algomaster.io/learn/low-level-design/design-payment-gateway) and [Design Stock Brokerage System](https://algomaster.io/learn/low-level-design/design-online-stock-exchange).
- **Jordan has no life:** [26: Robinhood Stock Trading Platform](https://www.youtube.com/watch?v=SAa6xFyATcw) and [27: High Throughput Stock Exchange](https://www.youtube.com/watch?v=dGYfpO3WJ1o).
- **Free:** TigerBeetle's [Financial Accounting](https://docs.tigerbeetle.com/coding/financial-accounting/). Square's [Books, an immutable double-entry accounting database service](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/). Stripe's [Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency) and its [Payout reconciliation report](https://docs.stripe.com/reports/payout-reconciliation).

## Lab

The lab is a Go module in `labs/ch34-ledger/`, with pgx. It needs the Postgres from Chapter 4. Its tests make their own database from `TEST_DATABASE_URL` (named after it, plus `_ch34`), and drop and create the tables before each test. Each test starts with the house accounts, a `cash` account that funds wallets in tests, wallets for alice, bob and carol, and a euro wallet for dana:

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
- `helpers_test.go` and `ledger_test.go`: 17 tests, 1 to 5 per step

At the start, all 17 fail. Run them with `-race` too.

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
// insert the postings as they were sent. Turn a violation of the no_overdraft constraint into
// ErrInsufficientFunds. Go's integers wrap around, so amounts too big to add up in an int64 could
// seem to sum to zero: refuse them.
//
// TODO (Step 2): when the key is already there, return the first transfer, or ErrKeyReused.
func Post(ctx context.Context, db Beginner, key string, postings []Posting) (Transfer, error) {
	return Transfer{}, errNotWritten
}
```

```bash
go test -run 'TestPost(MovesMoney|RejectsBadTransfers|InsufficientFunds|NoDeadlock)' ./...
```

`Post`'s `db` is a `Beginner`: anything that can begin a transaction, so a pool here, and in Step 4 a transaction you already have.

`TestPostNoDeadlock` pauses two transfers in opposite directions after each changes its first balance. In the wrong order, they deadlock every time. It also checks that `testHook("updated")` runs after each change, and gives the 300 transfers that follow 10 seconds. `TestPostRejectsBadTransfers` sends amounts too big to add up in an `int64`. Go's integers wrap around, so such a sum can come out as zero, and the transfer must still be refused. `TestPostInsufficientFunds` sends 60 payments of 30 at once from a wallet holding 1,000: 33 go through, and every other one must come back as `ErrInsufficientFunds`. A check in Go that reads the balance without locking its row lets two transfers both see enough money. Either let the constraint decide, as the lab does, or lock the rows with `FOR UPDATE`, in id order, before you read them, as Chapter 33's `BuyLocked` locks the show's row.

<details><summary>Hint 1: the order of the work</summary>

Check the postings in Go first: a key, at least two postings, none zero, and a sum of zero. Add up the debits and the credits apart: a sum of positive numbers that gets too big for an `int64` comes out negative, so you can see it. Then, in one transaction (`pgx.BeginFunc`): insert the transfer with `requestHash(postings)`; check that every account exists and that they share one currency; add each account's net change to its balance, in sorted id order; and insert the postings.

</details>

<details><summary>Hint 2: insufficient funds</summary>

The schema's `no_overdraft` constraint refuses the `UPDATE`. Look for it in the error, and return `ErrInsufficientFunds`:

```go
var pgErr *pgconn.PgError // err is the error from the UPDATE, and id is its account
if errors.As(err, &pgErr) && pgErr.ConstraintName == "no_overdraft" {
	return fmt.Errorf("%w: %s", ErrInsufficientFunds, id)
}
```

Returning an error from the function you pass to `pgx.BeginFunc` rolls the whole transaction back, key and all.

</details>

### Step 2: safe to retry

Give `Post` its replay: when the key is already in `transfers`, return that transfer, with its postings as they were first sent, or `ErrKeyReused`.

```bash
go test -run 'TestPost(Replay|KeyReused|SameKeyAtOnce)' ./...
```

<details><summary>Hint 1: claim the key first</summary>

Make the transfer's `INSERT` the first statement, with `ON CONFLICT (key) DO NOTHING RETURNING id`. No row back means the key exists: read its id and `request_hash`, compare the hash, and return the stored postings with `postingsOf`. Twenty copies at once all reach that `INSERT`: the first inserts the key, and the other nineteen wait for its transaction to commit, then find its row.

</details>

### Step 3: start a top-up

Write `StartTopUp` in `payments.go`:

```go
// StartTopUp records a top-up under our key, then asks the provider to charge the card, with the
// same key. Calling it again with the key, after a timeout or a crash, charges the card once. The
// money moves only when the provider's webhook says the charge succeeded. A top-up is refused before
// the card is charged if it has no key, if its account isn't a wallet (credit-normal, and never
// overdrawn, as CreateWallet makes them), or if the wallet isn't in the provider account's currency.
//
// TODO (Step 3): send the key as the charge's reference too. Hold no transaction open while the
// provider works.
func StartTopUp(ctx context.Context, db *pgxpool.Pool, provider Charger, wallet string, amount int64, key string) (Payment, error) {
	return Payment{}, errNotWritten
}
```

```bash
go test -run TestStartTopUpOnce ./...
```

The test loses the provider's answer once: the provider made the charge, and the retry must find it, not make a second. It also sends ten copies of a new top-up at once, as a double-click would, and expects one payment and one charge. A call for a payment that already has a charge id must not ask the provider again: a real provider forgets keys after a while (Stripe's v1 API after 24 hours), and then a late retry would charge the card twice. Pass the key as `Charge`'s `reference` as well: Step 4's webhooks find the payment by it.

Before you charge the card, check that there's a key, that the account exists and is a wallet, and that it's in the same currency as `provider:fake`. A top-up of one of our own accounts, such as `bank:operating`, would charge the customer and credit nobody's wallet. Every transfer would still sum to zero, so `Check` would find nothing. The ledger can't credit dollars to a wallet in euros, so its webhook would fail every time, with the card already charged. And hold no transaction open during the call to the provider. The test counts the database connections in use meanwhile: a provider that takes ten seconds would keep one from everyone else for ten seconds.

<details><summary>Hint 1: the order of the work</summary>

Check the key, that the account is a wallet, and its currency. Insert the payment with `ON CONFLICT (key) DO NOTHING`, and read it back with `paymentByKey`. A different wallet or amount means `ErrKeyReused`. If it has a charge id, return it. Otherwise call `provider.Charge` with the same key, and on success record the charge id. Set the status to `pending` only if it's still `created`: a webhook may already have moved it on.

</details>

### Step 4: webhooks

Write `HandleWebhook`, `creditTopUp` and `debitRefund`:

```go
// HandleWebhook applies one event from the provider, once, in one transaction. Events can come
// late, twice, or out of order: a repeat changes nothing, and an event that's older than the
// payment's state is ignored. A refund that arrives before the success applies both. An event for
// another charge than the payment's, or for another amount, returns ErrEventMismatch and records
// nothing, so the provider sends it again, and a person can look into it.
//
// TODO (Step 4): compare ev.ChargeID with the payment's charge id, if it has one, and ev.Amount with
// its amount. An event of any other type changes nothing, and is no error.
func HandleWebhook(ctx context.Context, db *pgxpool.Pool, ev Event) error {
	return errNotWritten
}
```

```bash
go test -run 'TestWebhook' ./...
```

`creditTopUp` and `debitRefund` are one `Post` each, with the postings from the lesson's table, under the keys `payment:<id>:topup` and `payment:<id>:refund`. Pass the transaction you're in as `Post`'s `db` argument: pgx makes it a savepoint inside yours.

The tests also deliver a failure after a success, a refund of another charge, one of another amount, and an event of a type you don't handle. The last changes nothing and returns nil, because an error would make the provider send it again for days.

<details><summary>Hint 1: one transaction, in this order</summary>

Insert the event's id into `webhook_events` with `ON CONFLICT DO NOTHING`; if that inserted nothing, return. Read the payment by `ev.Reference` with `FOR UPDATE`. If it has a charge id and the event's is another, or the amounts differ, return `ErrEventMismatch`. Then decide from its state and the event's type, post what's needed, and save the new state, with the event's charge id if the payment has none yet. An error anywhere rolls back the event's row too, so a retry tries again.

</details>

### Step 5: reconcile

Write `Reconcile` in `reconcile.go`, as the lesson's table describes. `TestReconcileBesideWebhooks` runs `Reconcile` at the same time as three other operations, one after another: a webhook for a payment in the file, a transfer from Alice to Bob that already holds Alice's wallet, and a webhook for another of Bob's top-ups that already holds `provider:fake`. With the locks taken in the wrong order, one of the two fails with `deadlock detected` within about two seconds. Then a transfer pays Carol, whom the file doesn't name, and it mustn't wait for the file. Last, the test sorts account ids as English does, with `wallet:adam` before `wallet:Zed`, the other way around from Go. `TestReconcileMatches` also runs one file twice at once, two different files at once, and a file with no lines, which still reports what's unsettled.

```bash
go test -run 'TestReconcile|TestEverythingTogether' ./...
```

<details><summary>Hint 1: one line at a time</summary>

First lock every payment the file names, in id order, with `FOR UPDATE`: by charge id, or by key for a payment with no charge id yet. Then lock every account the file may change, the four house accounts and those payments' wallets, in the order `Post` uses: `ORDER BY id COLLATE "C"` compares bytes, as Go's `slices.Sort` does, whatever the database's language settings. `FOR NO KEY UPDATE`, the lock an `UPDATE` takes, is enough there, and lets new top-ups of those wallets go on. Find the payment by charge id, or else by the line's reference. No payment: unknown. A gross that isn't the amount (minus it, for a refund), a payment that failed, or a line already seen in this file: mismatched. Otherwise the line is this payment's: record the charge id if the payment had none, and insert the line into `settlement_lines`; if the charge and type are already there for another batch, mismatched. Then apply a missed success or refund with `creditTopUp` and `debitRefund`. If that fails with `ErrInsufficientFunds`, the line is blocked: `Post`'s savepoint has undone only its transfer, and the line stays recorded, so a later file that takes the same refund again is mismatched. Set `blocked` on it, and when you find a line of this batch with `blocked` set, block it again without trying. Return any other error: it means something is broken. Add each line's net and fee to the totals, and its gross to the provider's or to suspense.

</details>

### Step 6: a day of chaos

Run the simulation against a database it may empty:

```bash
DATABASE_URL=postgres://localhost/ledger_sim go run ./cmd/simulate
```

It creates the database if it's missing. The reference ran it four times for each of seeds 1 to 3. The provider lost about 1 answer in 11 for the 500 top-ups. Between 13 and 23 of the top-ups' webhooks never arrived, and up to 3 refunds' webhooks, while about a fifth of the rest came twice, in a shuffled order. The 2,000 transfers, a tenth of them sent twice, ran on 20 connections at about 3,600 a second on a 4-core machine with little else running, and 1,400 to 2,200 when other work loaded it. Between 65 and 105 were refused for insufficient funds; these vary from run to run, because the transfers run at once. Reconciliation recovered every lost success and refund (16 to 19), left 0 to 5 payments pending whose failure was lost, and the books balanced: the provider owed nothing, and the bank plus the fees equaled what the wallets held. Try `-drop 0.3`, which loses 30% of the webhooks instead of 5%, then more `-users` and `-transfers`.

## Break it

1. **Lock in posting order.** In `Post`, update the balances in the order of the postings instead of by account id. `TestPostNoDeadlock` fails with `two transfers between Alice and Bob in opposite directions: ERROR: deadlock detected (SQLSTATE 40P01). Change the balances in one order, such as by account id.`
2. **Hash the postings as they come.** In `requestHash`, in `ledger.go`, delete the `slices.Sort(lines)` line, and the `slices` import it leaves unused, which Go would refuse to build. `TestPostReplay` fails with `the same transfer sent again: idempotency key reused with a different request`: a retry that listed the same postings in another order looked like a different request.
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

The refund event is new, so its id goes into `webhook_events`. The payment is `pending`, so the handler first credits the top-up: the provider owes us, and we owe the wallet. Then it debits the refund, so the wallet gives the money back, and marks the payment `refunded`. The wallet nets to zero, and both transfers stay on the record. When the success event arrives, its id is new too, but the payment is already past `succeeded`, so it changes nothing. The order didn't matter, because states only move forward.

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

**1. A wallet with holds** (the digital wallet drill). Add holds: `Hold(wallet, amount, key)` reserves money for a purchase that isn't final, `Capture(hold)` turns it into a payment, and `Void(hold)` releases it; a hold expires after an hour (Chapter 33's seat holds expire too, after ten minutes). A wallet then has a balance and an available balance. Done when a test shows two holds that together exceed the balance refused, a capture of less than the hold releasing the rest, and an expired hold freeing its money; compare with AlgoMaster's Design Digital Wallet Service.

<details><summary>Answer</summary>

Model a hold as a transfer to a per-wallet `holds:alice` account: available is the wallet's balance, and the hold moves money out of it at once, so the `no_overdraft` constraint still decides. A capture moves the captured amount from the hold account to the payee and the rest back to the wallet, in one transfer; a void or an expiry moves it all back. Every step has its own key, so retries are safe, and the hold account's balance is what's reserved.

</details>

**2. A hot account.** Measure it: run `cmd/simulate` with many more top-ups and transfers that each also pay us a 1-cent fee, credited to a `revenue:fees` account (credit-normal: money we've earned), and compare transfers a second with and without the fee. Then split the revenue account into 16 sub-accounts, chosen by a hash of the transfer's key. Done when your table shows the throughput before and after, and `Check` passes.

**3. Two currencies.** Let a wallet hold euros and dollars. An exchange is one transfer with four postings: the dollar wallet and an `fx:usd` account, and an `fx:eur` account and the euro wallet. The two `fx` accounts (foreign exchange) are our own, one per currency. Done when `Post` checks that the postings sum to zero in each currency, not across them, and a test converts $10 to euros at a rate with a rounding rule you document.

<details><summary>Answer</summary>

Group postings by their account's currency and require each group to sum to zero; the trigger needs the same change, joining postings to accounts. The `fx` accounts record how much of each currency we've taken in or paid out, which is called our position. Their balances, valued at today's rate, are our gain or loss on currency. Round the converted amount once, by a written rule, and never convert back and forth inside one transfer.

</details>

**4. Chargebacks.** A cardholder disputes a top-up after spending the money: the provider takes the amount back, but the wallet is empty. Add a `charge.disputed` event, and post the shortfall to a `losses:disputes` expense account, with the wallet taking what it has. Done when a test disputes a spent top-up, the books balance, and the report shows the loss; your write-up says how you'd recover it.

<details><summary>Answer</summary>

The transfer has three postings: the wallet gives what it has, losses take the rest, and the provider account is credited the whole amount, because the provider took it back. Some systems let the wallet go negative instead, so the user's next top-up repays the debt first; that needs the wallet's `no_overdraft` relaxed for this one kind of transfer, which is why a separate losses account is usually simpler to audit.

</details>

**5. Design drill: a brokerage.** Design stock trading for an app like Robinhood: users buy and sell shares, orders go to an exchange, and trades settle a business day later. An order fills when the exchange matches it with someone on the other side, and a partial fill is part of an order, such as 40 of 100 shares. A trade settles when the shares and the money change hands. A clearing firm does that work for a broker: it holds the customers' cash and shares, and moves them when a trade settles. Done when your design shows the ledger: shares are just another currency, so a buy is cash out and shares in, each summing to zero. It also shows how an order's cash is held until it fills, what happens on a partial fill, and how you reconcile with the exchange's and the clearing firm's files. Compare with AlgoMaster's Design Stock Exchange and Jordan has no life's Robinhood and stock exchange videos.

<details><summary>Answer</summary>

Treat each stock as a currency, so a fill is two balanced pairs: the user's cash to the house's cash account, and the house's AAPL to the user's AAPL account. An order places a hold on cash (Hard problem 1) for its limit price, the most the user agreed to pay; each partial fill captures part of it, and a cancel voids the rest. Until settlement, the house owes the clearing firm, which is another account. Reconciliation compares fills and positions with the exchange's and the clearing firm's reports daily, exactly as `Reconcile` does with the provider.

</details>

## Write-up

In `notes/ch34.md`, write three things. First, the lesson's day of five transfers drawn as two columns, debits and credits, in your own words, and what `Check` would catch if a bug dropped one posting. Second, what your Step 6 run printed, and what each line of its reconciliation means. Third, one place money or credits move in a product you know, and which of this chapter's tools it uses: keys, double entry, webhooks, reconciliation.

## At work

For a feature at work that moves money, credits, quotas or anything else counted:

1. Find whether a retry of the operation is safe, and what makes it so: a key, a unique constraint, or nothing.
2. Find whether the count is a single column or a history of changes, and how a wrong value would be noticed and corrected.
3. Find whether anything compares it with an independent record, as reconciliation does.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a way to lose or double money, report it through your team's usual channel, never in this repo.
