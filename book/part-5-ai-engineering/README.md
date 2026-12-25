# Part V · AI engineering

Part V is about building features on large language models: how a model reads and writes, calling one from a backend, searching by meaning, answering from your own documents with sources, and measuring whether any of it works. Each chapter explains every option it discusses with an example and its pros and cons, and builds one of them in its lab. The labs run small models on your own laptop, through Ollama, with Gemini as the large model to compare against. Part V runs from week 51 to week 62.

It ends when you pitch an AI feature for your own product, built on what the chapters taught. Then its last chapter works out what serving that feature to a million people would take.

This is the notes app at the end of Chapter 47. An *embedding* is a list of numbers that stands for a text's meaning, and an *MCP* server lets other AI programs use your tools. *RAG*, retrieval-augmented generation, searches your documents first and has the model answer from what it found. *Fine-tuning* trains a model further on your own examples. Press **Back** to take it apart, a chapter at a time.

![The path of a question, and the chapter that adds each part](../images/part-5-map.png)

*[Click here to play with this interaction](../assets/part-5-map/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#c299ceb3-62ab).*

| Chapter | Estimated hours | Week |
| --- | --- | --- |
| [40 · How LLMs work](40-how-llms-work.md) | 7–9 | 51 |
| [41 · Calling models from a backend](41-calling-models-from-a-backend.md) | 7–9 | 52 |
| [42 · Embeddings and vector search](42-embeddings-and-vector-search.md) | 8–10 | 53–54 |
| [43 · RAG pipelines](43-rag-pipelines.md) | 8–10 | 55 |
| [44 · Evals](44-evals.md) | 8–10 | 56 |
| [45 · Prompting, RAG or fine-tuning?](45-prompting-rag-or-fine-tuning.md) | 8–10 | 57 |
| [46 · Tool use and agents](46-tool-use-and-agents.md) | 12–16 | 58–59 |
| [47 · Shipping AI features](47-shipping-ai-features.md) | 12–16 | 60–61 |
| [48 · Serving models at scale](48-serving-models-at-scale.md) | 8–10 | 62 |

Chapter 42 takes two weeks: vector search in the first, then hybrid search. Chapter 46 takes two as well (the agent, then MCP and agent evals), and so does Chapter 47 (guardrails and fallbacks, then the rollout, the browser and the pitch). Chapters 40, 41, 43 to 45 and 48 run a little over a 6 to 8 hour week. The labs of Chapters 40 and 48 stand alone, in `labs/ch40-llm/` and `labs/ch48-serving/`; the labs of Chapters 41 to 47 extend the notes app in `notes-app/`.

The labs run models on your laptop through Ollama: Gemma 4 E2B as the main model, EmbeddingGemma for search, Gemma 4 E4B to compare and as Chapter 44's judge, and Qwen3 4B to compare. Load one at a time, plugged in. Chapter 45 fine-tunes Gemma 3 1B with MLX, Apple's machine learning library for its own chips. Tests never call a real model: a fake model server stands in, so every suite runs offline and gives the same result every time, and checks against a real model run only when you ask for them. Gemini, through a free key from AI Studio, is the large model to compare against, and can grade Chapter 44's answers in place of E4B, a judge from the same family as the model it grades (Chapter 44 explains why that needs checking). Its free tier may use your prompts to improve Google's products, so only public text, such as this book, goes to it.
