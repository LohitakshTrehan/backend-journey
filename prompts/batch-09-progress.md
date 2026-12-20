# Batch 9 progress

The session writing batch 9 (`prompts/batch-09.md`) keeps this file current, so a restarted session can pick up where it stopped.

## How to resume

1. Read `CLAUDE.md`, `prompts/batch-09.md` and this file.
2. Restart services if the container is new: Postgres and Redis (`CLAUDE.md`'s "Sandbox notes"), Docker, and Ollama (download as in `prompts/batch-08-progress.md`), run with `OLLAMA_NUM_PARALLEL=4 OLLAMA_MAX_LOADED_MODELS=1` (two Gemma models loaded at once plus `npm ci` hit the memory limit on 2026-12-20).
3. The `reference-solutions` worktree holds the work in progress: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`. Its `solutions/notes-app/` has Chapters 45 to 47's code and tests (commit "Batch 9 work in progress"); `earlier-versions/ch44-server.mjs`, `ch44-package*.json` and `ch46-server.mjs` rebuild Chapters 45 to 47's starting states.

## Checked in the sandbox on 2026-12-20

- Ollama 0.40.25 (not .24): E2B returns tool calls through `/api/chat`, streamed (one chunk with `tool_calls`, then done) and not; arguments arrive as an object. Its `/v1/chat/completions` streams deltas, a `finish_reason` chunk, a usage chunk with empty `choices` (with `stream_options.include_usage`), then `[DONE]`.
- E4B writes about 7 tokens a second alone and about 15 overall with four requests at once (`OLLAMA_NUM_PARALLEL=4`); E2B about 16 overall. Reading is about 130 tokens a second.
- `@modelcontextprotocol/sdk` 1.32.3 (MIT) speaks protocol `2025-11-25` (and 2025-06-18, 2025-03-26, 2024-11-05, 2024-10-07); its stdio client works with a hand-written server.
- Playwright's Chromium (HeadlessChrome 158) has no `LanguageModel`: Gemini Nano can't be checked here.
- `mlx_lm.server` (0.32.2) streams the same OpenAI shape, sends usage only with `stream_options.include_usage`, and applies `--adapter-path` only to requests whose `model` is `default_model` (from its source; to run for real).
- Ollama 0.40 can't import Gemma 3 1B safetensors (`unsupported MLX architecture: Gemma3ForCausalLM`; its `--quantize` takes int4, int8, nvfp4, mxfp4, mxfp8). Running llama.cpp's converter from a clone was refused by the sandbox's permission check, so the sandbox serves Gemma 3 1B (base and LoRA) through a small transformers server in the scratchpad (`serve/serve.py`, OpenAI format), never in the book.
- Semantic conventions 1.45.0 name the GenAI attributes and metrics the chapter uses.

## Steps

- [x] Unknowns tried (above)
- [ ] Knowledge pairs: `finetune/knowledge.mjs` with E4B on 1,584 chunks, running in the scratchpad's `w45app` (`gen-knowledge.log`), about 6 hours from 07:05
- [ ] Form data: `finetune/make-form.mjs` with E4B
- [ ] PEFT runs (form, then knowledge) on `unsloth/gemma-3-1b-it`; MLX short run; serve and compare
- [ ] RAG corpus loaded (notes, search, vectors) for the knowledge comparison and Chapter 46's agentic retrieval
- [ ] Chapter 45: starter, doc, export, ERRATA, CLAUDE.md, commit
- [ ] Chapter 46: real runs (agent evals on E2B and Qwen3, injection, agentic retrieval), starter, doc, export, commit
- [ ] Chapter 47: real runs (screening false positives on the book, grounding on real answers, fallbacks, suggest), Playwright check of the page, design doc, starter, doc, export, commit
- [ ] Indexes, reviews, final report
