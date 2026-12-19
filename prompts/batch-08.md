# Master prompt: batch 8, Part V Chapters 40 to 44

Written 2026-12-19, at the end of the session that audited Part IV and planned batch 8. Paste it into a new session, or say "Read `prompts/batch-08.md` and do it".

## The job

Write batch 8 of *From the Browser Down* completely: Chapters 40 to 44, the first five chapters of Part V (AI engineering), and the Part V page. "Completely" means, for each chapter, the doc tab, the lab (starter and tests), the reference solution on `reference-solutions`, the export to `book/`, ERRATA and `CLAUDE.md`. Commit and push each chapter once it is finished, so a hard stop loses little. Then run the batch's reviews.

Read `CLAUDE.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, and every decision. The two decisions for this batch are "Batch 8's models" and "Timeline +1 week, and Part V's batches" (both 2026-12-19). This prompt adds what `CLAUDE.md` doesn't hold.

## Standing rules (the owner's, unchanged)

- **The repo is public.** No DDIA or other copyrighted extracts, no Google internals (system names, dashboards, bugs, people), no secrets, and the owner's email nowhere. Sandbox workarounds (proxy CA certs, `NODE_USE_ENV_PROXY`, mirror image names) never go into the book.
- **Chapters are independent.** A new chapter adds files, routes, store methods or optional parameters. It never changes an earlier route's behavior, an earlier test, or an earlier file's behavior. If that seems unavoidable, explain why and ask first.
- **Ask first** before changing the book's structure, plan, numbering or timeline: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Doc first, then `book/`.** Never hand-edit `book/` alone.
- **No pull requests** unless the owner asks. **Never merge `reference-solutions` into `main`.** Never commit solutions to `main`.
- **Be honest.** Never say something works unless it ran; label estimates approximate; record what wasn't verified in ERRATA.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **Do the better fix**, even when it takes more effort: close every wrong implementation the tests accept unless it's equivalent to the reference.
- This session's GitHub connection can't delete remote branches: ask the owner to.

## What is decided (details in `CLAUDE.md`)

- **Weeks and hours:** 40 is week 50 (7 to 9 hours), 41 week 51 (7 to 9), 42 weeks 52 and 53 (8 to 10: vector search, then hybrid search), 43 week 54 (8 to 10), 44 week 55 (8 to 10). Part V is weeks 50 to 58, 56 to 72 hours, ending Feb 13, 2028. Start here already says so. The Part V page doesn't exist yet: create it with these weeks, as Part IV's page lists its chapters, weeks and hours.
- **Language:** Node for all five labs, in the notes app where a chapter extends it (41 to 44), and a standalone `labs/ch40-*` folder for 40.
- **Calling models:** plain `fetch`, behind a small `models/` interface with three adapters: Gemini, Ollama and a fake. The official SDK (`@google/genai`) goes in Go deeper.
- **Local models, through Ollama** (one loaded at a time, `keep_alive: 0` to unload):
  - `gemma4:e2b`, the main model (Chapters 40, 41, 43, 44): 4.6 GB download, about 7.5 GB in use, a 128K context window, text and images, 2.3B effective parameters (5.1B with embeddings).
  - `embeddinggemma`, for search (42, 43): 622 MB, a 2K context window.
  - `gemma4:e4b` (6.6 GB, about 9.5 GB in use, 4.5B effective) and `qwen3:4b` (2.5 GB, 256K context), as comparison models in Chapter 40's experiments and Chapter 44's evals.
- **Chapter 43's re-ranker:** a small cross-encoder its code downloads, run in Node with transformers.js. Check that it runs in Node and in the sandbox, and its size, before writing Chapter 43. If it can't, stop and ask.
- **Gemini:** the big-model comparison, and Chapter 44's grader. The owner makes a free AI Studio key only when doing the chapter, so the book shows it as `XXXX`. No live Gemini calls in this session: check the adapter against the fake and Google's API documentation, and say in ERRATA that the live calls weren't run. The free tier may use prompts to improve Google's products, so only public text goes to it.
- **Gemini Nano** (Chrome's built-in model): an optional comparison in Chapter 40, and Chapter 47's on-device-first design. It can't be the labs' model: browser only, no embeddings, no log probabilities. Its parts are unverified here: say so in ERRATA.
- **Tests never call a real model.** A fake model server streams, stalls, cuts off mid-answer and answers 429 on cue, so every suite is free, offline and the same on every run. Live checks are opt-in through an environment variable, as Chapter 26's Kafka and CDC tests are.
- **Corpus for 43 and 44:** the whole book as written by then (every part), plus the owner's write-ups in `notes/` once they exist (today it has only the README and the work log). Tests use a small fixed fixture.
- **The labs:**
  - **40:** a byte-level BPE tokenizer (train, encode, decode, round trip); sampling from given logits (temperature, top-k, top-p, a seeded random source); fitting a conversation into a token budget; cost arithmetic. Then experiments on real models: E2B, E4B and Qwen3 4B side by side, comparing token counts (`prompt_eval_count`; the families' tokenizers differ), speed (`eval_count` over `eval_duration`), memory, answers, and thinking on and off. A tiny next-token model is a Hard problem.
  - **41:** a server-sent-events route that answers about a note, with the key on the server only; Chapter 28's backoff and Chapter 38's breaker and deadline; the upstream call cancelled when the browser leaves; token usage and cost per user in Postgres, and a daily budget per user. WebSockets are discussed, not built (Chapter 31 built them).
  - **42:** pgvector in Docker on port 5442, and a vectors service fed by Chapter 26's events, beside Chapter 35's `search/`. Exact search finds the true neighbors; then HNSW, measuring recall against latency as `ef_search` changes; cosine, dot product and distance. Hybrid search merges Chapter 35's BM25 (`searchNotes`) with vector search by reciprocal rank fusion, which keeps Chapter 35's promise. EmbeddingGemma by default, Gemini Embedding as the comparison. HNSW from scratch is a Hard problem.
  - **43:** chunking (fixed size with overlap, by heading); retrieval through 42's hybrid search; the re-ranker against an LLM re-ranker; a prompt with numbered sources; citations checked (each cited source exists and was retrieved); no answer when retrieval finds nothing good enough; streamed through 41's route.
  - **44:** about 50 questions over 43's corpus, with gold chunks and reference answers; recall@k, MRR and nDCG in tested code. A rubric judge (Gemini) scores faithfulness and relevance, calibrated against the owner's own labels (agreement, Cohen's kappa). A regression gate fails when recall drops, and each run reports its cost and latency. The three local models are compared, to find the smallest one that's good enough. The owner writes 20 to 30 questions and labels 30 to 50 answers by hand.
- **Every option the lessons discuss** gets explained with an example and its pros and cons, as in Part IV.

## The owner's Mac (checked 2026-12-19)

- MacBook Air (MacBookAir10,1), Apple M1 with 4 performance and 4 efficiency cores, a 7-core GPU, 16 GB of memory, no fan. macOS 26.6.2, Chrome 159, 83 GB of disk free.
- Homebrew is installed; Ollama isn't yet. Node is 16 through nvm; the fix is `nvm install 22 && nvm alias default 22`, not Homebrew. The owner declined adding an nvm line to Start here for now.
- Only 5.7 GB of memory was free with apps open, so E2B and E4B need other apps quit. The chapters say: run one model at a time, plug in, turn Low Power Mode off, and keep each run short.
- A CPU stress test, run on battery with Low Power Mode on, slowed 19% over 3 minutes on all 8 cores (17.3 to 14.0 million loop steps a second). The script is `prompts/mac-check.zsh`.
- **Speeds:** the book quotes no measured Mac speeds; Chapter 40 has the learner measure and record their own. These estimates may appear, labeled approximate. Writing speed depends on memory bandwidth (about 68 GB/s on an M1), so: E2B roughly 15 to 25 tokens a second, Qwen3 4B 12 to 20, E4B 10 to 18. Reading a 2,000-token prompt takes roughly 5 to 20 s, and thinking adds about 30 to 75 s on E4B (one M1 16 GB test measured 37 and 73 s). So one RAG answer takes 15 to 40 s, and Chapter 44's 50 questions take about 15 to 35 minutes per model: one model per sitting. Published figures for the M1 conflict, from about 7 tokens a second for E4B (llmcheck.net) to 25 to 45 on a 16 GB Air (gemma4all.com).
- **No GPU laptop:** the owner asked, and the advice was not to buy one. An RTX 5060 laptop launched at $1,099 with 8 GB of VRAM; a rented RTX 4090 costs about $0.45 an hour (GetDeploying, 2026-12-11); Kaggle gives about 30 free GPU hours a week.

## Facts checked on 2026-12-19 (recheck each before quoting it)

- **Gemini API** ([pricing](https://ai.google.dev/gemini-api/docs/pricing), [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [terms](https://ai.google.dev/gemini-api/terms), [Google AI plans](https://ai.google.dev/gemini-api/docs/google-ai-plans), [tuning](https://ai.google.dev/gemini-api/docs/model-tuning)):
  - A key comes from AI Studio with a personal Gmail account; AI Studio makes the Cloud project.
  - Free of charge: Gemini Hydrogen, 3.8 Flash, 3.6 Flash, 3.5 and 3.1 Flash-Lite, Gemini Embedding and Embedding 2, and Gemma 4.
  - The rate-limit page publishes no free-tier numbers for these text models; it points to AI Studio's dashboard.
  - Unpaid quota: prompts are used to improve Google's products, and human reviewers may read them. With a Cloud Billing account, they aren't (terms effective March 23, 2026).
  - Google AI Pro gives $10 a month in Cloud credits, claimed through a Prepay billing account (first purchase usually $5).
  - No model can be fine-tuned through the Gemini API since May 2025.
- **Claude:** a Pro subscription doesn't include API usage ([help center](https://support.claude.com/en/articles/9876003)).
- **Chrome's Prompt API** ([page](https://developer.chrome.com/docs/ai/prompt-api)):
  - On the web from Chrome 148, in extensions from 138. On the web, sampling is a preset `samplingMode`; numeric `topK` and `temperature` need an origin trial.
  - It needs 22 GB free, and a GPU with more than 4 GB or 16 GB of RAM and 4 cores. The model is removed below 10 GB free.
- **Ollama** ([macOS](https://docs.ollama.com/macos), [API](https://docs.ollama.com/openapi.yaml), [library](https://ollama.com/library)):
  - Needs macOS 14 or later. Homebrew has an `ollama` formula (0.40.24, not keg-only).
  - The API listens on `localhost:11434`. `/api/generate` takes `think`, `logprobs`, `top_logprobs` and `keep_alive`, and returns `prompt_eval_count`, `eval_count` and `eval_duration`; `/api/embed` makes embeddings; `/api/ps` shows loaded models and their memory.
  - Gemma 4 and Qwen3 both have a thinking mode. Gemma 4's model page recommends temperature 1.0, top_p 0.95 and top_k 64.
- **MLX** (Chapter 45, batch 9; [install](https://github.com/ml-explore/mlx/blob/main/docs/src/install.rst), [LoRA](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/LORA.md)):
  - Needs Apple silicon, a native Python 3.11 or later, and macOS 15 or later for the PyPI package. `pip install mlx[cpu]` runs on Linux with glibc 2.39 or later, which the sandbox has; whether `mlx-lm`'s LoRA runs on it wasn't tried.
  - Free GPUs: Kaggle (about 30 hours a week, by third-party reports), Colab's free tier ("heavily restricted"), Google's [Gemma LoRA tutorial](https://ai.google.dev/gemma/docs/core/lora_tuning), Hugging Face's [smol course](https://huggingface.co/learn/smol-course/unit0/1).
- **Homebrew:** `node@22`, `openjdk@21` and `postgresql@16` are keg-only, so Start here links all three; `python@3.12` and `uv` aren't keg-only.

## Verifying in the sandbox (what's known, and what to try first)

- **Ollama on Linux:** `https://ollama.com/download/ollama-linux-amd64.tar.zst` (1.7 GB) downloaded through the proxy on 2026-12-19. It needs `zstd` (`sudo apt-get install -y zstd`), and unpacks to `bin/` and `lib/`; the binary reported 0.40.24. Model pulls through the proxy weren't tried yet: run `ollama serve` with `OLLAMA_MODELS` in the scratchpad and the proxy's CA bundle (`SSL_CERT_FILE`), then pull E2B and EmbeddingGemma. CPU-only on 4 cores is slow: fine for checking the labs, never for quoting speeds. The sandbox had about 40 GB of disk free.
- **pgvector:** Start here's row is `docker run -d -p 5442:5432 -e POSTGRES_PASSWORD=dev pgvector/pgvector:pg16`. Docker Hub answers 429 here; try `mirror.gcr.io/pgvector/pgvector:pg16`, or the `postgresql-16-pgvector` package for the sandbox's own Postgres.
- **transformers.js:** check that its cross-encoder downloads (from huggingface.co) and runs in Node, before Chapter 43.
- **Gemini:** no key. Check the request and response shapes (`generateContent`, `streamGenerateContent?alt=sse`, `countTokens`, the embedding calls) against Google's REST docs, cite them, and record in ERRATA that no live call ran.
- **DDIA:** Part V probably cites little of it. Ask the owner to upload the PDF only if a chapter does.
- **Links:** check every link's status and title. YouTube links through oEmbed (standing approval).

