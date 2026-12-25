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
