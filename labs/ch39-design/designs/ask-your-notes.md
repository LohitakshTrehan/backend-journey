# Design: Ask your notes

Status: draft
Author: a full-stack engineer on the notes team
Reviewers: the notes app's tech lead, security, privacy, the reliability team, product

## Context and scope

The notes app has 10 million daily users (Chapter 25's estimate). Users keep years of notes, and find things in them with search (Chapter 35), which matches words, not meaning, and answers with notes, not with the fact they hold. Users ask for a way to ask a question and get the answer, with the notes it came from.

The pieces exist. Chapter 42's vectors service and Chapter 35's search service index every note, fed by Chapter 26's events, and Chapter 43's pipeline retrieves, re-ranks and answers with citations. Chapter 41's route streams answers within a daily budget, Chapter 44's evals measure retrieval and answers, and Chapter 47's guards screen, redact, check grounding and fall back. This doc covers shipping them as one feature, "Ask your notes", to every user: what runs where, what it costs, how it fails, and how it rolls out. It doesn't cover agents that change notes (Chapter 46), or sharing answers.

## Goals and non-goals

### Goals

- A user asks a question in their own words and gets an answer from their own notes, with every claim cited, or "I couldn't find an answer your notes support".
- At least 85% of answerable questions in the eval set answered correctly and faithfully, and at least 90% of off-topic ones refused, before each step of the rollout.
- No email address, phone number, card number, IP address, Social Security number or key, in a shape the redactor knows, reaches a hosted model, and no note text reaches one without the user's consent.
- The feature can be turned off for everyone within 10 seconds, without a deploy.

### Non-goals

- Answers from anything but the user's own notes: no web search, no other users' notes.
- Taking actions: the feature answers; it doesn't create, edit or tag notes.
- Questions about attachments' contents: images and PDFs are indexed by name only.

## Requirements

### Functional

- `POST /ai/answer` takes a question of 1 to 500 characters and streams an answer with numbered citations, then the sources, then whether the answer was supported.
- Every answer can be rated up or down, with a reason for a thumbs down.
- A user can turn the feature off for their account, and see that their notes then never reach a language model (search, Chapter 35's and Chapter 42's, still indexes them).

### Non-functional

- Latency: the first token within 3 s at p95, and the whole answer within 20 s at p95, measured at the server.
- Availability: 99.5% of questions over 30 days get an answer or an honest "unavailable, here are the notes that matched", never an error page.
- Scale: 500,000 users asking a day at launch, 3 questions each, and twice that within a year.
- Cost: under $0.003 per question in model calls, at launch volume.

## Estimates

The numbers below model the serving tier: each question is one model call, a read in Chapter 25's model. Answers are logged too, but those writes are cheap and counted separately below, so the model's writes are 0.

```json
{
  "inputs": {
    "dailyActiveUsers": 500000,
    "readsPerUser": 3,
    "writesPerUser": 0,
    "peakFactor": 3,
    "bytesPerWrite": 0,
    "bytesPerRead": 6000,
    "years": 1,
    "replication": 3,
    "hotFraction": 0.05,
    "perServerPerSecond": 1.5,
    "targetUtilization": 0.7,
    "spares": 2
  },
  "claims": {
    "readsPerSecond": 17.4,
    "peakReadsPerSecond": 52,
    "peakEgressBytesPerSecond": "312 KB/s",
    "cacheBytes": "450 MB",
    "servers": 52
  }
}
```

Half a million users is 5% of the 10 million daily users, asking 3 questions each: 1.5 million questions a day, about 17 a second, 52 at the evening peak. Each returns about 6 KB of answer and sources (`bytesPerRead`). Three numbers change the design:

- **Model servers.** One GPU server answering with Gemma 4 E2B, batching requests, handles about 1.5 answers a second at a 10-second answer (an assumption: measure it with a load test before buying anything). At the peak that's 35 servers' worth; run at 70%, 50, and with two spares, 52.
- **Tokens.** Each question sends about 2,300 tokens (five sources of about 400 tokens, the instructions and the question) and gets about 200 back: 3.5 billion input tokens and 300 million output tokens a day.
- **Cost.** On a hosted model at Gemini 3.1 Flash-Lite's December 2026 prices, $0.25 per million input tokens and $1.50 per million output, that's about $860 and $450 a day: $1,310 a day, about $0.0009 a question. Fifty-two GPU servers at an assumed $0.70 an hour each cost about $870 a day, $0.0006 a question, but run whether or not anyone asks. Logging every answer adds 1.5 million rows of about 3 KB a day: 4.5 GB a day, 1.2 TB over 90 days with three copies.

## Design

### Overview

1. **Behind a flag.** Every request checks the `ask-notes` flag for the user (Chapter 47's flags): off, and the route doesn't exist for them.
2. **Retrieve and screen.** The question goes through Chapter 43's hybrid search and cross-encoder. Passages that look like instructions to the model are withheld from the prompt and listed for the user. At most five passages above the evidence threshold become the sources; none, and the answer is "your notes don't cover that", with no model call.
3. **Answer, with a fallback.** The prompt goes to the first model in a chain: the self-hosted E2B pool, then a hosted model with personal data redacted, then no model, with the matching notes shown instead. Each link has a circuit breaker, so a pool that's down is skipped at once.
4. **Check, then show.** The answer streams as it's written. When it ends, every sentence is checked against the sources it cites, numbers included; an unsupported answer is replaced by a refusal.
5. **Learn from it.** Each answer is logged for 90 days, rated answers become labels for the eval's judge, and every model call is a span with its tokens and cost.

### API

- `POST /ai/answer` `{ question }`: `text/event-stream` with `token` events, then `sources`, `grounding` and `done` (with the answer's id); or JSON `{ answer: null, reason }` when there's nothing to stream.
- `POST /ai/answers/:id/feedback` `{ rating, reason?, comment? }`: 204.
- `POST /ai/sources` and `POST /ai/answers/:id/device`: the same feature for a browser that answers on the device with Gemini Nano.
- `POST /ai/notes/:id/suggest`: a title, tags and dates suggested for a note, behind a flag of its own (`suggest-fields`).

### Data model

- `feature_flags (name, enabled, percent, allow, updated_at)`.
- `ai_answers (id, user_id, question, answer, outcome, sources, model, grounded, created_at)`, deleted after 90 days.
- `ai_feedback (answer_id, user_id, rating, reason, comment, created_at)`, one per user per answer.
- `ai_usage` and `ai_budgets`, from Chapter 41.
- `ai_preferences (user_id, enabled, hosted_consent, consented_at)`: a user who turned the feature off, and whether they agreed to the hosted fallback, and when.

### Flows

- **The main path.** Flag, the user's preferences (off means a 404, as a flag that is off; no consent leaves the hosted link out of their chain), budget reservation, retrieval, screening, the first model that answers, the grounding check, the log, the settled budget.
- **The local pool is down.** Its breaker opens once half or more of at least ten calls in ten seconds have failed; every question then goes to the hosted model, redacted, until a probe succeeds.
- **Every model is down.** The user gets the matching notes, labeled as search results, and the outcome `search_only` is logged and alerted on.
- **The user leaves mid-answer.** The model call is aborted, and the budget is charged for what was generated.

## Alternatives considered

### A hosted model only

Every question goes to a hosted model, redacted.

- Pros: no GPU servers to run; the strongest models; cost follows use.
- Cons: about $1,310 a day at launch, growing with use; every question's notes leave for a third party, even redacted; an outage there is an outage here.
- Why not: users asked that their notes stay with us, and the self-hosted pool costs about a third less at launch volume.

### A fine-tuned small model, without retrieval

A small model trained on each user's notes answers from its weights.

- Pros: short prompts, so cheaper and faster answers.
- Cons: one model per user, retrained on every edit; Chapter 45 found fine-tuning poor at facts; no sources to cite.
- Why not: answers must cite their notes and reflect today's edits.

### An agent that searches as often as it likes

Chapter 46's agent with read-only tools answers each question.

- Pros: finds answers one search misses.
- Cons: several model calls a question, so several times the cost and the time to the first token.
- Why not: the 3-second first-token goal; keep it for a later "research" mode.

## Cross-cutting concerns

### Security and privacy

- Prompts to a hosted model are redacted first: email addresses, phone numbers, card numbers, IP addresses, Social Security numbers and keys become placeholders, restored in the answer. Names and addresses aren't caught by patterns, so the hosted link also needs the user's consent, asked once.
- Retrieved text is screened and fenced; answers are rendered as text, with every image and every link to another site removed, so an injected instruction has no channel the design offers to send data out.
- Logs keep questions and answers for 90 days; deleting an account deletes them. Files exported to calibrate the judge are deleted once it's calibrated; the labels kept hold only ids, hashes and grades. Spans never hold prompt or answer text.

### Reliability

- The SLO: 99.5% of questions answered or honestly degraded, over 30 days, alerted on burn rate as in Chapter 38.
- A circuit breaker per model link, and a deadline to the first token of 6 s, twice the p95 goal, so a hung pool trips its breaker within seconds. The lab's 30 s is for a laptop's CPU; at 52 questions a second, 30 s would hold about 1,560 requests before the first one timed out.
- The kill switch turns the feature off within the flags cache's 5 seconds, on every server.

### Observability

- Metrics: questions a second, time to the first token at p50 and p95, outcomes (answered, refused, no evidence, search only, failed), thumbs down per 100 answers, and cost per user a day.
- One span per model call, with its provider, model, tokens, cost and time to first token, inside the request's trace.
- The eval set runs nightly against production's settings, with Chapter 44's gate.

### Cost

- About $0.0006 to $0.0009 a question at launch, from the estimates, under the $0.003 target.
- A daily budget per user caps any one user at $0.05 a day.
- A semantic cache for repeated questions could save model calls, but how many questions repeat is unknown until measured (the hot fraction above sizes the cache, not the hits): worth building only once the eval measures its wrong answers (Chapter 44's Hard problem 4).

## Rollout

1. The team only, with the flag's allow list, for two weeks of dogfooding; fix what they rate down.
2. 1% of users for a week, then 10%, then 50%, then everyone, each step only while the eval gate passes and the outcomes, first-token latency and thumbs down stay within their thresholds.
3. The hosted fallback starts off; it's turned on only after the consent screen ships.
4. To roll back, pull the kill switch: the feature disappears, nothing else changes, and the logs stay until their 90 days end.

## Open questions

- Is 1.5 answers a second per GPU server right? Load-test the pool before ordering 52 servers.
- Should users who never answer the consent question get the hosted fallback, or the search results?
- Should the evidence threshold differ for users with few notes, who are refused more often?
