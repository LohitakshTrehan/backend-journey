# 41 · Calling models from a backend: streaming, retries, cancellation and budgets

A model call is a slow, expensive and sometimes failing request to someone else's server, so it belongs behind your backend: the key stays there, the answer streams through, and every call is retried, canceled and paid for on purpose. You'll add a route to the notes app that answers a question about a note, streamed to the browser as it's written, through adapters for Ollama and Gemini, within a daily budget for each user.

## You already know the other end

Every AI feature you've built in a browser had a server side, whether or not you saw it:

| On the frontend | On the server |
| --- | --- |
| A spinner until the first words appear | Time to first token: loading the model if it isn't in memory yet (a *cold* model), then reading the prompt |
| `res.body.getReader()`, reading a response as it arrives | Server-sent events: one small event per piece of the answer |
| `controller.abort()` in a component's cleanup | The browser leaving, which must stop the model too, or it keeps working for nobody |
| A "Try again" button | Retries with Chapter 28's backoff and jitter (a growing, randomized wait), before any words have been shown |
| An API key in a `.env` file the bundler inlines | A key that exists only on the server, read from its environment |
| A usage meter on a billing page | Tokens and cost per call, in Postgres, against a daily budget per user |

## Where the call lives

Four places a page can get its answer from:

**From the browser, with the provider's key.** Example: `fetch('https://generativelanguage.googleapis.com/...', { headers: { 'x-goog-api-key': KEY } })` in the page.

- Pros: no server code at all.
- Cons: anyone who opens DevTools has your key, and can spend your money. Never do this.

