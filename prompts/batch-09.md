# Master prompt: batch 9, Part V Chapters 45 to 47

Written 2026-12-20, at the end of the session that wrote batch 8, closed its last test gaps and planned batch 9. Paste it into a new session, or say "Read `prompts/batch-09.md` and do it".

## The job

Write batch 9 of *From the Browser Down* completely: Chapters 45 to 47, the last three chapters of Part V (AI engineering). "Completely" means, for each chapter, the doc tab, the lab (starter and tests), the reference solution on `reference-solutions`, the export to `book/`, ERRATA and `CLAUDE.md`. Commit and push each chapter once it is finished, so a hard stop loses little. Then run the batch's reviews.

Read `CLAUDE.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, and every decision. The two decisions for this batch are "Batch 9 choices" and "Timeline +2 weeks" (both 2026-12-20); "Batch 8's models" still applies. This prompt adds what `CLAUDE.md` doesn't hold.

## Standing rules (the owner's, unchanged)

- **The repo is public.** No DDIA or other copyrighted extracts, no Google internals (system names, dashboards, bugs, people), no secrets, and the owner's email nowhere. Sandbox workarounds (proxy CA certs, `NODE_USE_ENV_PROXY`, mirror image names, the CPU wheel index for PyTorch) never go into the book.
- **Chapters are independent.** A new chapter adds files, routes, store methods or optional parameters. It never changes an earlier route's behavior, an earlier test, or an earlier file's behavior. If that seems unavoidable, explain why and ask first. In this batch: tool calling and the OpenAI format go in new adapter files, and new fakes go in new test helpers; Chapter 41's adapters and `test/fake-model-server.mjs` don't change.
- **Ask first** before changing the book's structure, plan, numbering or timeline: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Doc first, then `book/`.** Never hand-edit `book/` alone.
- **No pull requests** unless the owner asks. **Never merge `reference-solutions` into `main`.** Never commit solutions to `main`.
- **Be honest.** Never say something works unless it ran; label estimates approximate; record what wasn't verified in ERRATA.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **Do the better fix**, even when it takes more effort: close every wrong implementation the tests accept unless it's equivalent to the reference. That includes the chapter's complete code, not only the learner's (batch 8 left two such gaps in Chapter 43, and the owner had them closed).
- This session's GitHub connection can't delete remote branches: ask the owner to.

## What is decided (details in `CLAUDE.md`)

- **Weeks and hours:** 45 is week 56 (8 to 10 hours), 46 weeks 57 and 58 (12 to 16: the agent, then MCP and agent evals), 47 weeks 59 and 60 (12 to 16: guardrails and fallbacks, then the rollout, the browser and the pitch). Part V is weeks 50 to 60, 70 to 90 hours, ending Feb 27, 2028. Start here and the Part V page already say so. If a chapter's real hours come out different, show the owner the exact edits before changing them.
- **45, Prompting, RAG or fine-tuning?**
  - *Knowledge:* Chapter 44's 53 questions, answered five ways: a plain prompt, a long prompt holding the chapters the answers come from, Chapter 43's RAG, a LoRA fine-tune on question-and-answer pairs made from the book, and the fine-tune plus RAG. Chapter 44's harness scores them. Chapter 44's own questions stay out of the training data, and the lesson explains contamination.
  - *Form:* a free-text note turned into strict JSON (title, tags from the user's own list, dates), scored exactly (valid JSON, each field right), with no judge. Labels come from E4B on public synthetic notes, checked by hand on a sample: distillation.
  - *Models:* Gemma 3 1B is the base for fine-tuning (`mlx-community/gemma-3-1b-it-qat-4bit` on the Mac), compared with E2B prompted. A LoRA on E2B is a Hard problem, with its memory risk on a 16 GB M1.
  - *Serving:* `mlx_lm.server` speaks OpenAI's chat format, so the app calls the fine-tuned model through a new `models/openai.mjs` adapter (streamed). The same adapter reaches llama.cpp's server, vLLM and LM Studio.
  - *Fine-tuning, taught and verified:* the chapter teaches MLX's LoRA on the Mac. The sandbox runs the same recipe (data and settings) for real with Hugging Face's PEFT on Gemma 3 1B, and the chapter quotes those results, labeled as PEFT on a CPU. MLX gets a short real run in the sandbox, to check its commands and files. The learner records their own MLX numbers.
  - *Code:* Node for data preparation, evaluation and the adapter; Python only as `mlx_lm` commands on the Mac (and the sandbox's PEFT script, which isn't part of the book).
- **46, Tool use and agents:** an agent loop built from scratch in the notes app, on Ollama's tool calling. Its tools work over the notes API (search, read, create, update, tag), always as the signed-in user: the model never names the user. Writes wait for the user's approval; a step limit and Chapter 41's budget bound it; every step is traced. A note carrying an injected instruction must not make the agent act. Agentic retrieval (the model searches again when it needs to) is compared with Chapter 43's one-shot RAG on Chapter 44's questions, and the agent evals score task success and the tools called. Then an MCP server for the same tools, over stdio, written by hand (`initialize`, `tools/list`, `tools/call`) and tested with the official SDK's client. E2B is the model, with Qwen3 4B compared.
- **47, Shipping AI features:** the full kit, in the notes app:
  - personal data removed before text reaches a hosted model;
  - retrieved text fenced off and screened for injected instructions;
  - grounding checked with Chapter 43's citations, refusing an unsupported answer;
  - structured output validated, with one repair attempt;
  - a fallback chain (local model, then hosted model, then search results only) behind Chapter 38's breaker;
  - a feature flag with a percentage rollout and a kill switch;
  - thumbs up and down stored as labels Chapter 44's tools can read;
  - OpenTelemetry spans per model call, with tokens and cost (Chapter 11);
  - in the browser, streaming done well (stop, retry, a partial answer kept, citations linked), and Gemini Nano first with a server fallback, written but not verifiable in the sandbox.

  It ends with the pitch: a design doc for an AI feature in the owner's product, through Chapter 39's kit and checker, kept at work, plus a public worked example ("Ask your notes") in the repo.
- **Every option the lessons discuss** gets explained with an example and its pros and cons, as in Parts IV and V so far.
- **Tests never call a real model.** Fakes stream, stall, cut off, call tools and answer 429 on cue; live checks are opt-in through an environment variable.

## The owner's Mac (checked 2026-12-19)

- MacBook Air M1 (4 performance and 4 efficiency cores, a 7-core GPU), 16 GB of memory, no fan, macOS 26.6.2, Chrome 159, 83 GB of disk free. Homebrew is installed; Start here installs `python@3.12` and `uv` for Chapter 45.
- Only 5.7 GB of memory was free with apps open. The chapters say: one model at a time, other apps quit, plugged in, Low Power Mode off, and short runs.
- MLX needs Apple silicon, a native Python 3.11 or later, and macOS 15 or later for the PyPI package. A LoRA on a 1B 4-bit model should fit easily; E2B's doesn't clearly fit, which is why it's a Hard problem (approximate: not measured on a Mac).
- **Speeds:** the book quotes no measured Mac speeds. Training and answer times on the Mac are the learner's to measure and record; estimates may appear, labeled approximate.

## Facts checked on 2026-12-20 (recheck each before quoting it)

- **Tool calling:** Ollama 0.40.24 reports the `tools` capability for `gemma4:e2b-it-q4_K_M`, `gemma4:e4b-it-q4_K_M` and `qwen3:4b` (and thinking for all three).
- **MLX in the sandbox:** `uv pip install "mlx[cpu]" mlx-lm` gave MLX 0.33.0 and mlx-lm 0.32.2 on Python 3.13. `mlx_lm.lora --model mlx-community/gemma-3-270m-it-4bit --train --data DIR --iters 20 --batch-size 4 --num-layers 8` fine-tuned for real: about 1,500 tokens in 22 minutes, validation loss 13.8 to 1.6, a 3.4 MB `adapters.safetensors`. That is 1 token a second on one core (3 on the unquantized model), so full runs would take days: use MLX here only for short checks. Its data is `train.jsonl` and `valid.jsonl` with `{"messages": [...]}` lines.
- **mlx-lm:** trains Gemma 3, Gemma 4, Qwen3 and Llama. `mlx_lm.fuse --export-gguf` takes only unquantized Llama, Mistral and Mixtral, so a fine-tuned Gemma doesn't go into Ollama that way. `mlx_lm.server` serves `/v1/chat/completions`, `/v1/completions`, `/v1/models` and `/health`.
- **PEFT in the sandbox:** PyTorch 2.16 (CPU wheel), PEFT 0.22 and transformers 5.27 train a LoRA (rank 8 on the attention projections) on `unsloth/gemma-3-270m-it` at about 145 tokens a second and on `unsloth/gemma-3-1b-it` at about 53, when nothing else runs. Beside the MLX run, the same PEFT run fell to about 5 tokens a second: never run two trainings at once. So a form-task run (about 250,000 tokens) takes about 1.5 hours on 1B, and a knowledge-task run (about 600,000) about 3 hours.
- **Hugging Face:** `google/gemma-3-*` repos are gated (a token and a license click-through); `mlx-community/*` and `unsloth/gemma-3-*` copies aren't. Small 4-bit MLX models exist for Gemma 3 270M and 1B (QAT), Qwen3 0.6B and 1.7B, Llama 3.2 1B, and Gemma 4 E2B and E4B.
- **MCP:** the official TypeScript SDK is `@modelcontextprotocol/sdk` 1.32.3 (MIT, published 2026-12-17). Check the protocol version it speaks, and write the server to the current specification at modelcontextprotocol.io.
- **Gemini:** no model can be fine-tuned through the Gemini API since May 2025 (batch 8's check). No key in the sandbox: no live calls.

## Verifying in the sandbox (what's known, and what to try first)

- **Services:** Postgres, Redis and Docker as `CLAUDE.md` says. pgvector: pull `mirror.gcr.io/pgvector/pgvector:pg16`, check `default_version` of `vector` is 1.0.0, and tag it `pgvector/pgvector:1.0.0-pg16` for `compose.vectors.yaml`.
- **Ollama:** download it as batch 8's prompt says (`ollama-linux-amd64.tar.zst`, needs `zstd`), run `ollama serve` with `OLLAMA_MODELS` in the scratchpad and `SSL_CERT_FILE` set to the proxy's bundle, and pull E2B, E4B, Qwen3 4B and EmbeddingGemma (about 14 GB). One model at a time, `keep_alive: 0`. A runaway process once drove the sandbox's memory cgroup into the OOM killer, which killed Ollama's runner mid-run: save results as you go.
- **MLX:** a venv in the scratchpad (`uv venv`, then `uv pip install "mlx[cpu]" mlx-lm`, `HF_HOME` in the scratchpad). Run the chapter's exact commands for a few steps on Gemma 3 270M, and `mlx_lm.server` on it, to test `models/openai.mjs` against a real OpenAI-format server once (slow, but it answers).
- **PEFT:** a separate venv with `uv pip install --index-url https://download.pytorch.org/whl/cpu torch`, then `peft transformers accelerate`. Write the training script in the scratchpad, not the repo. Match the MLX recipe's rank, alpha, learning rate, layers, steps and data. Long runs go in the background, with checkpoints, because a background command stops after 2 hours: save the adapter every few hundred steps and resume. Run nothing else heavy beside them.
- **Before writing 45,** try first: the knowledge set's generation (pairs from the book's chunks, by E4B locally) and the contamination check against Chapter 44's questions; a short PEFT run on the form task, to see the loss fall and the JSON improve; the five-way comparison on a few questions, to size the runs.
- **Tool calling:** check E2B's tool calls through `/api/chat` (`message.tool_calls`), with and without streaming, before designing 46's loop and fake.
- **MCP:** the official SDK's client goes in as a dev dependency for 46's tests only; check that it starts the hand-written server over stdio and lists and calls its tools. Claude Desktop as a client can't be checked here: say so in ERRATA.
- **Gemini Nano:** the sandbox's Chromium is Playwright's, not Chrome, and very likely has no built-in model; check whether `LanguageModel` exists, and if not, write 47's Nano path unverified and say so in ERRATA. The server fallback is tested.
- **Links:** check every link's status and title; YouTube through oEmbed (standing approval).

## Readings to place (check each before citing)

- `CLAUDE.md`'s "Free AI resources for Part V": Stanford CS329Z's lectures map to 45 ("Optimization" and the two data lectures), 46 ("Tool Use & Function Calling", "Frameworks & Orchestration", "Agent Design Patterns & Scaffolds", "Agent Memory Architectures", "Multi-Agent Systems", "Coding & Software Agents") and 47 ("Agent Safety & Guardrails"). CS329Z's Assignment 1, "Building an Agent Harness", is a 46 Hard problem. Thorsten Ball's "How to Build an Agent" and Anthropic's "Writing effective tools for AI agents" are 46's core reading. Hugging Face's agents and MCP courses and Microsoft's AI Agents for Beginners go in 46's Go deeper; LangChain's archived Agents From Scratch at most in 47's, labeled archived.
- For 45: MLX's LoRA guide, Google's Gemma LoRA tutorial, Hugging Face's smol course and PEFT docs, and Kaggle's and Colab's free GPUs as another way to train (from batch 8's facts).
- For 46: the MCP specification. For 47: OWASP's Top 10 for LLM Applications and OpenTelemetry's semantic conventions for generative AI.
- Start here's contents rows name AlgoMaster Generative AI: Generative Models (fine-tuning) for 45, Tooling & Frameworks for 46, and Ethics & Safety for 47. Find specific lessons and check their titles, because AlgoMaster's 404 pages can answer 200.
- Jordan has no life has no videos mapped to 45 to 47; cite one only if a current-series video fits and checks out through oEmbed.
- DDIA: probably none. Ask the owner to upload the PDF only if a chapter cites it.

## Promises to keep

- **Chapter 40:** 47 returns to Gemini Nano for an on-device-first feature.
- **Chapter 43:** 45 compares RAG with long prompts and fine-tuning; 46 gives a model tools, where an injected instruction could act, and builds agentic retrieval.
- **Chapter 44:** 46 evaluates agents. Its eval set names gold passages by file and phrase, so 45's comparison reuses it unchanged; 47's feedback should write labels its `calibrate.mjs` can read (`evals/labels.jsonl`, keyed by id and a hash of the answer).
- **Chapter 41:** its adapters, `test/fake-model-server.mjs`, budget (`reserve`, `settle`) and route helpers are for later chapters to reuse; the Gemini key goes in the `x-goog-api-key` header, never the URL.
- **Chapters 11, 38 and 39:** 47 uses Chapter 11's telemetry, Chapter 38's `resilience.mjs` (breaker, deadline, retry budget), and Chapter 39's design-doc kit for the pitch.
- The next migration number is `008`.

## Order of work

1. Read `CLAUDE.md`, `book/00-start-here.md`, the Part V page, and Chapters 40 to 44, which batch 9 builds on; skim Chapters 11, 38 and 39 for 47.
2. Set up and try the unknowns first (the list above). Report any blocker to the owner before writing around it.
3. For each chapter, in order: the lab first (starter, tests, reference; the starter fails, the reference passes, at `--test-concurrency=7` too), the long runs in the background while you draft, then the draft, rendered with `tools/render_draft.py`, the doc tab, the export, `check_quotes.py`, the curly-quote and sentence-length checks, then commit and push.
4. Every index: the Part V page (chapter names become mention chips), Start here's "Written so far" and labs paragraph, `book/README.md`, the root `README.md`, `starters/README.md`, `solutions/README.md`, `LINKS` and `DIAGRAMS` in `tools/postprocess_book.py`, and `CLAUDE.md` (tab ids, test counts, starting-state counts, Progress, the contracts).
5. Reviews: one fresh technical reviewer per chapter (each with its own base database and a scratch folder, writing wrong implementations, in the learner's code and the complete code alike), and one reading reviewer for all three. Reproduce every finding, fix it, log it in ERRATA, and re-run every accepted wrong implementation until only equivalent ones pass.
6. A final report: what ran and passed, and what wasn't verified (MLX's full runs and every speed on the Mac, live Gemini calls, Gemini Nano, Claude Desktop as an MCP client, anything run only on the sandbox's CPU). Part V is then complete: propose its audit, as Parts III and IV had, and don't start it without the owner's go-ahead.

## Usage limits

In batch 8 the owner asked: when 95% of the 5-hour usage limit is spent, finish what matters most, pause the rest, and resume automatically after the reset. Batch 8 did that with an hourly scheduled task that read `prompts/batch-08-progress.md`. If the owner asks again, keep a `prompts/batch-09-progress.md` checklist the same way, and delete the scheduled task when the batch ends.

## Waiting on the owner (not blocking)

- Delete the old branches listed in `CLAUDE.md`'s "Pending for the owner", and `claude/optimistic-thompson-33296j` (batches 8 and 9's planning, fully merged) once that session ends.
- Run Start here's Lab setup and Chapter 1's lab on the Mac before 2027-01-04.
- Install Ollama before Chapter 40, and Python 3.12 and uv before Chapter 45.
