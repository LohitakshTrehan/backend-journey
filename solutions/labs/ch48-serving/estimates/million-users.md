# Estimate: an assistant for a million people at once

How many GPUs answer a million people who all have the assistant open? Check the numbers with `node check.mjs estimates/million-users.md`.

## Assumptions

| Input | Value | Why |
| --- | --- | --- |
| `onlineUsers` | 1,000,000 | The question |
| `secondsBetweenQuestions` | 120 | A guess: people read the answer and think before they ask again. Measure it when you can: every number below follows it |
| `promptTokens` | 2,000 | The system message, the notes it searched, and the last few turns |
| `sharedTokens` | 1,000 | The system message is the same for everyone, and comes first, so the cache holds it once |
| `outputTokens` | 400 | About 300 words |
| `tokensPerSecond` | 25 | Faster than people read, so nobody waits for the next word |
| `efficiency` | 0.5 | A guess: a real server reaches half the speed of the arithmetic. Put in the share you measured |
| `targetUtilization` | 0.7 | Chapter 25's rule: past it, queues grow quickly |
| `spares` | 0 | Left out here, to keep the arithmetic short |

The model is Llama 3.1 8B in 16 bits, on H100 GPUs, as in `gpu.mjs`.

```json
{
  "inputs": {
    "onlineUsers": 1000000,
    "secondsBetweenQuestions": 120,
    "promptTokens": 2000,
    "sharedTokens": 1000,
    "outputTokens": 400,
    "tokensPerSecond": 25,
    "efficiency": 0.5,
    "targetUtilization": 0.7,
    "spares": 0
  },
  "claims": {
    "questionsPerSecond": 8333,
    "usersPerGpu": 161,
    "answering": 133000,
    "writingGpus": 825,
    "readingGpus": 270,
    "gpus": 1565
  }
}
```

## The arithmetic

- **Questions:** 1,000,000 people ÷ 120 seconds = 8,333 a second.
- **Answers that fit on one GPU:** 90% of 80 GB, less 16 GB of weights, leaves 56 GB. At 128 KiB a token that's about 427,000 tokens. The shared 1,000 are stored once, and each answer needs 1,400 of its own: 304.
- **Answers it can keep fast enough:** 25 tokens a second is a pass of 40 ms. At half the arithmetic's speed, that's 20 ms of arithmetic. The weights take 4.8 of them, and each answer's 2,400 tokens of cache take 0.094: (20 - 4.8) ÷ 0.094 = 161. So speed sets the limit, not memory.
- **Answers being written:** at that speed each takes 400 ÷ 25 = 16 seconds, so 8,333 × 16 = about 133,000 at any moment, when every GPU is full (Little's law).
- **GPUs writing:** 133,000 ÷ 161 = about 825.
- **GPUs reading:** 8,333 × 1,000 new prompt tokens = 8.3 million a second. Each takes 2 operations for each of 8 billion weights, so 1.3 × 10^17 operations a second, on GPUs that do 9.9 × 10^14 and reach half of it: about 270.
- **GPUs to run:** (825 + 270) ÷ 0.7 = 1,564.3, rounded up: 1,565.

## What the numbers change

- **It's as good as its two guesses.** Time between questions and efficiency decide it, and neither is measured yet.
- **A question every 10 minutes instead of 2** needs a fifth of the GPUs. **A server that reaches all of the arithmetic's speed** needs about half.
- **Speed is the limit, so cutting the cache each answer fetches helps twice.** Shorter prompts, or a model with fewer sets of keys and values, make every pass faster and every conversation smaller.
