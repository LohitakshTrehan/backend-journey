# Estimate: <your feature>

<One sentence: the question this estimate answers.>

## Assumptions

| Input | Value | Why |
| --- | --- | --- |
| `onlineUsers` | | |
| `secondsBetweenQuestions` | | |
| `promptTokens` | | |
| `sharedTokens` | | |
| `outputTokens` | | |
| `tokensPerSecond` | | |
| `efficiency` | | |
| `targetUtilization` | | |
| `spares` | | |

`promptTokens` is the whole prompt, the shared start included. For a system message of 3,000 tokens that's the same for everyone, and 500 more that differ, write 3500 for `promptTokens` and 3000 for `sharedTokens`.

Work out each claim by hand first, then add it below and run `node check.mjs` on this file. The names to claim are `questionsPerSecond`, `usersPerGpu`, `answering`, `writingGpus`, `readingGpus` and `gpus`. The checker always counts H100s running Llama 3.1 8B; for another GPU or model, call `plan` yourself.

```json
{
  "inputs": {
    "onlineUsers": null,
    "secondsBetweenQuestions": null,
    "promptTokens": null,
    "sharedTokens": null,
    "outputTokens": null,
    "tokensPerSecond": null,
    "efficiency": null,
    "targetUtilization": null,
    "spares": null
  },
  "claims": {}
}
```

## The arithmetic

## What the numbers change
