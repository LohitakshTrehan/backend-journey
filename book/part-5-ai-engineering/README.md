# Part V · AI engineering

Part V is about building features on large language models: how a model reads and writes, calling one from a backend, searching by meaning, answering from your own documents with sources, and measuring whether any of it works. Each chapter explains every option it discusses with an example and its pros and cons, and builds one of them in its lab. The labs run small models on your own laptop, through Ollama, with Gemini as the large model to compare against. Part V runs from week 50 to week 58.

It ends when you pitch an AI feature for your own product, built on what the chapters taught.

| Chapter | Estimated hours | Week |
| --- | --- | --- |
| [40 · How LLMs work](40-how-llms-work.md) | 7–9 | 50 |
| [41 · Calling models from a backend](41-calling-models-from-a-backend.md) | 7–9 | 51 |
| [42 · Embeddings and vector search](42-embeddings-and-vector-search.md) | 8–10 | 52–53 |
| [43 · RAG pipelines](43-rag-pipelines.md) | 8–10 | 54 |
| [44 · Evals](44-evals.md) | 8–10 | 55 |
| 45 · Prompting, RAG or fine-tuning? | 6–8 | 56 |
| 46 · Tool use and agents | 6–8 | 57 |
| 47 · Shipping AI features | 6–8 | 58 |

Chapter 42 takes two weeks: vector search in the first, then hybrid search. Chapters 40, 41, 43 and 44 run a little over a 6 to 8 hour week, and Chapters 45 to 47 are estimated at 6 to 8 hours each until they're written. Chapter 40's lab stands alone in `labs/ch40-llm/`; the labs of Chapters 41 to 44 extend the notes app in `notes-app/`.

The labs run models on your laptop through Ollama: Gemma 4 E2B as the main model, EmbeddingGemma for search, Gemma 4 E4B to compare and as Chapter 44's judge, and Qwen3 4B to compare. Load one at a time, plugged in. Tests never call a real model: a fake model server stands in, so every suite runs offline and gives the same result every time, and checks against a real model run only when you ask for them. Gemini, through a free key from AI Studio, is the large model to compare against, and can grade Chapter 44's answers in place of E4B, a judge from the same family as the model it grades (Chapter 44 explains why that needs checking). Its free tier may use your prompts to improve Google's products, so only public text, such as this book, goes to it.