## Readings to place (check each before citing)

`CLAUDE.md`'s "Free AI resources for Part V" maps Stanford CS329Z's lectures to Chapters 40 to 44, and lists Hamel Husain's evals post (44), LangChain's RAG From Scratch videos (43's Go deeper) and others. Jordan has no life's "Introduction To Vector Search" (`uiXi_-1JlZk`) fits 42. Start here's contents rows name the AlgoMaster courses: Generative AI (Foundations; Tooling & Frameworks) and RAG (Embeddings, Vector Databases; Retrieval Techniques, Optimization; Deployment & Scaling for evaluation). Find specific lessons and check their titles, because AlgoMaster's 404 pages can answer 200.

## Promises to keep

- Chapter 35: 42 merges `searchNotes`'s BM25 list with vector search's list (reciprocal rank fusion).
- Chapter 42 runs pgvector on port 5442, clear of Chapter 19's cluster on 5433 to 5435.
- Chapter 39: Part V may cite the design-doc kit.
- 41 reuses Chapter 28's `backoff.mjs` and Chapter 38's `resilience.mjs`; 42's vectors service reads Chapter 26's events, like `history/` and `search/`. Every earlier consumer ignores unknown event types.
- The next migration number is `007`.

## Order of work

1. Read `CLAUDE.md`, `book/00-start-here.md`, the Part IV page, and Chapters 26, 28, 35, 38 and 39, which batch 8 builds on.
2. Set up and try the unknowns first: Postgres, Redis, Docker, Ollama with E2B and EmbeddingGemma, pgvector, transformers.js. Report any blocker to the owner before writing around it.
3. For each chapter: the lab first (starter, tests, reference; the starter fails, the reference passes, at `--test-concurrency=7` too), then the draft, rendered with `tools/render_draft.py`, the doc tab, the export, `check_quotes.py`, the curly-quote and sentence-length checks, then commit and push.
4. The Part V page and every index: Start here's "Written so far", labs paragraph and contents rows, `book/README.md`, the root `README.md`, `labs/README.md` or `starters/README.md`, `solutions/README.md`, `LINKS` and `DIAGRAMS` in `tools/postprocess_book.py`, and `CLAUDE.md` (tab ids, test counts, starting-state counts, Progress, the contracts).
5. Reviews: one fresh technical reviewer per chapter (each with its own base database and a scratch folder, writing wrong implementations), and one reading reviewer for all five. Reproduce every finding, fix it, log it in ERRATA, and re-run every accepted wrong implementation until only equivalent ones pass.
6. A final report: what ran and passed, and what wasn't verified (the live Gemini calls, Gemini Nano, anything run only on the sandbox's CPU rather than a Mac).

## Waiting on the owner (not blocking)

- Delete the old branches listed in `CLAUDE.md`'s "Pending for the owner".
- Run Start here's Lab setup and Chapter 1's lab on the Mac before 2027-01-04.
- Install Ollama before Chapter 40, and Node 22 through nvm.
