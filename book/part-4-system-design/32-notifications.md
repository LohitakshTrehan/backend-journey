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
| An unsubscribe link at the bottom of an email | One-click unsubscribe (RFC 8058), which Gmail requires in marketing and subscribed mail, such as watch emails, from anyone sending over 5,000 a day |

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

A message broker, here Chapter 26's bus on Redis Streams, sits between the services, so the app never waits for the notifications service, and an event survives while the service is down (Ref: DDIA: chapter 11 page 441-444). The bus delivers at least once: an event whose handler fails, or whose ack is lost, comes again (Ref: DDIA: chapter 11 page 445-446). So everything the service does with an event must be safe to do twice.

## Who should hear about it

Three ways to decide who gets a notification:

- **Subscriptions stored per user**, the lab's choice. Example: a row `(user, tag, channels)` saying "email me when a note tagged `urgent` changes", read when each event arrives. The notes app has no sharing, so in the lab a watch covers only the watcher's own notes: changed from another device, by an import, or through the API. Telling people about notes others own would be Chapter 30's fan-out. Pros: flexible: any rule, checked against the event as it is. Cons: a lookup per event, and an event that matches millions of subscribers is Chapter 30's fan-out problem again.
- **Topics at the provider.** Example: every phone subscribed to the topic `scores-india` gets the push the server sends to that topic once. Pros: one request reaches every subscriber, and the provider does the fan-out. Cons: a topic is only a name that devices subscribe to, so a rule such as "notes tagged `urgent`, but only the ones I own" doesn't fit one. The provider also decides how fast and in what order the messages go.
- **An audience computed at send time.** Example: "everyone who edited this document in the last week", queried when the event arrives. Pros: no subscription to keep up to date. Cons: the query runs on every event, and it can be expensive.

## Channels and their providers

You rarely send email, SMS or push yourself: you call a provider's API, and it does the delivery.

| Channel | Providers | How fast | Cost per message | Fails when |
| --- | --- | --- | --- | --- |
| Email | An email API, such as Amazon SES, or your own SMTP server | Seconds to minutes | Almost nothing | The address bounces, the mail is filtered as spam, the provider throttles you |
| SMS | An SMS gateway, such as Twilio | Seconds | Real money, more abroad | The number is wrong, the carrier blocks it, the provider rate-limits you |
| Push | Apple's APNs, Google's FCM, or Web Push for browsers | Seconds, when the device is online | Almost nothing | The device token has expired, the app was uninstalled, the device is offline |

Some of the table's words may be new. SMTP (Simple Mail Transfer Protocol) is how mail servers pass email to each other. An email bounces when the receiving mail server can't deliver it, for example because the mailbox doesn't exist. APNs is the Apple Push Notification service, and FCM is Google's Firebase Cloud Messaging. A device token is the address of one app on one device: the app gets it from the push service, and sends it to your server. The lab stores it as `pushToken`.

Each provider fails in the same few ways, and the lab's fakes copy them:

- **503, or a connection that couldn't be made:** nothing was sent; try again later.
- **429:** too many requests; try again, but not before the provider's `Retry-After`.
- **400:** the request is wrong, such as a bad phone number; trying again can never work.
- **A timeout, or a connection that drops after the request went out:** no answer at all. The message may or may not have been sent, and you can't tell which.

## Sending once: timeouts, retries and idempotency keys

The timeout is the hard case. The dispatcher asked the email provider to send, and heard nothing for five seconds. If it doesn't retry, the email may be lost. If it retries, the email may arrive twice.

The way out is the same as Chapter 10's: an idempotency key. The lab's dispatcher sends every delivery with a key that names it, `eventId:userId:channel:generation`, the same on every attempt; the generation starts at 0, and only a redrive (a person sending a failed message again) or a new address changes it. A provider that takes keys sends a message once per key, and answers a repeat with the first message's id: Resend's email API, for one, keeps each key for 24 hours. TCP drops duplicate packets only within one connection, so a retry over a new connection needs an id of its own that travels end to end (Ref: DDIA: chapter 12 page 517-519).

The picture follows one email whose first answer was lost. Press **Start again**, then **Sends it, but the answer is lost** a few times, and watch the key and the inbox. After five failed tries the dispatcher gives up, and **Redrive** is how a person puts the row back in the queue, as a later section explains.

