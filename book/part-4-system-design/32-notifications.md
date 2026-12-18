# 32 · Notifications: watches, retries and the dead-letter queue

A notification is a promise to tell someone about a change, through a provider you don't control, at a time they'll accept, once. You'll build a notifications service for the notes app that consumes its events, lets each user watch tags, and sends through fake email, SMS and push providers that fail on cue: with retries, deduplication, quiet hours and a dead-letter queue.

## You already know notifications

You've shown a toast when a save failed, asked for permission to show browser notifications, and handled a push in a service worker. The server's side of each is the subject of this chapter.

| On the frontend | On the server |
| --- | --- |
| A toast after an action, on the screen the user is looking at | A message that must find the user wherever they are: an inbox, a phone, a lock screen |
| `Notification.requestPermission()` | Each user's preferences: which channels, which addresses, which hours |
| A `push` event in a service worker | A push service (Apple's, Google's or the browser's) that delivers it to the device, when the device is reachable |
| Debouncing a button so one click sends one request | Deduplication, so one change sends one email however often the event arrives |
| Retrying a failed `fetch` with backoff (Chapter 28) | Retrying a provider that answered 503 or 429, and giving up for good after a few tries |
| An unsubscribe link at the bottom of an email | One-click unsubscribe (RFC 8058), which Gmail requires in bulk senders' marketing mail |

## The parts of a notification system

Every notification system has the same few parts, whatever it sends:

1. **A trigger:** something happened, such as a note tagged `urgent` changing.
2. **Matching:** who wants to hear about it, on which channels.
3. **Preferences:** which channels each person allows, where to reach them, and when not to disturb them.
4. **Delivery:** one message per person and channel, sent through a provider, retried when it fails.
5. **Giving up:** messages that can't be sent go somewhere a person can see them and send them again.

![An event becomes deliveries; the dispatcher sends, retries, or gives up](../images/ch32-pipeline.png)

In the lab, the trigger is Chapter 26's note events, read from the bus by a service of its own; matching, preferences and the queue of deliveries live in its own database; and a dispatcher sends what's due.

## Where a notification starts

Three places to decide that someone should be told:

- **In the request.** Example: the handler for `PATCH /notes/:id` calls the email provider before it answers. Pros: simple, and the message goes out at once. Cons: the user waits for the provider, a provider outage fails the user's save, and a retry of the request sends a second email. Every feature that notifies must also remember to call it.
- **A job per notification.** Example: the handler adds a job to Chapter 9's queue, and a worker sends the email. Pros: the request stays fast, and the worker retries. Cons: the app still decides who to notify, so every notifying feature changes the app; and a job added outside the save's transaction can be lost, or sent for a save that rolled back.
- **The app's events**, the lab's choice. Example: the notes app writes `note.updated` to its outbox in the save's own transaction (Chapter 26), and the notifications service reads it from the bus. Pros: the app knows nothing about notifications, an event exists exactly when its write committed, and a new kind of notification needs no change to the app. Cons: a little lag, and a service of its own to run, with its own database.

A message broker sits between the services, so the app never waits for the notifications service, and an event survives while the service is down (Ref: DDIA: chapter 11 page 441-444). The bus delivers at least once: an event whose handler fails, or whose ack is lost, comes again (Ref: DDIA: chapter 11 page 445-446). So everything the service does with an event must be safe to do twice.

## Who should hear about it

Three ways to decide who gets a notification:

- **Subscriptions stored per user**, the lab's choice. Example: a row `(user, tag, channels)` saying "email me when a note tagged `urgent` changes", read when each event arrives. Pros: flexible: any rule, checked against the event as it is. Cons: a lookup per event, and an event that matches millions of subscribers is Chapter 30's fan-out problem again.
- **Topics at the provider.** Example: every phone subscribed to the topic `scores-india` gets the push the server sends to that topic once. Pros: one request reaches every subscriber, and the provider does the fan-out. Cons: the rules must fit topics, and the provider decides how fast and in what order the messages go.
- **An audience computed at send time.** Example: "everyone who edited this document in the last week", queried when the event arrives. Pros: no subscription to keep up to date. Cons: the query runs on every event, and it can be expensive.

## Channels and their providers

You rarely send email, SMS or push yourself: you call a provider's API, and it does the delivery.

| Channel | Providers | How fast | Cost per message | Fails when |
| --- | --- | --- | --- | --- |
| Email | An email API, such as Amazon SES, or your own SMTP server | Seconds to minutes | Almost nothing | The address bounces, the mail is filtered as spam, the provider throttles you |
| SMS | An SMS gateway, such as Twilio | Seconds | Real money, more abroad | The number is wrong, the carrier blocks it, the provider rate-limits you |
| Push | Apple's APNs, Google's FCM, or Web Push for browsers | Seconds, when the device is online | Almost nothing | The device token has expired, the app was uninstalled, the device is offline |

Each provider fails in the same few ways, and the lab's fakes copy them:

- **503 or a network error:** nothing was sent; try again later.
- **429:** too many requests; try again, but not before the provider's `Retry-After`.
- **400:** the request is wrong, such as a bad phone number; trying again can never work.
- **A timeout:** no answer at all. The message may or may not have been sent, and you can't tell which.

## Sending once: timeouts, retries and idempotency keys

The timeout is the hard case. The dispatcher asked the email provider to send, and heard nothing for five seconds. If it doesn't retry, the email may be lost. If it retries, the email may arrive twice.

The way out is the same as Chapter 10's: an idempotency key. The lab's dispatcher sends every delivery with a key that names it, `eventId:userId:channel`, the same on every attempt. A provider that supports keys sends a message once per key, and answers a repeat with the first message's id. TCP drops duplicate packets only within one connection, so a retry over a new connection needs an id of its own that travels end to end (Ref: DDIA: chapter 12 page 517-519).

Not every provider takes a key. Four answers when one doesn't:

- **Retry anyway.** Example: a push sent twice. Pros: nothing is lost. Cons: duplicates, which for SMS cost money and annoy people.
- **Let the device merge them.** Example: Apple's `apns-collapse-id` header, or Firebase's collapsible messages, so a second push with the same id replaces the first on the screen. Pros: duplicates become invisible. Cons: only for push, and only for messages that can replace each other.
- **Don't retry after a timeout.** Example: mark an SMS whose send timed out as "maybe sent", and alert a person. Pros: never a duplicate. Cons: sometimes a lost message.
- **Ask the provider.** Example: look the message up by your reference before sending again, where the provider has a search. Pros: no guessing. Cons: another call, and not every provider allows it.

Between retries, the dispatcher waits as Chapter 28's `fetchWithRetry` does: exponential backoff with full jitter, and after a 429 at least the provider's `Retry-After`, plus jitter spread over as long again. After a set number of attempts, five by default, it stops.

## One message per event, user and channel

The bus can deliver an event twice, and one event can match two of a user's watches: a note tagged both `urgent` and `billing`. The user should still get one email. Four places to stop a duplicate:

- **A unique key in the database**, the lab's choice. Example: the deliveries table's primary key is `(event_id, user_id, channel)`, and an insert of a delivery that exists does nothing. Pros: exact, inside a transaction, and it never forgets. Cons: a row per notification forever, unless you delete old ones.
- **A key in Redis that expires.** Example: `SET dedupe:9001:ada:email 1 NX EX 86400` before sending; if it was already set, skip. Pros: fast, and it cleans itself up. Cons: a duplicate that arrives after the key expires gets through, and a Redis failover can lose keys.
- **The provider's idempotency key.** Example: the email API drops a second send with the same key. Pros: it also covers the timeout case. Cons: providers keep keys for a limited time (Stripe, for one, may remove them once they are 24 hours old), and not all take one.
- **The device.** Example: a collapse id on a push. Pros: no state on your side. Cons: push only.

The lab uses the first and the third together. The table's key stops a second delivery from being created; the provider's key stops one delivery from being sent twice.

Keeping the effect of an event once, however often it's processed, is idempotence: you can make an operation idempotent by recording the event's id with its effect (Ref: DDIA: chapter 11 page 478-479).

## When sending fails for good: the dead-letter queue

Some deliveries will never go out: a phone number that doesn't exist, an email provider down for a day. Retrying them forever wastes attempts and hides the problem. They go to a dead-letter queue: a place for messages that couldn't be delivered, where a person can look at them, fix the cause, and send them again (redrive).

- **A status in the deliveries table**, the lab's choice. Example: `status = 'dead'`, with the last error; `GET /dead-letters` lists them, and a redrive sets them back to `pending`. Pros: one table, easy to query and to redrive. Cons: dead rows sit among live ones, and only the dispatcher's partial index, `WHERE status = 'pending'`, keeps them out of its way.
- **A separate queue or topic.** Example: Amazon SQS moves a message to a dead-letter queue after it's been received a set number of times; Kafka setups use a dead-letter topic. Pros: the main queue stays clean, and the dead-letter queue can have its own alerts and retention. Cons: redriving moves messages between two systems.
- **Drop and log.** Example: write the failure to the logs and move on. Pros: nothing to build. Cons: nobody sees it until a user complains.

Whatever holds them, alert on them: a dead-letter queue that grows is a broken provider, a bad deploy, or a template bug.

## Preferences, quiet hours and time zones

Each user chooses their channels, addresses and quiet hours. Quiet hours depend on the user's local time, so store the user's time zone as a name such as `Asia/Kolkata` or `America/Los_Angeles`, not as an offset such as `+05:30`. A name knows when the clocks change; an offset is right for half the year in Los Angeles. The lab converts with `Intl.DateTimeFormat`, which knows every zone's rules.

What to do with a notification that arrives at 23:00 in the user's quiet hours from 22:00 to 07:00:

- **Hold it until they end**, the lab's choice. Example: the delivery is created due at 07:00 local time. Pros: nothing is lost. Cons: a burst of held messages goes out at 07:00, and some are stale by then.
- **Drop it.** Example: skip notifications during quiet hours. Pros: simple. Cons: the user never hears about the change.
- **Fold it into a digest.** Example: one email at 07:00 summing up everything held. Pros: one message instead of many. Cons: more to build (Hard problem 1).

Some notifications must ignore quiet hours: "a new device signed in to your account" can't wait until morning. That's Hard problem 2.

## Too many notifications

A user who watches a busy tag can get dozens of emails an hour, and providers cap how fast you can send. Three limits, each a Hard problem:

- **Per user: digests.** One message per hour or day that lists the changes, instead of one each.
- **Per kind: priorities.** Security alerts skip ahead of a backlog of everyday messages, and past quiet hours.
- **Per channel: rate limits.** An SMS provider that allows 10 messages a second needs every dispatcher to share one limit, such as Chapter 27's token bucket in Redis.

## What the lab builds

The service lives in `notes-app/notifications/`, next to Chapter 26's `history/`, with its own database. `store.mjs` holds watches, preferences, the notes it has seen and the deliveries, and leases due deliveries to a dispatcher. `providers.mjs` has the fake providers. `app.mjs` serves the API, and `server.mjs` runs the service. All of these are complete. In `dispatcher.mjs` you write `quietUntil`, `handleEvent` and `attempt`. `bus-memory.mjs`, in the app's folder, is a bus that lives in one process, for the tests. The chapter changes no existing file.

## Read alongside

**Core, this week:**

- **DDIA** chapter 11, "Messaging Systems", page 441-446, and "Idempotence", page 478-479. Chapter 12, "Duplicate suppression" and "Operation identifiers", page 517-519.
- **AlgoMaster** System Design Interviews: [Design a Scalable Notification Service](https://algomaster.io/learn/system-design-interviews/design-notification-service). System Design: [Dead Letter Queues](https://algomaster.io/learn/system-design/dead-letter-queues).
- **Jordan has no life** (YouTube): [Design a Notification Service (OneSignal)](https://www.youtube.com/watch?v=IScGMqojqKE).
- **Free:** Amazon's [Using dead-letter queues in Amazon SQS](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html).

**Go deeper:**

- **DDIA** chapter 12, "The End-to-End Argument for Databases", page 516-521.
- **AlgoMaster** System Design: [Delivery Semantics](https://algomaster.io/learn/system-design/delivery-semantics). System Design Interviews: [Preventing Duplicate Processing](https://algomaster.io/learn/system-design-interviews/deduplicating-data) and [Design Email Service (like Gmail)](https://algomaster.io/learn/system-design-interviews/design-email-service). API Design: [Idempotency Keys](https://algomaster.io/learn/api-design/idempotency-keys) and [Timeouts, Retries, and Exponential Backoff](https://algomaster.io/learn/api-design/timeouts-retries-and-exponential-backoff).
- **Free:** Apple's [Sending notification requests to APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns), on `apns-collapse-id`, and Firebase's [Non-collapsible and collapsible messages](https://firebase.google.com/docs/cloud-messaging/customize-messages/collapsible-message-types). RFC 8058, [Signaling One-Click Functionality for List Email Headers](https://www.rfc-editor.org/rfc/rfc8058), and Gmail's [Email sender guidelines](https://support.google.com/a/answer/81126). MDN's [Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API).

## Lab

The lab extends the notes app from Chapter 28. Add the starter from the repo root; it changes no existing file and needs no new packages:

```bash
cp -R starters/ch32/. notes-app/
cd notes-app
TEST_DATABASE_URL=postgres://localhost/notes_test node --test test/ch32.test.mjs
```

The tests make two databases from `TEST_DATABASE_URL`, one for the notes app and one for the service, named after it plus `_ch32` and `_ch32_notifications`. They use the in-memory bus, a clock they move by hand, and jitter fixed at half, so every wait is exact.

The starter adds these files:

- `notifications/dispatcher.mjs`: `quietUntil`, `handleEvent` and `attempt`, which you write; `localTime`, `render`, `runOnce`, `start`, `stop` and `consume`, complete
- `notifications/store.mjs`, `providers.mjs`, `app.mjs`, `server.mjs` and `schema.sql`, complete
- `bus-memory.mjs`, complete
- `test/ch32.test.mjs`: 14 tests
- `test/ch32-redis.test.mjs`: 1 test on the real Redis bus, which runs only with `REDIS_BUS_TESTS=1`

At the start, all 14 fail, and the app's 150 earlier tests still pass.

### Step 1: quiet hours

Write `quietUntil`:

```js
// When the user's quiet hours end, if `now` is inside them; null otherwise. quiet is { start, end,
// timeZone }, with start and end in minutes after local midnight, or null for none. The window
// includes start and excludes end, and wraps past midnight when start is after end (22:00 to 07:00).
// It counts minutes forward from now, so a clock change during the night moves the end by an hour.
export function quietUntil(now, quiet) {
  // TODO (Chapter 32):
  // 1. No quiet hours (quiet is null, or start equals end): return null.
  // 2. Take the local minutes and intoMinuteMs from localTime(now, quiet.timeZone).
  // 3. Decide whether minutes is inside the window: start <= minutes < end when start < end;
  //    when start > end the window wraps past midnight, so minutes >= start or minutes < end.
  //    Outside: return null.
  // 4. Inside: the end is (end - minutes + 1440) % 1440 minutes ahead, less intoMinuteMs. Return
  //    that moment as a Date.
  return null;
}
```

`localTime`, which it calls, is complete:

```js
export function localTime(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { minutes: get('hour') * 60 + get('minute'), intoMinuteMs: now.getUTCSeconds() * 1000 + now.getUTCMilliseconds() };
}
```

```bash
node --test --test-name-pattern quietUntil test/ch32.test.mjs
```

The test checks both edges of the window, a window that wraps past midnight, and three time zones. 17:00 UTC is 22:30 in India, so quiet hours from 22:00 to 07:00 there end at 01:30 UTC the next day.

<details><summary>Hint 1: the minutes left</summary>

`(end - minutes + 1440) % 1440` counts forward from now to the end, past midnight if it must: at 23:30 (1410) with the end at 07:00 (420), it's 450 minutes. Subtract how far you are into the current minute, so 06:59:30 gives 30 seconds, not a minute.

</details>

### Step 2: from an event to deliveries

Write `handleEvent`:

```js
  // Turns one note event into deliveries, and returns how many it added. Called for every event on
  // the bus, perhaps more than once for the same event.
  async function handleEvent(event) {
    // TODO (Chapter 32):
    // 1. const note = await store.rememberNote(event): the note's { title, tags }, for a delete too.
    //    No tags: return 0.
    // 2. The owner's watches on those tags (store.watchesFor(event.ownerId, note.tags)), and their
    //    preferences (store.preferencesOf). No watches or no preferences: return 0.
    // 3. The channels to use: every channel any matched watch names, that prefs.channels allows,
    //    and that recipientFor(prefs, channel) has an address for.
    // 4. notBefore: quietUntil(now(), prefs.quiet), or now() outside quiet hours. The words:
    //    render(event, note, the matched watches' tags).
    // 5. store.addDelivery({ eventId: event.id, userId: event.ownerId, channel, recipient, title,
    //    body, notBefore }) for each channel, in CHANNELS order. It returns false for a delivery
    //    that already exists. Return how many were new.
    return 0;
  }
```

```bash
node --test --test-name-pattern 'handleEvent|one notification|deleted note' test/ch32.test.mjs
```

The tests send events straight to `handleEvent`: a watched tag, a tag nobody watches, another user's note, channels turned off, an event that arrives twice, and a note with two watched tags.

<details><summary>Hint 1: why a delete needs rememberNote</summary>

A `note.deleted` event carries no note, so it has no tags to match. `rememberNote` keeps each note's last title and tags from earlier events, and returns them for a delete.

</details>

### Step 3: sending, retrying and giving up

Write `attempt`:

```js
  // Sends one leased delivery, and records the outcome: 'sent', 'retry' or 'dead'.
  async function attempt(delivery) {
    // TODO (Chapter 32): this is attempt number delivery.attempts + 1.
    // 1. Send with providers[delivery.channel].send({ to: delivery.recipient, title, body,
    //    idempotencyKey, signal }). The key names the delivery, `${eventId}:${userId}:${channel}`,
    //    and stays the same on every attempt. The signal is AbortSignal.timeout(timeoutMs).
    // 2. Sent: store.markSent(delivery, { attempts, providerId: the provider's id, at: now() }),
    //    and return 'sent'.
    // 3. It threw: if err.retryable === false, or this was attempt maxAttempts, store.markDead(
    //    delivery, { attempts, error: err.message }) and return 'dead'.
    // 4. Otherwise wait as Chapter 28's fetchWithRetry does: asked = err.retryAfterMs ?? 0, and
    //    wait = asked + backoffDelay(attempts - 1, { ...backoff, random, atLeastMs: asked }).
    //    store.scheduleRetry(delivery, { attempts, error: err.message, at: now() + wait, as a
    //    Date }), and return 'retry'.
    throw new Error('TODO: attempt');
  }
```

`runOnce` leases the due deliveries and attempts them all at once. The lease is one query, complete in `store.mjs`: `FOR UPDATE SKIP LOCKED` lets two dispatchers lease at the same moment without taking the same rows, as Chapter 9's worker did with Redis:

```js
    // Leases up to limit pending deliveries that are due at `now`: each is skipped by every other
    // dispatcher until leaseMs from now. A dispatcher that dies mid-send loses its lease, and
    // another tries again then.
    async claimDue(now, { limit = 50, leaseMs = 30_000 } = {}) {
      const { rows } = await pool.query(
        `UPDATE deliveries SET leased_until = $1::timestamptz + make_interval(secs => $3::float8 / 1000)
         WHERE (event_id, user_id, channel) IN (
           SELECT event_id, user_id, channel FROM deliveries
           WHERE status = 'pending' AND next_attempt_at <= $1 AND (leased_until IS NULL OR leased_until <= $1)
           ORDER BY next_attempt_at LIMIT $2 FOR UPDATE SKIP LOCKED)
         RETURNING *`,
        [now, limit, leaseMs],
      );
      return rows.map(toDelivery);
    },
```

```bash
node --test test/ch32.test.mjs
```

The tests script the fake providers: two failures then success, a 429 asking for 30 seconds, a send that never answers, a number that's always rejected, and two dispatchers running at once.

<details><summary>Hint 1: the timeout</summary>

`AbortSignal.timeout(timeoutMs)` makes a signal that aborts by itself. Pass it to `send`: the fake provider's `timeout` outcome waits until the signal aborts, then throws its reason, so without the signal the send never returns.

</details>

<details><summary>Hint 2: which attempt is this?</summary>

`delivery.attempts` counts the attempts made before this one. This one is `attempts = delivery.attempts + 1`, and its backoff is `backoffDelay(attempts - 1, ...)`, so the first retry waits up to `baseMs`, as Chapter 28's first retry did.

</details>

### Step 4: run the service

Run the notes app with the outbox on, the relay, and the service, each in its own terminal, from `notes-app/`, as in Chapter 26's Step 4:

```bash
createdb notes_notifications
OUTBOX=true node server.mjs
node relay.mjs
NOTIFICATIONS_DATABASE_URL=postgres://localhost/notes_notifications node notifications/server.mjs
```

Sign up, then tell the service, with the user id that `/auth/me` returns, how to reach you and what to watch:

```bash
curl -s -X PUT -H "x-user-id: <your user id>" -H 'content-type: application/json' \
  -d '{"email":"you@example.com","phone":"+15550100","quietHours":{"start":"22:00","end":"07:00","timeZone":"Asia/Kolkata"}}' \
  localhost:8082/preferences
curl -s -X PUT -H "x-user-id: <your user id>" -H 'content-type: application/json' \
  -d '{"channels":["email","sms"]}' localhost:8082/watches/urgent
```

Create a note tagged `urgent`, and change its title. In the reference's run, the service printed four sends within a second, an email and an SMS for each event, then `dispatched 4: {"sent":4,"retry":0,"dead":0}`; `GET /deliveries` showed each as `sent` after one attempt. Then set your quiet hours to start a few minutes before your local time, change the note again, and check `GET /deliveries`: the new ones wait, `pending`, until the quiet hours end.

Finally, run the Redis bus test. It starts a consumer that handles an event and then dies before acknowledging it, and checks that the restarted consumer handles it again without a second delivery:

```bash
REDIS_BUS_TESTS=1 node --test test/ch32-redis.test.mjs
```

## Break it

1. **A new key on every attempt.** In `attempt`, add the attempt number to the idempotency key. `a send that times out is tried again with the same key` fails with `with one idempotency key` and `2 !== 1`: the provider delivered the first attempt, which timed out, and the second, so the user got two messages.
2. **Ignore the provider's wait.** In `attempt`, set `asked` to 0. `a rate-limited send waits at least as long as the provider asked` fails with `30 s asked, plus jitter spread over 30 s more (fixed at half)` and `500 !== 45000`: the retry came back after half a second, into a provider that asked for thirty.
3. **Quiet hours in UTC.** In `quietUntil`, call `localTime(now, 'UTC')`. The quiet-hours test fails with `17:00 UTC is 22:30 there: quiet until 07:00 IST, 01:30 UTC` and `null`: by UTC it was 17:00, not quiet, so a user in India would be woken at 22:30.
4. **Let duplicates in.** In `store.mjs`, remove `ON CONFLICT DO NOTHING` from `addDelivery`. `one notification per event and channel` fails with `duplicate key value violates unique constraint "deliveries_pkey"`: the second copy of the event crashed the handler, and on a real bus it would stay pending, failing again on every redelivery. Without the primary key, it would have been a second email.

## Check

**1. Why does the lab send notifications from the app's events, rather than from the request that saved the note?**

<details><summary>Answer</summary>

From the request, the user waits for the email provider, a provider outage breaks the save, and every feature that should notify must remember to call it. From the events, the app knows nothing about notifications: the outbox makes an event exactly when the write commits, the notifications service reads it when it can, and a new kind of notification changes only that service. The price is a little lag and a service to run.

</details>

**2. The email provider doesn't answer within five seconds. Was the email sent? What does the lab do, and what makes that safe?**

<details><summary>Answer</summary>

Nobody knows: the provider may have sent it and lost the answer, or never received the request. The lab treats a timeout as a failure and tries again later. That's safe because every attempt carries the same idempotency key, `eventId:userId:channel`, and the provider sends one message per key: a second send returns the first message's id. Without the key, the retry could send a second email.

</details>

**3. Why is the deliveries table's key `(event_id, user_id, channel)`, and not `event_id` alone, or `(user_id, channel)`?**

<details><summary>Answer</summary>

`event_id` alone allows one delivery per event, but an event can notify several channels: an email and an SMS are two deliveries. `(user_id, channel)` would allow only one message per channel per user, ever. `(event_id, user_id, channel)` is exactly "this change, to this person, this way", so an event delivered twice by the bus, or matching two of the user's watched tags, still makes one row per channel.

</details>

**4. When does a delivery go to the dead-letter queue, and why not keep retrying it?**

<details><summary>Answer</summary>

When the provider refuses it in a way no retry can fix, such as an invalid phone number, or after the last allowed attempt. Retrying forever would spend attempts and provider quota on messages that will never go out, and hide the problem. In the dead-letter queue, a person sees the error, fixes the cause, such as the address or the provider's configuration, and redrives the message, which sends it again from the start.

</details>

**5. Why store a user's time zone as `Asia/Kolkata` or `America/Los_Angeles`, not as an offset such as `-07:00`?**

<details><summary>Answer</summary>

An offset is the difference from UTC at one moment, and many places change it twice a year: Los Angeles is UTC-7 in summer and UTC-8 in winter. Stored as `-07:00`, quiet hours would be an hour off all winter. A zone name carries the rules, so `Intl.DateTimeFormat` gives the right local time on any date. India has no daylight saving time, so its offset never changes, but the name still says which rules apply.

</details>

## Hard problems

**1. Digests.** Add a per-user setting, `digest: "hourly"`, that collects a user's deliveries for each channel and sends one message per hour listing them. Done when a test makes 30 changes to watched notes in one hour and the provider receives one email that lists all 30, the digest survives a dispatcher restart in the middle of the hour, and a user without the setting still gets one email per change.

<details><summary>Answer</summary>

Keep the deliveries, but don't send them one by one: a digest row per user, channel and hour collects them, and the dispatcher sends a digest when its hour ends. Make the digest a delivery of its own, with a key such as `digest:userId:channel:2027-07-01T09`, so it's sent once even if two dispatchers find it due. Mark the deliveries it lists as sent with the digest's id, in the same transaction that records the digest as sent, or a crash between the two sends their changes again in the next hour's digest.

</details>

**2. A priority lane for security alerts.** Add events of type `account.signin` with priority `critical`: they ignore quiet hours and digests, and are sent before any backlog. Done when a test queues 10,000 everyday deliveries, adds one security alert, and the alert is attempted in the next `runOnce`, during the user's quiet hours.

<details><summary>Answer</summary>

Ordering the lease by `next_attempt_at` alone puts the alert behind every older delivery. Add a priority column and lease by priority first (`ORDER BY priority DESC, next_attempt_at`), with an index that matches, or give critical deliveries a dispatcher and lease of their own so a slow provider for everyday mail can't hold them up. Chapter 28's priorities had the same choice: one queue sorted by priority, or reserved capacity for what matters most.

</details>

**3. Limits per channel.** The fake SMS provider now answers 429 above 10 sends a second. Make all dispatchers share one limit per channel, with Chapter 27's token bucket in Redis, and make a rate-limited attempt not count toward `maxAttempts`. Done when four dispatchers sending 1,000 SMS never exceed 10 a second in the provider's own timestamps, and no SMS ends in the dead-letter queue.

**4. Delivery receipts.** Providers report later what happened: a bounce, a complaint, a delivered push. Add `POST /receipts/:channel` for the fake providers' webhooks, which updates the delivery, and turns a channel off for an address that bounced twice. Done when a test bounces an email address twice and the user's next change sends no email, and a receipt that arrives twice changes nothing the second time (Chapter 34 handles webhooks that arrive late, twice or out of order).

**5. Design drill: notifications at a billion a day.** Design a service that sends a billion notifications a day across email, SMS and push, for many products, with templates, preferences, quiet hours and per-provider limits. Done when your design says how events reach it, where matching runs, how a broadcast to 50 million users is split, how each provider's limits are kept, and how you'd know that delivery is failing. Compare it with AlgoMaster's Design a Scalable Notification Service and Jordan has no life's video.

<details><summary>Answer</summary>

A billion a day is about 12,000 a second on average, with peaks several times that, so every stage scales out by partitioning: events on a partitioned log, matching workers by user, and delivery queues per channel and priority. A broadcast to 50 million is a job that walks the audience in pages and writes deliveries in batches, not one event with 50 million matches in memory. Each provider gets a shared rate limit and its own workers, so a slow SMS provider can't delay push. Watch the sent rate, the retry rate and the dead-letter queue per provider, and alert when the share of failures rises.

</details>

## Write-up

In `notes/ch32.md`, write three things. First, what your Step 4 run printed, and what `GET /deliveries` showed during your quiet hours. Second, which of the four answers to a provider without idempotency keys you'd choose for SMS, and why. Third, one notification the notes app should send that ignores quiet hours, and one it shouldn't send at all.

## At work

For a product you know that sends email, SMS or push:

1. Find where its notifications start: inside requests, from jobs, or from events.
2. Find what happens when a provider times out: is the message retried, and could it arrive twice?
3. Find where failed messages end up, and whether anyone is alerted when they pile up.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