**From the browser, with a temporary key from the server.** Example: the server asks the provider for a short-lived access token (a key, nothing to do with a model's tokens) that works for one session, and the page uses it directly.

- Pros: the bytes skip your server, and a leaked token dies soon.
- Cons: only some providers and APIs offer such keys (Gemini's are for its Live API, over a WebSocket), and your server can no longer see, limit or log each call.

**Through your backend,** the lab's choice. Example: the page POSTs a question to `/notes/:id/ask`; the server checks the user, builds the prompt from the note, calls the model and streams the answer back.

- Pros: the key never leaves the server; the server decides what goes into the prompt, so a user can only ask about their own notes; one place to retry, limit, log and bill.
- Cons: your server holds a connection open for every answer being written, for seconds at a time.

**Through an AI gateway.** Example: a proxy such as LiteLLM or Portkey that all of a company's services call, which holds the keys, routes between providers and counts the cost.

- Pros: one policy for keys, limits and fallbacks across many services.
- Cons: another service to run, between you and every model.

The third keeps everything this chapter teaches in code you can read. A gateway is the same code, moved out of the app once several services need it.

## Talking to a model's API

Every chat API takes the same shape of request: a system message that sets the rules, a list of messages with roles (`user` and `assistant`, which Gemini calls `model`), and a limit on the answer's tokens. The model itself remembers nothing between calls, so a conversation sends its whole history every time: the user's turns under `user`, and the model's earlier answers under `assistant`. Ollama, the program that runs Chapter 40's models on your laptop and serves them over HTTP, calls the limit `num_predict`; Gemini, Google's hosted models, calls it `maxOutputTokens`. Every streaming API returns pieces of text, then a last message with the token counts.

The lab's route sends one `user` message: the note's title and text between `<note>` and `</note>`, then the question. Its system message says to use only the note, and to treat it as data, not instructions. A `</note>` written inside the note gets a backslash, so a note can't end its own block and speak as the question does.

So the lab puts each provider behind one small interface, through an *adapter*: a module that turns the app's call into that provider's request, and its reply back into the app's shape. An adapter's `stream({ system, messages, maxTokens, signal })` yields `{ type: 'text', text }` for each piece, then one `{ type: 'done', usage, finishReason }`. `usage` holds the token counts. `finishReason` says why the model stopped: it was done, or it hit `maxTokens` and the answer is cut short. The route never knows which provider answered. Three ways to write an adapter:

|  | Plain `fetch`, the lab's choice | The provider's SDK | An OpenAI-compatible endpoint |
| --- | --- | --- | --- |
| Example | `fetch(url + '/api/chat', { body, signal })`, then parse the stream yourself | `@google/genai`'s streaming call | Ollama's `/v1` endpoints, called with OpenAI's client |
| Pros | Nothing hidden: you see every header, byte and retry | Less code, and new features first | One client for many providers: many servers copy OpenAI's request format, so only the address, the key and the model's name change |
| Cons | You write the parsing and the error handling | Retries and timeouts you didn't choose, and one SDK per provider | Only the features every provider shares, and each implements them a little differently |

Gemini has two APIs. `generateContent` is the long-standing one, which the lab uses: one request carries the whole conversation. The newer Interactions API, which Google's documentation now shows first, can also keep the conversation on Google's side: each turn names the one before it by its id. The lab's adapter sends the key in the `x-goog-api-key` header. The reference's curl example for `streamGenerateContent` puts it in the URL as `?key=`, where proxies, logs and browser history would keep it; Google's other examples use the header.

## Streaming the answer

A small model writes roughly 15 to 25 tokens a second on a laptop, by Chapter 40's estimate, so a 120-word answer takes several seconds. Four ways to get it to the browser:

**Wait for all of it, then send JSON.** Example: `res.json({ answer })` after the model is done.

- Pros: the simplest code, and the status code tells the whole truth.
- Cons: the user stares at a spinner for the whole answer, and a proxy may give up first: nginx waits at most 60 seconds, by default, for the next bytes of a response.

**Server-sent events,** the lab's choice. Example: `Content-Type: text/event-stream`, then `event: token` and `data: {"text":"Hello"}`, an event per piece.

- Pros: plain HTTP, one direction, text the browser can read as it arrives; proxies and load balancers pass it like any response.
- Cons: the server holds the connection open; a proxy that buffers responses holds the events back unless told not to.

**A WebSocket.** Example: Chapter 31's chat connection, carrying the question one way and the tokens the other.

- Pros: both directions on one connection, for a conversation with interruptions.
- Cons: more machinery than one answer needs: a protocol upgrade, heartbeats, and connections that load balancers must keep on one server.

**Chunked plain text.** Example: `res.write(text)` for each piece, with no event framing.

- Pros: the least code.
- Cons: no way to send the usage, an error or the end as anything but more text.

Each server-sent event is a few lines, `field: value`, ended by a blank line. The browser's `EventSource` reads them, but it can only send GET requests, with no body; the lab's page sends a POST with `fetch` and reads the response body as it arrives. The server sends `X-Accel-Buffering: no`, so nginx, Chapter 13's load balancer, passes each event on at once instead of collecting the whole answer.

A whole answer looks like this on the wire. The pieces of text are made up; the counts are Step 6's:

```text
event: token
data: {"text":"The flight leaves"}

event: token
data: {"text":" at 07:40."}

event: done
data: {"usage":{"inputTokens":134,"cachedInputTokens":0,"outputTokens":22,"thinkingTokens":0},"costMicros":67,"finishReason":"stop"}
```

Streams are where Chapter 40's warning comes due. A network chunk can end in the middle of a line, or in the middle of a character: an emoji is four bytes, and they can arrive in four chunks. So the lab's `readLines` decodes UTF-8 with `{ stream: true }`, which holds an unfinished character until the rest arrives, and keeps an unfinished line for the next chunk. Ollama streams one JSON object per line; Gemini streams server-sent events, which `readSse` builds on `readLines`.

Move **Chunk size**: which characters break depends only on where the cuts fall. Real chunks come in all sizes; equal ones keep the picture simple.

![The network cuts bytes, not characters](../images/ch41-cut-bytes.png)

*[Click here to play with this interaction](../assets/ch41-cut-bytes/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#45be3bb3-9b3b).*

One rule follows from streaming. Once the first byte of the answer has gone out, the status was 200, and it can't change. So an error before the first token is a plain HTTP status, such as 503 with `Retry-After`, and an error after it is an `event: error` inside the stream. That's why the route waits for the model's first token before it sends anything. Either way, the browser gets a message of the route's own, such as `the model took too long`. The error itself, which can name a host or a database user, goes to the log.

## When the model is slow or down

A call to a model is a remote call, so it can fail in ways a function call can't: it can be lost, be slow, or time out, and after a timeout you don't know whether the work happened (Ref: DDIA: chapter 4 page 134-135). The lab uses three deadlines, because there's no one right timeout, only ones you choose from what you measure (Ref: DDIA: chapter 8 page 281-284):

| Deadline | What it limits | The lab's default |
| --- | --- | --- |
| First token | Loading the model, reading the prompt, and the first piece of the answer | 10 seconds a try |
| Idle | The gap between two pieces of the answer: a model that stalls mid-sentence | 15 seconds |
| Length | The answer as a whole, through `maxTokens`: at Chapter 40's 15 to 25 tokens a second on a laptop, 400 tokens take 16 to 27 seconds | 400 tokens |

The first deadline must allow for a cold start. On this book's cloud machine, the route's first answer from Gemma 4 E2B took 8.0 seconds to its first token, because Ollama had to load the model; the next took 0.4 seconds.

Retries follow Chapter 28's rules, with three changes. First, Chapter 28 never repeats a `POST` that has no `Idempotency-Key`, because it might create something twice. A question creates nothing at the provider, so asking again is safe: the worst it can do is charge for an answer nobody saw. Second, a 500 is retried, which Chapter 28 leaves out: Gemini's troubleshooting guide says to retry any 5xx. So a 429, 500, 502, 503 or 504, a timeout or a stream that broke is retried; a 400 isn't, since the same request would fail the same way. The wait is the provider's `Retry-After`, plus jitter spread over at least as long again, as `fetchWithRetry` waits, so a crowd turned away together comes back spread out. Told to wait 1 second, the route waits a random 1 to 2 seconds. A `Retry-After` longer than 5 seconds isn't waited for at all: the browser gets a 503 at once and decides itself. And the third change: once any of the answer has reached the browser, nothing is retried, because a second try would start the answer again, and charge for it again.

Around every try sits Chapter 38's circuit breaker, with its defaults. When at least half of the last 10 seconds' calls failed, and there were at least 10, it opens, and the route answers 503 at once for the next 5 seconds instead of making users wait for a model that's down. Then it's half-open: one question goes through as a probe while the others still get a 503, and the probe's result closes the breaker or opens it again. What counts as a failure matters: a 400 is the app's own bug, not the model's, so it doesn't open the breaker. And the breaker sees each try only up to its first token, so a model that starts every answer and then stalls never opens it: watch the log for those.

Pick how the call goes. **Too slow three times** and **It stalls partway** are the same trouble, a model that goes quiet, and it reaches the browser in two different ways. Reserve and Settle are the two steps of the daily budget, which "Paying for it" explains below.

![No retry once a token has reached the browser](../images/ch41-ask.png)

*[Click here to play with this interaction](../assets/ch41-ask/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#45be3bb3-9b3b).*

## Canceling

A user who closes the tab, or clicks Stop, doesn't need the rest of the answer. If the server keeps the model running anyway, it spends compute, and with a hosted model money, on words nobody reads. So the route listens for the response closing before it's finished, aborts an `AbortController`, and that controller's signal goes to `fetch`, which closes the connection to the model. Ollama stops when its client goes away. On the cloud machine, a client that left 4 seconds into a long answer made Ollama log `stop: cancel task` and stop at 67 tokens, and one that left while the model was loading made it abort the load. The lab's tests check that the model's side of the connection closed. A browser can also leave during sign-in, before the route has begun. Its `close` event is past by then, and a listener added later never hears it, so the route also checks whether the response is already closed when it starts.

A hosted provider may bill for what it generated before it noticed. The lab can't know how much that is, so it charges a canceled call its prompt and the words that reached the browser, marked `estimated`. A try that times out or breaks off before its first token is charged the prompt too, since the model may have read it. One that the provider refused with an HTTP error, or that never reached it, costs nothing.

## Keeping the key

A model's key is a password that spends money. Four rules:

1. **On the server only,** read from its environment: `GEMINI_API_KEY`. Never in the repo, never in the browser's code, and never in a URL.
2. **One key per environment,** so a key leaked from a laptop can be revoked without touching production.
3. **Rotate it** when someone who had it leaves, or when it might have leaked: make a new one, deploy it, then delete the old one.
4. **Know its terms.** Gemini's free tier may use prompts to improve Google's products, and people may read some of them. Part V sends only public text, such as this book, to a free key.

## Paying for it

Every finished call reports its tokens: Ollama in `prompt_eval_count` and `eval_count`, Gemini in `usageMetadata`, which also counts cached input and thinking. The lab turns them into micro-dollars with Chapter 40's `costMicros`, and keeps one row per call in Postgres.

A budget needs a limit, and a place to enforce it. Four options:

| Limit | Example | Pros | Cons |
| --- | --- | --- | --- |
| Per request | `maxTokens: 400` | Stops one runaway answer | Nothing stops a user asking a thousand times |
| Per user per day, the lab's choice | 50,000 micro-dollars ($0.05) a user a day | Fair, and a bug or an abuser can't spend more than a day's worth | Needs a counter, and a race to prevent |
| Per organization per month | A team's monthly allowance | Matches how companies pay | One heavy user can spend everyone's month |
| At the provider | A spending cap on the billing account | The last line of defense | Stops every user at once, and only after the money is spent |

The lab's budget works like a hotel's hold on your card, or Chapter 33's seat holds: the most it can cost is set aside first, and settled when the stay is over. Before a call starts, `reserve` checks that what the user spent today, plus the most this call can cost, fits under their budget, and records a reservation for that much. The most it can cost is the prompt at one token per byte, since no token stands for less than a byte, plus 8 tokens a message for the chat template's markers (Chapter 40). It's counted once for each of the three tries, and the whole `maxTokens` answer is added once. When the call ends, `settle` replaces the reservation with the real cost. Step 6's question shows the gap. Its system message and prompt are 418 bytes in two messages, so `reserve` counts 418 + 2 × 8 = 434 tokens in, three times, and 400 out. At $0.25 and $1.50 per million, that's 325.5 + 600, rounded up to 926 micro-dollars. The call really used 134 and 22 tokens and cost 67. Each user's budget is a row in `ai_budgets`, made at their first call from `AI_DAILY_BUDGET_MICROS`: changing the variable later changes nothing for a user who has a row, so update the row to try a smaller budget.

Here is that question, and one user's day of such questions, with a budget of 3,000 instead of the lab's 50,000. The picture starts just after a refusal. Press **An answer ends**, then **Ask**: most of a hold comes back, and the next question fits.

![A running call holds the most it could cost](../images/ch41-budget-hold.png)

*[Click here to play with this interaction](../assets/ch41-budget-hold/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#45be3bb3-9b3b).*

Two requests from one user at once are Chapter 33's oversell again: both read "spent 0" and both reserve. So `reserve` locks the user's row in `ai_budgets` with `FOR UPDATE` before it reads, and the second request waits until the first has reserved. Budgets reset at midnight UTC, and a refusal is a 429 whose `Retry-After` counts the seconds until then. If the server crashes between the two steps, or a deploy stops it mid-answer, the reservation is never settled. So a user's next `reserve` first settles any of theirs older than 15 minutes, as failed, at all it had reserved: nobody can say what that call used, and the budget errs toward refusing rather than overspending.

A local model costs nothing per token, but a budget with a price of zero limits nothing. So the lab charges local models a *shadow price*: what the same tokens cost on `gemini-3.1-flash-lite` in December 2026, $0.25 per million in and $1.50 per million out. Google retires that model in May 2027, but its price stays as the yardstick, so your costs compare with the ones this book quotes. The budget then behaves as it will in production, and the usage table shows what a hosted model would have cost.

## What the lab builds

The lab adds two folders to the notes app, a migration and a page. In `models/`, you write `readLines` and `readSse`, and the Ollama adapter's `stream`; the Gemini adapter, the fake adapter and `modelFromEnv` are complete. In `ai/`, you write `reserve` and `settle` in `budget.mjs`, and `openStream` and `pipeEvents` in `ask.mjs`; the router around them is complete. The tests run every adapter against a fake model server that speaks Ollama's and Gemini's protocols, and streams, stalls, cuts off or refuses on cue, so no test calls a real model. `public/ask.html` asks from a browser. Chapter 43 streams its answers through these same functions.

## Read alongside

**Core, this week:**

- **AlgoMaster** AI Engineering: [Making Your First LLM API Call](https://algomaster.io/learn/ai-engineering/making-your-first-llm-api-call), [Streaming and Conversation Management](https://algomaster.io/learn/ai-engineering/streaming-and-conversation-management), [Rate Limiting and API Management](https://algomaster.io/learn/ai-engineering/rate-limiting-and-api-management) and [Designing for Reliability](https://algomaster.io/learn/ai-engineering/designing-for-reliability).
- **DDIA** chapter 4, "Dataflow Through Services: REST and RPC", page 131-136, above all its part on the problems with remote procedure calls, page 134-135; and chapter 8, "Timeouts and Unbounded Delays", page 281-284.
- **Free:** MDN's [Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events). Ollama's [Generate a chat message](https://docs.ollama.com/api/chat). Gemini's [streaming generated content](https://aistudio.google.com/api-reference/generate-content/stream-generate-content) reference, and its [troubleshooting](https://aistudio.google.com/docs/troubleshooting) page's retry strategy.

**Go deeper:**

- **AlgoMaster** AI Engineering: [The AI Gateway Pattern](https://algomaster.io/learn/ai-engineering/the-ai-gateway-pattern), [Latency Optimization](https://algomaster.io/learn/ai-engineering/latency-optimization), [Monitoring and Observability](https://algomaster.io/learn/ai-engineering/monitoring-and-observability), [Scaling AI Applications](https://algomaster.io/learn/ai-engineering/scaling-ai-applications) and [Handling Production Incidents](https://algomaster.io/learn/ai-engineering/handling-production-incidents).
- **Jordan has no life:** [Long Polling, Websockets, Server Sent Events - Who Wins?](https://www.youtube.com/watch?v=fIwOd4PToAY)
- **Stanford CS329Z:** lecture 2, "LLMs for Builders" (Chapter 40's), again for its last part. That part covers structured output (a reply held to a JSON schema), constrained decoding (allowing only the tokens that keep the reply valid) and context engineering (choosing what goes into the window): [slides](https://web.stanford.edu/class/cs329z/slides/lecture02.pdf), and its video from [the course page](https://cs329z.stanford.edu/).
- **Free:** the HTML standard's [server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html), which `readSse` follows. Ollama's [OpenAI compatibility](https://docs.ollama.com/api/openai-compatibility). Gemini's [libraries](https://aistudio.google.com/docs/libraries), with the `@google/genai` SDK, and its [API key](https://aistudio.google.com/docs/api-key) page on keeping a key safe. nginx's [proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html), on `proxy_buffering` and `X-Accel-Buffering`.
- **Kaggle:** the [5-Day Gen AI Intensive Course with Google](https://www.kaggle.com/learn-guide/5-day-genai), a free course from Google on generative AI.

## Lab

The lab extends the notes app, from the end of Chapter 38. It adds the `models/` and `ai/` folders, a migration, a page and the tests, with no new packages:

```bash
cp -R starters/ch41/. notes-app/
cd notes-app
node --test test/ch41.test.mjs
```

The starter has these files:

- `models/lines.mjs`: `readLines` and `readSse`, which you write
- `models/ollama.mjs`: the adapter's `stream`, which you write
- `models/errors.mjs`, `gemini.mjs`, `fake.mjs` and `index.mjs`: complete
- `ai/budget.mjs`: `reserve` and `settle`, which you write; `dayStart`, `secondsUntilReset`, `usageToday` and the SQL that settles abandoned calls, complete
- `ai/ask.mjs`: `openStream` and `pipeEvents`, which you write; the prompt, `browserSignal`, the error responses and the router, complete
- `ai/cost.mjs`: complete, with Chapter 40's `costMicros` and `chargeFor`, which works out what an ended call is charged
- `migrations/007_ai_usage.sql`, `public/ask.html` and `public/ask.js`: complete
- `test/ch41.test.mjs`: 23 tests, with Postgres; `test/fake-model-server.mjs`, the fake model server, complete

22 of the 23 tests fail at the start. The one that passes checks that an app without the new option has no ask route.

### Step 1: read a stream

Write `readLines` and `readSse` in `models/lines.mjs`:

```js
// Yields the lines of a stream of bytes (a fetch response's body, or any async iterable of
// Uint8Arrays), decoded as UTF-8, without their line ends. A line ends at \n, \r\n or \r, as
// server-sent events allow, and a \r\n split across two chunks is one line end, not two. A last line
// with no line end is yielded too; an empty stream yields nothing. A character split across chunks
// comes out whole: decode with { stream: true }, which keeps an unfinished character for the next
// chunk.
//
// TODO (Step 1).
export async function* readLines(body) {
  throw new Error('readLines: not written yet (Step 1)');
}
```

```js
// Yields the server-sent events of a stream of bytes, as the HTML standard parses them: { event, data,
// id }. A line "field: value" sets a field (one space after the colon is dropped; a line with no colon
// is a field with an empty value); "data" lines are joined with \n; a line starting with ":" is a
// comment; a blank line ends the event. An event is dispatched only if it had a data line. event is
// "message" unless an "event" line named it; id is the last "id" seen, which carries over to later
// events, or null. Other fields, such as "retry", are ignored. An event the stream ends in the middle
// of, with no blank line after it, is dropped.
//
// TODO (Step 1).
export async function* readSse(body) {
  throw new Error('readSse: not written yet (Step 1)');
}
```

```bash
node --test --test-name-pattern='readLines|readSse|Gemini' test/ch41.test.mjs
```

The tests feed each parser one byte at a time, the worst case, and again in odd pieces. When both pass, so does the Gemini adapter's test: the adapter is complete, and reads its events with your `readSse`. It also handles two things Gemini does quietly. Gemini sends an answer as a list of *parts* and marks those that hold its thinking, which the adapter leaves out of the text. And a prompt that Gemini's safety filters block comes back with a `blockReason` and no answer; the adapter makes that a `bad_request`, so the same prompt isn't sent again.

<details><summary>Hint 1: a buffer and a decoder</summary>

Keep one `TextDecoder` for the whole stream, and call `decoder.decode(chunk, { stream: true })` for each chunk; after the loop, `decoder.decode()` flushes anything left. Append the text to a buffer, then cut lines off its front with `/\r\n|\r|\n/` while it finds one. When a chunk ends with `\r`, remember it: if the next chunk starts with `\n`, that `\n` finishes the same line end.

</details>

<details><summary>Hint 2: an event</summary>

Collect `data` values in an array, and keep `event` and `id` as you read lines. At a blank line, dispatch if the array isn't empty, joining it with `\n`, then clear the array and the event name, but not the id. `line.indexOf(':')` finds the field; drop one space after the colon, if there is one.

</details>

### Step 2: the Ollama adapter

Read `models/errors.mjs` first. Its `ModelError` is how every adapter reports trouble: a `code`, such as `rate_limited` or `incomplete`, whether trying again could help (`retryable`), and how long the provider asked you to wait (`retryAfterMs`). Then write `stream` in `models/ollama.mjs`:

```js
    // POSTs to /api/chat with stream: true, the system message first, and options.num_predict set to
    // maxTokens, and yields the events above. Errors are ModelErrors: a response that isn't 2xx is
    // errorFromResponse's; a failure before any response is networkError's (so an abort rejects with
    // the signal's own reason); a line with an "error" field is model_error; a stream that ends, or is
    // cut off, before a line with "done": true is incomplete, and retryable. Blank lines are skipped,
    // and a line with empty content yields nothing.
    //
    // TODO (Step 2).
    async *stream({ system, messages, maxTokens = 512, signal }) {
      throw new Error('stream: not written yet (Step 2)');
    },
```

```bash
node --test --test-name-pattern='Ollama adapter' test/ch41.test.mjs
```

The tests check the request's body, each kind of error, a stream the server cuts off, and an abort: the fake server records whether your client closed the connection before the answer was finished.

<details><summary>Hint 1: errors from three places</summary>

Wrap the `fetch` in `try`, and throw `networkError(err, signal)` from its `catch`. Check `res.ok` before reading, and throw `errorFromResponse(res, await res.text().catch(() => ''))`: the status has arrived, so an error body that breaks off mustn't hide it. Wrap the reading loop in another `try`: in its `catch`, rethrow `signal.reason` if the signal is aborted, rethrow a `ModelError` as it is, and turn anything else, such as `TypeError: terminated` when the connection drops, into `incomplete`. After the loop, a stream with no `done` line is `incomplete` too.

</details>

### Step 3: the budget

Write `reserve` and `settle` in `ai/budget.mjs`:

```js
// Reserves estimateMicros of the user's budget for one call, and returns the ai_usage row's id (a
// string). In one transaction: create the user's ai_budgets row with dailyMicros if there is none,
// lock it with FOR UPDATE, so the user's other reservations wait for this one; settle the user's
// abandoned reservations (SETTLE_ABANDONED, with [userId, now]); read what the user has spent since
// midnight UTC (SPENT_TODAY), then call testHooks.afterSum(); if that plus estimateMicros is more than
// the row's daily_micros, roll back and throw a BudgetError whose retryAfterSeconds is
// secondsUntilReset(now); otherwise insert a 'reserved' row with reserved_micros = estimateMicros and
// started_at = now, and commit. On any other error, roll back and give the client back with the error.
//
// TODO (Step 3).
export async function reserve(pool, { userId, noteId = null, model, estimateMicros, dailyMicros = DEFAULT_DAILY_MICROS, now = new Date() }) {
  throw new Error('reserve: not written yet (Step 3)');
}
```

```js
// Settles a reservation: its status ('done', 'cancelled' or 'failed'), the tokens used, the cost, whether
// the usage was estimated, any error, and finished_at = now. Only a row still 'reserved' changes, so a
// second settle does nothing. Take any NUL character ('\0') out of error first: Postgres text can't
// hold one, and would refuse the whole update. Returns whether it changed the row.
//
// TODO (Step 3).
export async function settle(pool, id, { status, usage = {}, costMicros = 0, estimated = false, error = null, now = new Date() }) {
  throw new Error('settle: not written yet (Step 3)');
}
```

```bash
node --test --test-name-pattern='reserv' test/ch41.test.mjs
```

The concurrency test runs 8 reservations of 300 at once against a budget of 1,000, with a 40 ms pause between reading the total and deciding: exactly 3 must succeed. The test puts its pause in `testHooks.afterSum()`, which does nothing outside the tests. `SETTLE_ABANDONED`, above `reserve`, is complete: it settles the calls a crashed process left behind.

<details><summary>Hint 1: the transaction</summary>

`BEGIN`; `INSERT INTO ai_budgets ... ON CONFLICT (user_id) DO NOTHING`; `SELECT daily_micros FROM ai_budgets WHERE user_id = $1 FOR UPDATE`; then `SETTLE_ABANDONED` with `[userId, now]`, `SPENT_TODAY` with `dayStart(now)`, and `await testHooks.afterSum()`. If over, `ROLLBACK`, give the client back normally, and throw the `BudgetError`: the connection is healthy. If not, insert the row `RETURNING id`, `COMMIT`, and return the id as a string. For any other error, roll back and release the client with the error, as Chapter 4's `inTransaction` does.

</details>

### Step 4: open the stream

Write `openStream` in `ai/ask.mjs`. The *upstream call* in its comment is your server's request to the model:

```js
// Opens the model's stream and waits for its first event, retrying before anything has reached the
// browser. Each attempt gets its own AbortController, and the stream's signal is both it and signal,
// the browser's, so either can stop the upstream call. An attempt runs inside breaker.call (if there is
// a breaker, given signal), around withTimeout(firstTokenMs, given signal), whose timeout must abort the
// attempt's controller too; it takes model.stream({ ...prompt, maxTokens, signal }), gets its async
// iterator and awaits the first next(). A stream that ends with no event is a retryable ModelError
// 'incomplete'. Returns { iterator, first (the first event's value), abort(reason) (stops this attempt's
// upstream call) }.
// When an attempt fails: abort its controller, so its connection closes; if it had called model.stream
// and mayBeBilled(the error), call onUnanswered(model), so the caller can charge its prompt (an open
// breaker, or a browser gone before the call, never reaches the model); if signal is aborted, throw
// signal.reason; if the error isn't retryable, or this was attempt retries + 1, throw it. Otherwise wait
// and try again: the provider's Retry-After (err.retryAfterMs, or 0), plus backoffDelay(attempt, { baseMs,
// capMs, random, atLeastMs: that wait }), as Chapter 28's fetchWithRetry waits, through sleep(ms, signal).
// A Retry-After longer than maxWaitMs isn't waited for: throw the error at once, so the browser hears now.
//
// TODO (Step 4).
export async function openStream({ model, prompt, maxTokens, signal, breaker = null, firstTokenMs = 10_000, retries = 2, maxWaitMs = 5_000, baseMs = 200, capMs = 2_000, random = Math.random, sleep = pause, onUnanswered = () => {} }) {
  throw new Error('openStream: not written yet (Step 4)');
}
```

```bash
node --test --test-name-pattern='openStream' test/ch41.test.mjs
```

<details><summary>Hint 1: one attempt</summary>

```js
const controller = new AbortController();
const streamSignal = AbortSignal.any([signal, controller.signal]);
const call = () => withTimeout(async (timeoutSignal) => {
  timeoutSignal.addEventListener('abort', () => controller.abort(timeoutSignal.reason), { once: true });
  const iterator = model.stream({ ...prompt, maxTokens, signal: streamSignal })[Symbol.asyncIterator]();
  const first = await iterator.next();
  // ...
}, firstTokenMs, { signal });
```

`withTimeout` gives up on the call, but only aborting the attempt's controller closes the connection; the listener ties the two together. For `onUnanswered`, set a flag as the inner function starts: a try that fails without it, such as one an open breaker refused, never reached the model. `mayBeBilled`, above the function, is complete.

</details>

<details><summary>Hint 2: the wait</summary>

`const asked = err.retryAfterMs ?? 0`. If `asked > maxWaitMs`, throw. Otherwise `await sleep(asked + backoffDelay(attempt, { baseMs, capMs, random, atLeastMs: asked }), signal)`: with `random` returning 0.5 and a 1-second `Retry-After`, that's 1,500 ms.

</details>

### Step 5: stream it to the browser

Write `pipeEvents` in `ai/ask.mjs`:

```js
// Streams an opened answer to the browser, and returns how it ended: { status, usage, finishReason,
// text, error }. First it sends the status line and headers: 200, Content-Type text/event-stream,
// Cache-Control no-cache, and X-Accel-Buffering no (so a proxy such as nginx doesn't hold the events
// back), and flushes them. Then each text event becomes a token event, writeEvent(res, 'token', { text }),
// and text collects the answer so far. Every next() after the first must arrive within idleMs, through
// withTimeout(idleMs, given signal). It returns:
//   { status: 'done', usage, finishReason, text } at the done event; it writes no event for it
//   { status: 'cancelled', text } when signal (the browser leaving) aborts
//   { status: 'failed', error, text } when the model errs, or stalls: a ModelError 'stalled'
// When it gives up on a next(), it calls opened.abort(the error) to close the upstream connection, and
// handles the abandoned next()'s rejection too: withTimeout's race already does, but saying so here
// keeps it handled if that ever changes.
//
// TODO (Step 5).
export async function pipeEvents({ res, opened, idleMs = 15_000, signal }) {
  throw new Error('pipeEvents: not written yet (Step 5)');
}
```

Then give `createApp` an `ai` option, in `app.mjs`. Add it to the options, and mount it after Chapter 36's attachments:

```js
export function createApp({ store, auth, log = console.log, allowedOrigins = [], queue = null, idempotency = null, telemetry = null, rateLimit = null, concurrency = null, attachments = null, ai = null }) {
```

```js
  if (ai) { // Chapter 41: /notes/:id/ask is behind sign-in already; /ai too
    app.use('/ai', auth.requireUser);
    if (rateLimit?.requests) app.use('/ai', rateLimit.requests);
    app.use(ai);
  }
```

And in `server.mjs`, build it when `AI=true`, and pass it to `createApp`:

```js
import { modelFromEnv } from './models/index.mjs';
import { askRouter } from './ai/ask.mjs';
```

```js
// Chapter 41: questions about a note, answered by the model MODEL_PROVIDER names, within a daily budget.
const ai = process.env.AI === 'true'
  ? askRouter({ pool, store, model: modelFromEnv(), dailyMicros: Number(process.env.AI_DAILY_BUDGET_MICROS ?? 50_000), log: (message) => logger.warn(message) })
  : null;
```

```js
  log: (message) => logger.warn(message), telemetry: { tracer: otel.tracer, meter: otel.meter, logger }, rateLimit: limits, concurrency, attachments, ai,
```

```bash
node --test test/ch41.test.mjs
```

All 23 pass. The route tests stream an answer through the real route, leave partway and check that the model's connection closed, make the model fail before its first token and after it, let it stall, and spend a budget to its end.

<details><summary>Hint 1: a next() that never comes</summary>

Start `const next = opened.iterator.next()` before you wait for it, then `await withTimeout(() => next, idleMs, { signal })`. If that throws, the `next` promise is still pending: call `opened.abort(error)` to close the connection, and `next.catch(() => {})` so its rejection, when the abort reaches it, is handled: `withTimeout`'s race already handles it, and the line says so where it matters.

</details>

### Step 6: ask a real model

Migrate, then start the app with the route on, against Ollama's Gemma 4 E2B, as Chapter 27 started it:

```bash
DATABASE_URL=postgres://localhost/notes_dev node migrate.mjs
AI=true MODEL_PROVIDER=ollama SECURE_COOKIES=false DATABASE_URL=postgres://localhost/notes_dev node server.mjs
```

In another terminal, sign up, add a note, and ask about it. `-N` makes curl print each event as it arrives:

```bash
curl -s -c jar -H 'content-type: application/json' -d '{"email":"ada@example.com","password":"correct horse battery staple"}' localhost:8080/auth/signup
NOTE=$(curl -s -b jar -H 'content-type: application/json' -d '{"title":"Trip to Lisbon","body":"Flight TP 1351 leaves at 07:40 on 3 May. Hotel: Casa do Rio, 4 nights."}' localhost:8080/notes | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
curl -N -b jar -H 'content-type: application/json' -d '{"question":"When does the flight leave?"}' localhost:8080/notes/$NOTE/ask
curl -s -b jar localhost:8080/ai/usage
```

On this book's cloud machine, the answer arrived as 21 token events, among them each digit of "1351" and "07:40" on its own, as Chapter 40 measured. The `done` event reported 134 input tokens, 22 output tokens and 67 micro-dollars at the shadow price, and `/ai/usage` showed the same 67. Then open `http://localhost:8080/ask.html`, and sign in from DevTools' console, since the account so far lives only in curl's cookie jar:

```js
await fetch('/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'ada@example.com', password: 'correct horse battery staple' }) });
```

Paste the note's id, ask, and click Stop partway through a second question: `SELECT status, estimated, cost_micros FROM ai_usage` shows it `cancelled`.

To try Gemini instead, [make a key](https://aistudio.google.com/docs/api-key) in AI Studio, Google's site for trying its models and managing their keys. Read it into the shell rather than typing it on a command line, so it stays out of your shell history (`read -rs` shows nothing as you paste), then start the app:

```bash
read -rs GEMINI_API_KEY && export GEMINI_API_KEY
AI=true MODEL_PROVIDER=gemini SECURE_COOKIES=false DATABASE_URL=postgres://localhost/notes_dev node server.mjs
```

Ask only about notes with public text: on the free tier, Google may use them. The default model is `gemini-3.5-flash-lite`. If Google has retired it by the time you get here, set `MODEL_NAME` to a newer one and add its price to `PRICES` in `models/index.mjs`: a model with no price there stops the app at its start, because nothing could be budgeted.

## Break it

1. **Decode each chunk alone.** In `readLines`, call `decoder.decode(chunk)` without `{ stream: true }`. The first test fails: `'h��llo w��rld ����'` instead of `'héllo wörld 🚀'`. Each character split across chunks became two or four replacement characters.
2. **Read the budget without the lock.** In `reserve`, drop `FOR UPDATE`. The concurrency test fails with `three reservations of 300 fit in 1000, but 8 were made: lock the budget row while you read and decide`.
3. **Retry without waiting.** In `openStream`, wait only `backoffDelay(attempt, { baseMs, capMs, random })`, without the provider's `Retry-After`. The retry test fails with `1,000 ms asked for, plus jitter spread over at least as long: 0.5 × 1,000`: it waited `[50]`, not `[1500]`.
4. **Give a cold model too little time.** In `server.mjs`, pass `firstTokenMs: 500` to `askRouter`, run `ollama stop gemma4:e2b-it-q4_K_M` to unload the model, restart the app and ask again with `curl -i -N`. After three tries of half a second each, curl shows `HTTP/1.1 504 Gateway Timeout` and the body `{"error":{"code":"model_timeout","message":"the model took too long"}}`. The app's log shows the error itself, `the model failed: timed out after 500 ms`, from your Chapter 38 `withTimeout`. The call is settled `failed`, charged its prompt three times and marked `estimated`: the app can't tell that the model never got as far as reading it. Put the line back.

## Check

**1. Why does the route wait for the model's first token before sending any response?**

<details><summary>Answer</summary>

The status line goes out with the first byte, and can't change afterward. Until the first token arrives, the call can still fail in ways the browser should hear as an HTTP status: a 503 with `Retry-After` when the model is busy or the breaker is open, a 504 when it was too slow. A 502 means it answered with an error, such as a model that isn't pulled. Once a token has been sent, the status was 200, so any later failure has to be an `error` event inside the stream.

</details>

**2. The model's connection drops after a few words have reached the browser. Why doesn't the route retry?**

<details><summary>Answer</summary>

A retry starts a new answer from the beginning. The browser already shows the first words, so it would see them twice, or a different answer spliced onto the first, and the prompt and those words would be paid for twice. Before the first token, nothing has reached the user, so a retry is invisible to them. After it, the honest thing is an error event, and the user can ask again.

</details>

**3. What happens, step by step, when a user closes the tab while an answer is streaming?**

<details><summary>Answer</summary>

The browser closes its connection. Node notices that the response closed before it was finished and fires its `close` event, and the route aborts its `AbortController`. The model's stream was given a signal that includes that controller's, so `fetch` closes its connection to the model, and Ollama stops writing. `pipeEvents` returns `cancelled`, and the route settles the call as `cancelled`, charged the prompt and the words that arrived, marked estimated.

</details>

**4. Two requests from the same user arrive together, each able to cost up to $0.03, and $0.04 of the user's $0.05 budget is left. What stops both from being let through?**

<details><summary>Answer</summary>

`reserve` locks the user's `ai_budgets` row with `FOR UPDATE` before it reads what was spent. The first request takes the lock, sees $0.01 spent, reserves $0.03, and commits. The second waits for the lock, then sees $0.04 spent, and $0.04 plus $0.03 is over $0.05, so it gets a 429. Without the lock, both read $0.01 spent before either inserts, and both are let through.

</details>

**5. Why charge a local model, which costs nothing per token, a shadow price?**

<details><summary>Answer</summary>

A budget with a price of zero limits nothing, so the code that protects you in production would never run in development, and its bugs would wait for real money to show up. A shadow price makes the budget trip, the 429 appear and the usage table fill as they will with a hosted model. It also shows what the feature would cost if you moved it to one.

</details>

## Hard problems

**1. Resume an answer.** Give each token event an `id:` line, and keep each answer's events in Redis for a minute as they arrive. When a browser reconnects with `Last-Event-ID`, send the rest from Redis instead of asking the model again. `EventSource` sends that header by itself (Chapter 31); a page that reads the stream with `fetch`, as this one does, must keep the last id and send it. Done when a test drops the connection after 5 tokens, reconnects, and gets exactly the remaining tokens, with the model called once.

<details><summary>Answer</summary>

The model must keep streaming into Redis after the browser leaves, for a short time, so the route can't abort the model the moment the response closes: it waits a few seconds for a reconnect first. That's Chapter 31's resend-on-reconnect, one level up, and its trade-off: resuming costs a little model time spent on nobody, in exchange for not paying for the whole answer twice. The event ids must be unique per answer, such as the answer's id and a sequence number.

</details>

**2. Fall back to another model.** When the breaker for Ollama is open, answer with Gemini, or the reverse, and say in the `done` event which model answered. Done when a test opens one breaker and the next question is answered by the other model, its cost at the other model's price.

<details><summary>Answer</summary>

Each model needs its own breaker, or one model's failures would stop the other. The budget must reserve at the more expensive model's price, since the fallback might be the one that answers. And the answers differ: a fallback to a weaker or a different model is a product decision, so it belongs where Chapter 44's evals (a fixed set of questions, with every answer scored) can measure it.

</details>

**3. Cheap requests first.** Under Chapter 28's concurrency limit, a question to a model holds its slot for seconds, and `defaultPriority` counts every POST under `/notes` as critical. Write a priority function that makes `POST /notes/:id/ask` low priority and keeps the rest of `defaultPriority`. Done when a test fills the limit with slow asks and a note's GET still gets a slot.

**4. Cache answers.** Answer a question asked before about the same note from a cache, keyed by the note's id, its `updatedAt` and the question normalized (trimmed, lowercased). Done when a repeat question is answered with no model call and costs nothing, and an edit to the note makes the next answer new; your write-up says when a cache of model answers is wrong even with a correct key.

<details><summary>Answer</summary>

Including `updatedAt` in the key makes an edit invalidate every cached answer about the note, as Chapter 36's content-hashed names did for files. A cache is still wrong when the answer should differ between users or over time, such as "what's due this week", and when the model or the prompt changes, so the model's name and a prompt version belong in the key too. Matching questions that mean the same but are worded differently is a *semantic cache*, which needs Chapter 42's embeddings and risks answering a slightly different question.

</details>

**5. Stream through nginx.** Run the app behind Chapter 13's nginx, and ask through it with `curl -N`. Then remove the `X-Accel-Buffering` header and ask again. Done when your write-up shows, with timestamps, the events arriving one by one with the header and all at once without it, and names the nginx setting that does the same for every response.

<details><summary>Answer</summary>

nginx buffers responses from its upstream by default, so the events wait in its buffer until it's full or the response ends. `X-Accel-Buffering: no` turns that off for one response; `proxy_buffering off;` in the location does it for all of them. A long answer also needs `proxy_read_timeout` longer than the longest gap between events, or nginx cuts the stream itself.

</details>

## Write-up

In `notes/ch41.md`, write three things. First, the life of one question, from the browser's POST to the settled row, as a numbered list in your own words, with the three deadlines and where each one sits. Second, a table of what you saw in Step 6: time to the first token on a cold and on a warm model, the tokens, and the cost at the shadow price. Third, what each status your route can answer means to the page, and what the page should do with it.

## At work

For a feature at work that calls a model, or any slow third-party API:

1. Find where its key lives, who can read it, and how it would be rotated.
2. Find its deadlines and retries, and whether a retry could repeat something the user already saw or paid for.
3. Find what stops it when the user leaves, and what limits what one user can spend.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a key in a browser bundle, a repository or a URL, report it through your team's usual channel, never in this repo.