![A retry reuses its key, so it can't send a second email; a redrive can](../images/ch32-one-delivery.png)

*[Click here to play with this interaction](../assets/ch32-one-delivery/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#e40bad22-d8c2).*

Many providers don't take keys: neither Amazon SES's `SendEmail`, nor Twilio's Messages API, nor Firebase Cloud Messaging documents one. Four answers when yours doesn't:

- **Retry anyway.** Example: a push sent twice. Pros: nothing is lost. Cons: duplicates, which for SMS cost money and annoy people.
- **Let the device merge them.** Example: Apple's `apns-collapse-id` header, or a notification `tag` on Android and in the browser, so a second push with the same id replaces the first on the screen. Firebase's collapse key isn't enough: it drops an older message only while it waits, undelivered. Pros: duplicates become invisible. Cons: only for push, and only for messages that can replace each other.
- **Don't retry after a timeout.** Example: mark an SMS whose send timed out as "maybe sent", and alert a person. Pros: never a duplicate. Cons: sometimes a lost message.
- **Ask the provider.** Example: look the message up by your reference before sending again, where the provider has a search. Pros: no guessing. Cons: another call, and not every provider allows it.

Between retries, the dispatcher waits much as Chapter 28's `fetchWithRetry` does: exponential backoff with full jitter, and after a 429 the provider's `Retry-After`, plus jitter spread over as long again. Told to wait 30 seconds, it comes back at a random moment between 30 and 60 seconds. Unlike `fetchWithRetry`, it never cuts a long `Retry-After` short: nobody is waiting on a background send, and coming back early only earns another 429. After a set number of attempts, five by default, it stops.

## One message per event, user and channel

The bus can deliver an event twice, and one event can match two of a user's watches: a note tagged both `urgent` and `billing`. The user should still get one email. Four places to stop a duplicate:

- **A unique key in the database**, the lab's choice. Example: the deliveries table's primary key is `(event_id, user_id, channel)`, and an insert of a delivery that exists does nothing. Pros: exact, inside a transaction, and it never forgets. Cons: a row per notification forever, unless you delete old ones.
- **A key in Redis that expires.** Example: `SET dedupe:9001:ada:email 1 NX EX 86400` before sending (`NX`: only if the key doesn't exist; `EX`: seconds until it expires); if it was already set, skip. Pros: fast, and it cleans itself up. Cons: set before sending, the key stops the retry of a send that failed, until it expires; set after a send succeeds, it leaves a small window for duplicates. A duplicate that arrives after the key expires gets through, and a Redis failover can lose keys, because the replica that takes over may not have received the last writes (Chapter 19).
- **The provider's idempotency key.** Example: the email API drops a second send with the same key. Pros: it also covers the timeout case. Cons: providers keep keys for a limited time (Stripe, for one, may remove them once they are 24 hours old), and not all take one.
- **The device.** Example: a collapse id on a push. Pros: no state on your side. Cons: push only.

The lab uses the first and the third together. The table's key stops a second delivery from being created; the provider's key stops one delivery from being sent twice.

Follow the email in the picture: two watches ask for it, the event comes twice, and one row is made.

![One event, two matching watches, two copies: still one email](../images/ch32-two-watches.png)

Processing an event so its effect happens once, however often it arrives, is idempotence: you can make an operation idempotent by recording the event's id with its effect (Ref: DDIA: chapter 11 page 478).

## When sending fails for good: the dead-letter queue

Some deliveries will never go out: a phone number that doesn't exist, an email provider down for a day. Retrying them forever wastes attempts and hides the problem. They go to a dead-letter queue: a place for messages that couldn't be delivered, where a person can look at them, fix the cause, and send them again (redrive).

- **A status in the deliveries table**, the lab's choice. Example: `status = 'dead'`, with the last error; `GET /dead-letters` lists them, and a redrive sets them back to `pending`. Pros: one table, easy to query and to redrive. Cons: dead and sent rows share a table with the pending ones. The dispatcher stays fast because its index is a [partial index](https://www.postgresql.org/docs/current/indexes-partial.html): it holds only the rows that match a condition, here `WHERE status = 'pending'`.
- **A separate queue or topic.** Example: Amazon SQS moves a message to a dead-letter queue after it's been received a set number of times; Kafka setups use a dead-letter topic. Pros: the main queue stays clean, and the dead-letter queue can have its own alerts and retention. Cons: redriving moves messages between two systems.
- **Drop and log.** Example: write the failure to the logs and move on. Pros: nothing to build. Cons: nobody sees it until a user complains.

Whatever holds them, alert on them: a dead-letter queue that grows is a broken provider, a bad deploy, or a bug in a template, the text that each message's details are filled into.

A redrive in the lab sends to the address in the user's preferences now, which may have been fixed since, as a new generation with a new idempotency key. The new key matters: a provider that stores its answer per key, as Stripe's API does, replays the stored answer, errors included, to a retry. That holds for the lab's own retries too: after a `500` the provider stored, every try with the same key hears that `500` again, so find out what happened before you redrive. The new key has a cost: a delivery that died after a final timeout may have arrived, and its redrive can arrive again, so check the provider's log first. If the user has since turned the channel off or removed its address, the redrive refuses, and the delivery stays dead with that reason.

## Preferences, quiet hours and time zones

Each user chooses their channels, addresses and quiet hours. Quiet hours depend on the user's local time, so store the user's time zone as a name such as `Asia/Kolkata` or `America/Los_Angeles`, not as an offset such as `+05:30`. A name knows when the clocks change; in Los Angeles, the offset `-07:00` is right from March to November, and an hour off all winter, so the lab's API refuses an offset where it wants a zone, even one under a name, such as `EST`. The lab converts with `Intl.DateTimeFormat`, which knows every zone's rules. On the two nights a year the clocks change, a night is an hour longer or shorter, so counting minutes forward from 23:00 would end quiet hours at 06:00 or 08:00: the lab corrects its count by the local time it reaches. An end the clocks skip, such as 02:30 on the night they jump from 02:00 to 03:00, comes at the jump.

The dashed line is what counting eight hours on from 23:00 gives you. The blue marks are when quiet hours really end.

![On two nights a year, eight hours after 23:00 isn't 07:00](../images/ch32-quiet-nights.png)

What to do with a notification that arrives at 23:00 in the user's quiet hours from 22:00 to 07:00:

- **Hold it until they end**, the lab's choice. Example: the delivery is created due at 07:00 local time, and the dispatcher checks again when it sends, with the user's preferences as they are then, so a retry, a backlog left by an outage, or a redrive that comes due at night waits too, without spending an attempt. The same check follows any other change made overnight: a channel turned off, or left with no address, cancels the delivery, and a new address gets it, as a new generation with a new idempotency key. Pros: nothing is lost. Cons: a burst of held messages goes out at 07:00, and some are stale by then.
- **Drop it.** Example: skip notifications during quiet hours. Pros: simple. Cons: the user never hears about the change.
- **Fold it into a digest.** Example: one email at 07:00 summing up everything held. Pros: one message instead of many. Cons: more to build (Hard problem 1).

Some notifications must ignore quiet hours: "a new device signed in to your account" can't wait until morning. That's Hard problem 2.

Watch emails are subscribed mail, so a sender of more than 5,000 emails a day must also offer Gmail's one-click unsubscribe: a `List-Unsubscribe` header with an HTTPS address, and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. RFC 8058 says that POST carries no cookie or login, so the server can't tell who sent it. The address itself should name the watch to remove, in a form nobody can guess or forge. A long random id stored with the watch works, and so does the watch's id with a signature your server made, as a JWT has (Chapter 6). The lab's fake email provider leaves this out.

## Too many notifications

A user who watches a busy tag can get dozens of emails an hour, and providers cap how fast you can send. Three limits, each a Hard problem:

- **Per user: digests.** One message per hour or day that lists the changes, instead of one each.
- **Per kind: priorities.** Security alerts skip ahead of a backlog of everyday messages, and past quiet hours.
- **Per channel: rate limits.** An SMS provider that allows 10 messages a second needs every dispatcher to share one limit, such as Chapter 27's token bucket in Redis.

## What the lab builds

The service lives in `notes-app/notifications/`, next to Chapter 26's `history/`, with its own database. `store.mjs` holds watches, preferences, the notes it has seen and the deliveries, and leases due deliveries to a dispatcher. `providers.mjs` has the fake providers. `app.mjs` serves the API, and `server.mjs` runs the service. All of these are complete. In `dispatcher.mjs` you write `quietUntil`, `handleEvent` and `attempt`. `bus-memory.mjs`, in the app's folder, is a bus that lives in one process, for the tests. The chapter changes no existing file.

## Read alongside

**Core, this week:**

- **DDIA** chapter 11, "Messaging Systems", page 441-446, and "Idempotence", page 478. Chapter 12, "Duplicate suppression" and "Operation identifiers", page 517-519.
- **AlgoMaster** System Design Interviews: [Design a Scalable Notification Service](https://algomaster.io/learn/system-design-interviews/design-notification-service). System Design: [Dead Letter Queues](https://algomaster.io/learn/system-design/dead-letter-queues).
- **Jordan has no life** (YouTube): [Design a Notification Service (OneSignal)](https://www.youtube.com/watch?v=IScGMqojqKE).
- **Free:** Amazon's [Using dead-letter queues in Amazon SQS](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html).

**Go deeper:**

- **DDIA** chapter 12, "The End-to-End Argument for Databases", page 516-520.
- **AlgoMaster** System Design: [Delivery Semantics](https://algomaster.io/learn/system-design/delivery-semantics). System Design Interviews: [Preventing Duplicate Processing](https://algomaster.io/learn/system-design-interviews/deduplicating-data) and [Design Email Service (like Gmail)](https://algomaster.io/learn/system-design-interviews/design-email-service). API Design: [Idempotency Keys](https://algomaster.io/learn/api-design/idempotency-keys) and [Timeouts, Retries, and Exponential Backoff](https://algomaster.io/learn/api-design/timeouts-retries-and-exponential-backoff).
- **Free:** Apple's [Sending notification requests to APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns), on `apns-collapse-id`, and Firebase's [Non-collapsible and collapsible messages](https://firebase.google.com/docs/cloud-messaging/customize-messages/collapsible-message-types). RFC 8058, [Signaling One-Click Functionality for List Email Headers](https://www.rfc-editor.org/rfc/rfc8058), and Gmail's [Email sender guidelines](https://support.google.com/a/answer/81126). Resend's [Idempotency Keys](https://resend.com/docs/dashboard/emails/idempotency-keys). MDN's [Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API).

## Lab

The lab extends the notes app from Chapter 28. Add the starter from the repo root; it changes no existing file and needs no new packages:

```bash
cp -R starters/ch32/. notes-app/
cd notes-app
TEST_DATABASE_URL=postgres://localhost/notes_test node --test test/ch32.test.mjs
```

The tests make two databases from `TEST_DATABASE_URL`, one for the notes app and one for the service, named after it plus `_ch32` and `_ch32_notifications`. They use the in-memory bus, a clock they move by hand, and jitter fixed at half (one check uses a fifth), so every wait is exact.

The starter adds these files:

- `notifications/dispatcher.mjs`: `quietUntil`, `handleEvent` and `attempt`, which you write; `localTime`, `atLocalMinutes`, `render`, `runOnce`, `start`, `stop` and `consume`, complete
- `notifications/store.mjs`, `providers.mjs`, `app.mjs`, `server.mjs` and `schema.sql`, complete
- `bus-memory.mjs`, complete
- `test/ch32.test.mjs`: 18 tests
- `test/ch32-redis.test.mjs`: 1 test on the real Redis bus, which runs only with `REDIS_BUS_TESTS=1`

At the start, all 18 fail, and the app's 150 earlier tests still pass.

### Step 1: quiet hours

Write `quietUntil`:

```js
// When the user's quiet hours end, if `now` is inside them; null otherwise. quiet is { start, end,
// timeZone }, with start and end in minutes after local midnight, or null for none. The window
// includes start and excludes end, and wraps past midnight when start is after end (22:00 to 07:00).
export function quietUntil(now, quiet) {
  // TODO (Chapter 32):
  // 1. No quiet hours (quiet is null, or start equals end): return null.
  // 2. Take the local minutes and intoMinuteMs from localTime(now, quiet.timeZone).
  // 3. Decide whether minutes is inside the window: start <= minutes < end when start < end;
  //    when start > end the window wraps past midnight, so minutes >= start or minutes < end.
  //    Outside: return null.
  // 4. Inside: the end is (end - minutes + 1440) % 1440 minutes ahead, less intoMinuteMs. That's a
  //    guess, an hour off on a night the clocks change: return atLocalMinutes(the guess as a Date,
  //    quiet.end, quiet.timeZone), which corrects it.
  return null;
}
```

`localTime` and `atLocalMinutes`, which it calls, are complete:

```js
export function localTime(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { minutes: get('hour') * 60 + get('minute'), intoMinuteMs: now.getUTCSeconds() * 1000 + now.getUTCMilliseconds() };
}

// Corrects a guess at when the local time in a time zone reaches `minutes` (after local midnight).
// A guess made by counting minutes forward is an hour off when the clocks change in between: on the
// night they go back, counting 8 hours from 23:00 reaches 06:00, not 07:00. This moves the guess by
// the difference it finds. A time the clocks skip, such as 02:30 on the night they jump from 02:00
// to 03:00, has no moment of its own: the local time passes it at the jump, so it returns the jump.
export function atLocalMinutes(guess, minutes, timeZone) {
  const gap = (at) => ((minutes - localTime(new Date(at), timeZone).minutes + 720 + 1440) % 1440) - 720;
  const off = gap(guess.getTime());
  if (off === 0) return guess;
  const moved = guess.getTime() + off * 60_000;
  if (gap(moved) === 0) return new Date(moved);
  // Skipped: of the two tries, one is before the jump, with the time still ahead (gap above 0), and
  // one after it, with the time already past. Halve the minutes between them down to the jump.
  let before = Math.min(guess.getTime(), moved);
  let after = Math.max(guess.getTime(), moved);
  while (after - before > 60_000) {
    const middle = before + Math.floor((after - before) / 120_000) * 60_000;
    if (gap(middle) > 0) before = middle;
    else after = middle;
  }
  return new Date(after);
}
```

`gap` is how many minutes the local time falls short of the one wanted: 60 means an hour too early, and -60 an hour too late. Adding 720 and taking it away again keeps the answer within half a day either way. So at 23:55, a target of 00:05 is 10 minutes ahead, not a day behind.

```bash
node --test --test-name-pattern quietUntil test/ch32.test.mjs
```

The first test checks both edges of each kind of window, and four special ones: one that wraps past midnight, one that starts there, one that ends there, and one longer than 12 hours. It also checks three time zones: 17:00 UTC is 22:30 in India, so quiet hours from 22:00 to 07:00 there end at 01:30 UTC the next day. The second checks the two nights a year the clocks change in California: quiet hours from 22:00 still end at 07:00, though one night is 10 hours long and the other 8. Quiet hours that end at 02:30 end at the jump, at 03:00, on the night that never reaches 02:30. On Australia's Lord Howe Island, the clocks change by half an hour.

<details><summary>Hint 1: the minutes left</summary>

`(end - minutes + 1440) % 1440` counts forward from now to the end, past midnight if it must: at 23:30 (1410) with the end at 07:00 (420), it's 450 minutes. Subtract how far you are into the current minute, so 06:59:30 gives 30 seconds, not a minute. Then hand that guess to `atLocalMinutes`.

</details>

### Step 2: from an event to deliveries

Write `handleEvent`:

```js
  // Turns one note event into deliveries, and returns how many it added. Called for every event on
  // the bus, perhaps more than once for the same event.
  async function handleEvent(event) {
    // TODO (Chapter 32):
    // 1. const note = await store.rememberNote(event): the note's { title, tags }, for a delete too.
    //    Call it for every event, even one with no tags, so a removed tag is forgotten. No tags:
    //    return 0.
    // 2. The owner's watches on those tags (store.watchesFor(event.ownerId, note.tags)), and their
    //    preferences (store.preferencesOf). No watches or no preferences: return 0.
    // 3. The channels to use: every channel any matched watch names, that prefs.channels allows,
    //    and that recipientFor(prefs, channel) has an address for.
    // 4. notBefore: quietUntil(now(), prefs.quiet), or now() outside quiet hours. The words:
    //    render(event, note, the matched watches' tags).
    // 5. store.addDelivery({ eventId: event.id, userId: event.ownerId, channel, recipient, title,
    //    body, notBefore }) for each channel, in CHANNELS order. It returns false for a delivery
    //    that already exists. Return how many were new. If a query fails, let it throw: the bus
    //    delivers the event again, and only the rows that are missing get added.
    return 0;
  }
```

```bash
node --test --test-name-pattern 'handleEvent|one notification|deleted note' test/ch32.test.mjs
```

The tests send events straight to `handleEvent`: a watched tag, a tag nobody watches, another user's note, channels turned off, an event that arrives twice, a note with two watched tags on different channels, and a note whose watched tag was removed before it was deleted. One more note is made while nobody watches its tag, and deleted after Ada begins to: its delete must still be matched. Then a query fails halfway through an event. `handleEvent` must fail with it, so the bus delivers the event again, and only the missing rows get added.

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
    //    idempotencyKey, signal }), alone in a try: only what the provider throws is a failed send.
    //    The key names the delivery and its generation,
    //    `${eventId}:${userId}:${channel}:${generation}`, and stays the same on every attempt; a
    //    redrive, or a new address, adds one to the generation. The signal is
    //    AbortSignal.timeout(timeoutMs).
    // 2. It threw: if err.retryable === false, or this was attempt maxAttempts, store.markDead(
    //    delivery, { attempts, error: err.message }) and return 'dead'.
    // 3. Otherwise wait: asked = err.retryAfterMs ?? 0, the provider's own wait, not capped as
    //    fetchWithRetry caps it, and wait = asked + backoffDelay(attempts - 1, { ...backoff,
    //    random, atLeastMs: asked }).
    //    store.scheduleRetry(delivery, { attempts, error: err.message, at: now() + wait, as a
    //    Date }), and return 'retry'.
    // 4. Sent: after the try, store.markSent(delivery, { attempts, providerId: the provider's id,
    //    at: now() }), and return 'sent'. If markSent fails, let it throw: Postgres failed, not the
    //    provider, so this is no retry and no dead letter. The lease ends, and the delivery is sent
    //    again with the same key, which the provider answers without sending it twice.
    throw new Error('TODO: attempt');
  }
```

`runOnce`, complete, leases the due deliveries and reads each user's preferences again. It cancels any whose channel is now off or has no address, puts back any that came due in quiet hours, moves any whose address changed to the new one, as a new generation, and attempts the rest all at once. The lease is one query, complete in `store.mjs`. `FOR UPDATE` locks the rows its inner `SELECT` picks, and `SKIP LOCKED` passes over rows another transaction has locked instead of waiting for them, so two dispatchers leasing at the same moment take different rows. The lease then keeps a delivery being sent from being picked again until it ends, much as Chapter 9's consumer group gave each entry to one worker. `runOnce` asks for twice the send timeout, 10 seconds, in place of the 30-second default below, so a lease outlives any one send. If a dispatcher dies mid-send, its lease runs out, and another dispatcher sends the delivery again with the same idempotency key.

A dispatcher can also freeze past its lease, as when its machine is paused, and wake up with an outcome to record (Chapter 29's frozen lease). By then another may have sent the message, and calling it dead would invite a redrive, and a second email. So each update that records an outcome names the row's generation and state, and changes nothing once they have moved on. And if Postgres is the one that fails, `runOnce` waits for the other attempts, then throws; the delivery's lease ends, and it's tried again. The lease itself is this query:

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

The tests script the fake providers: two failures then success, a 429 asking for 30 seconds and another asking for 90, a send that never answers, a number that's rejected and then fixed, and a retry that comes due at night. They also run two dispatchers at once, and one that freezes in the middle of a send and wakes too late. The 90-second wait comes on an attempt made 10 minutes late, so it must count from now. A delivery held overnight must go out with the preferences the user has in the morning. And when Postgres is lost just after the provider took a message, on the last attempt, the message is no dead letter: `markSent` belongs outside the `try`.

<details><summary>Hint 1: the timeout</summary>

`AbortSignal.timeout(timeoutMs)` makes a signal that aborts by itself. Pass it to `send`: the fake provider's `timeout` outcome waits until the signal aborts, then throws its reason. Without the signal, the send never returns, and the test fails after 1.5 seconds with `runOnce was still waiting after 1.5 s`. Make a new signal for every attempt: one made once would abort every send after the first few seconds. The test also times the abort: about 150 ms after the send began, well before the delivery's lease, twice the timeout, ends and another dispatcher may send it too.

</details>

<details><summary>Hint 2: which attempt is this?</summary>

`delivery.attempts` counts the attempts made before this one. This one is `attempts = delivery.attempts + 1`, and its backoff is `backoffDelay(attempts - 1, ...)`, so the first retry waits up to `baseMs`, as Chapter 28's first retry did.

</details>

### Step 4: run the service

Run the notes app with the outbox on, the relay, and the service, each in its own terminal, from `notes-app/`, as in Chapter 26's Step 4:

```bash
createdb notes_notifications
OUTBOX=true SECURE_COOKIES=false node server.mjs
node relay.mjs
NOTIFICATIONS_DATABASE_URL=postgres://localhost/notes_notifications node notifications/server.mjs
```

The app and the relay take `DATABASE_URL` (your `notes_dev`) and `REDIS_URL`, as in Chapter 26; the service takes `REDIS_URL` and its own `NOTIFICATIONS_DATABASE_URL`, and listens on port 8082. `SECURE_COOKIES=false` lets `curl` send the session cookie back over plain HTTP, as in Chapter 27. Sign up and read your user id:

```bash
curl -s -c jar -H 'content-type: application/json' -d '{"email":"you@example.com","password":"correct horse battery staple"}' localhost:8080/auth/signup
curl -s -b jar localhost:8080/auth/me
```

Then tell the service how to reach you and what to watch. Put your own time zone in `timeZone`, and quiet hours that don't include the time now. The service trusts whatever `X-User-Id` it's sent, as Chapter 26's history service does. That's fine on your own machine, and nothing outside it can reach the service: it listens on `127.0.0.1` unless `HOST` says otherwise. In production it must sit behind a gateway that sets the header after checking the session:

```bash
curl -s -X PUT -H "x-user-id: <your user id>" -H 'content-type: application/json' \
  -d '{"email":"you@example.com","phone":"+15555550100","quietHours":{"start":"12:00","end":"13:00","timeZone":"America/Los_Angeles"}}' \
  localhost:8082/preferences
curl -s -X PUT -H "x-user-id: <your user id>" -H 'content-type: application/json' \
  -d '{"channels":["email","sms"]}' localhost:8082/watches/urgent
```

The service stores a watched tag the way the notes app stores tags, trimmed and lowercased, so a watch on `Urgent` would match too. Create a note tagged `urgent`, then change its title:

```bash
curl -s -b jar -H 'content-type: application/json' -d '{"title":"Launch checklist","body":"x","tags":["urgent"]}' localhost:8080/notes
curl -s -b jar -X PATCH -H 'content-type: application/json' -d '{"title":"Launch checklist v2"}' localhost:8080/notes/<the note's id>
```

In the reference's run, the service printed an email and an SMS within a second of each write, each pair followed by `dispatched 2: {"sent":2,"retry":0,"dead":0}`; `GET /deliveries` showed all four `sent` after one attempt. Then send the preferences again with quiet hours that start a few minutes before your local time. `PUT` replaces all of them, so send the email and phone too. A body it can't read in full, such as one without the JSON header, or with a misspelled field, gets a `400` that names the problem, and changes nothing. Change the note again, and check `GET /deliveries`: in the reference's run, at 00:58 in Los Angeles with quiet hours from 00:45 to 07:00, the new email and SMS waited, `pending`, until 15:00 UTC, which is 07:00 there.

Finally, run the Redis bus test. It starts a consumer that handles an event and then dies before acknowledging it, and checks that the restarted consumer handles it again without a second delivery:

```bash
REDIS_BUS_TESTS=1 node --test test/ch32-redis.test.mjs
```

## Break it

1. **A new key on every attempt.** In `attempt`, add the attempt number to the idempotency key. `a send that times out is tried again with the same key` fails with `with one idempotency key` and `2 !== 1`: the provider delivered the first attempt, which timed out, and the second, so the user got two messages. Three other tests fail on the keys they see.
2. **Ignore the provider's wait.** In `attempt`, set `asked` to 0. `a rate-limited send waits at least as long as the provider asked` fails with `30 s asked, plus jitter spread over 30 s more (fixed at half)` and `500 !== 45000`: the retry came back after half a second, into a provider that asked for thirty.
3. **Quiet hours in UTC.** In `quietUntil`, call `localTime(now, 'UTC')`. Both `quietUntil` tests fail, and so does the test of a delivery held through quiet hours. The first fails with `17:00 UTC is 22:30 there: quiet until 07:00 IST, 01:30 UTC` and `null`: by UTC it was 17:00, not quiet, so a user in India would be woken at 22:30.
4. **Let duplicates in.** In `store.mjs`, remove `ON CONFLICT DO NOTHING` from `addDelivery`. `one notification per event and channel` fails with `duplicate key value violates unique constraint "deliveries_pkey"`: the second copy of the event crashed the handler, and on a real bus it would stay pending, failing again on every redelivery. Without the primary key, it would have been a second email.

## Check

**1. Why does the lab send notifications from the app's events, rather than from the request that saved the note?**

<details><summary>Answer</summary>

From the request, the user waits for the email provider, a provider outage breaks the save, and every feature that should notify must remember to call it. From the events, the app knows nothing about notifications: the outbox makes an event exactly when the write commits, the notifications service reads it when it can, and a new kind of notification changes only that service. The price is a little lag and a service to run.

</details>

**2. The email provider doesn't answer within five seconds. Was the email sent? What does the lab do, and what makes that safe?**

<details><summary>Answer</summary>

Nobody knows: the provider may have sent it and lost the answer, or never received the request. The lab treats a timeout as a failure and tries again later. That's safe because every attempt carries the same idempotency key, `eventId:userId:channel:generation`, and the provider sends one message per key: a second send returns the first message's id. Without the key, the retry could send a second email.

</details>

**3. Why is the deliveries table's key `(event_id, user_id, channel)`, and not `event_id` alone, or `(user_id, channel)`?**

<details><summary>Answer</summary>

`event_id` alone allows one delivery per event, but an event can notify several channels: an email and an SMS are two deliveries. `(user_id, channel)` would allow only one message per channel per user, ever. `(event_id, user_id, channel)` is exactly "this change, to this person, this way", so an event delivered twice by the bus, or matching two of the user's watched tags, still makes one row per channel.

</details>

**4. When does a delivery go to the dead-letter queue, and why not keep retrying it?**

<details><summary>Answer</summary>

When the provider refuses it in a way no retry can fix, such as an invalid phone number, or after the last allowed attempt. Retrying forever would spend attempts and provider quota on messages that will never go out, and hide the problem. In the dead-letter queue, a person sees the error, fixes the cause, such as the address or the provider's configuration, and redrives the message. The lab's redrive starts it again from the first attempt, to the address in the preferences now, with a new idempotency key, so a provider that kept the old key's answer can't replay the old error.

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

Ordering the lease by `next_attempt_at` alone puts the alert behind every older delivery. Add a priority column and lease by priority first (`ORDER BY priority DESC, next_attempt_at`), with an index that matches. Or give critical deliveries a dispatcher and lease of their own, so a slow provider for everyday mail can't hold them up. Either way, `runOnce`'s quiet-hours check must let them through. Chapter 28's priorities had the same choice: one queue sorted by priority, or reserved capacity for what matters most.

</details>

**3. Limits per channel.** The fake SMS provider now answers 429 above 10 sends a second. Make all dispatchers share one limit per channel, with Chapter 27's token bucket in Redis, and make a rate-limited attempt not count toward `maxAttempts`. Done when four dispatchers sending 1,000 SMS never exceed 10 a second in the provider's own timestamps, and no SMS ends in the dead-letter queue.

**4. Delivery receipts.** Providers report later what happened: a bounce, a complaint (the reader marked the email as spam), a delivered push. Add `POST /receipts/:channel` for the fake providers' webhooks, which updates the delivery, and turns a channel off for an address that bounced twice. Done when a test bounces an email address twice and the user's next change sends no email, and a receipt that arrives twice changes nothing the second time (Chapter 34 handles webhooks that arrive late, twice or out of order).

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
