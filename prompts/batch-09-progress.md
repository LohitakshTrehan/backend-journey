# Batch 9 progress

The session writing batch 9 (`prompts/batch-09.md`) keeps this file current, so a restarted session can pick up where it stopped.

## How to resume

1. Read `CLAUDE.md`, `prompts/batch-09.md` and this file.
2. Restart services if the container is new: Postgres and Redis (`CLAUDE.md`'s "Sandbox notes"), Docker, and Ollama (download as in `prompts/batch-08-progress.md`), run with `OLLAMA_NUM_PARALLEL=4 OLLAMA_MAX_LOADED_MODELS=1` (two Gemma models loaded at once plus `npm ci` hit the memory limit on 2026-12-20).
3. The `reference-solutions` worktree holds the work in progress: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`. Its `solutions/notes-app/` has Chapters 45 to 47's code and tests (commit "Batch 9 work in progress"); `earlier-versions/ch45-server.mjs`, `ch45-package*.json` and `ch46-server.mjs` rebuild Chapters 45 to 47's starting states.

## Checked in the sandbox on 2026-12-20

- Ollama 0.40.25 (not .24): E2B returns tool calls through `/api/chat`, streamed (one chunk with `tool_calls`, then done) and not; arguments arrive as an object. Its `/v1/chat/completions` streams deltas, a `finish_reason` chunk, a usage chunk with empty `choices` (with `stream_options.include_usage`), then `[DONE]`.
- E4B writes about 7 tokens a second alone and about 15 overall with four requests at once (`OLLAMA_NUM_PARALLEL=4`); E2B about 16 overall. Reading is about 130 tokens a second.
- `@modelcontextprotocol/sdk` 1.32.3 (MIT) speaks protocol `2025-11-25` (and 2025-06-18, 2025-03-26, 2024-11-05, 2024-10-07); its stdio client works with a hand-written server.
- Playwright's Chromium (HeadlessChrome 158) has no `LanguageModel`: Gemini Nano can't be checked here.
- `mlx_lm.server` (0.32.2) streams the same OpenAI shape, sends usage only with `stream_options.include_usage`, and applies `--adapter-path` only to requests whose `model` is `default_model` (from its source; to run for real).
- Ollama 0.40 can't import Gemma 3 1B safetensors (`unsupported MLX architecture: Gemma3ForCausalLM`; its `--quantize` takes int4, int8, nvfp4, mxfp4, mxfp8). Running llama.cpp's converter from a clone was refused by the sandbox's permission check, so the sandbox serves Gemma 3 1B (base and LoRA) through a small transformers server in the scratchpad (`serve/serve.py`, OpenAI format), never in the book.
- Semantic conventions 1.45.0 name the GenAI attributes and metrics the chapter uses.

## Since 2026-12-20, 12:30 (after a container restart)

- **Owner's decision (2026-12-20):** Chapter 46's MCP server is dual-era: the 2025-11-25 handshake (`initialize`, `ping`) for legacy clients, and the 2026-07-28 revision (no handshake; `_meta['io.modelcontextprotocol/protocolVersion']` on every request; `server/discover`; -32022 for an unsupported version; `resultType: 'complete'` and `_meta` server info on results; `ttlMs` and `cacheScope` on list results) for current ones. Tests use `@modelcontextprotocol/sdk` 1.32.3 (legacy) and `@modelcontextprotocol/client` 2.6.0 (Apache-2.0) pinned with `versionNegotiation: { mode: { pin: '2026-07-28' } }`. Done in the code (16 tests).
- **OpenTelemetry's GenAI conventions moved** to `github.com/open-telemetry/semantic-conventions-genai` and renamed their metrics: `tracedModel` now records `gen_ai.client.inference.duration` and `time_to_first_chunk` (histograms, s) and `gen_ai.client.inference.usage.input_tokens` and `output_tokens` (counters), and the span sets `gen_ai.request.stream`. The npm package 1.45.0 still has the old names.
- **Readings:** `readings-batch9.md` in the scratchpad (a subagent's verified list); AlgoMaster has no fine-tuning, LoRA, MCP-server or guardrails lesson; Start here's rows 45 to 47 name AlgoMaster Generative AI courses that no longer exist: fix them with the indexes. Chrome's Prompt API shipped for the web in Chrome 148. Gemma 4 is Apache 2.0; Gemma's terms count a model trained on Gemma's outputs as a Model Derivative.
- **Found in the browser (Playwright):** Chapter 7's CSP (`style-src 'self'`) blocks inline `<style>`: the new pages use `agent.css` and `ask-notes.css`. Both pages pass every state checked (scratch scripts `zz-pagecheck.mjs` and `zz-agentcheck.mjs` in `w47app`, not for the repo).
- **Redaction's first phone pattern** matched 50 "phone numbers" in the book (IPs, arXiv ids, timestamps, table rows); IP now checked first and phones only in phone shapes: 3 left, all real examples. Screening flagged 10 of 2,187 chunks (Chapter 43 and ERRATA); re-measure on the final book.
- **The generator lost Ollama** partway (538 chunks failed with connection refused, then the restart): it resumed at 12:40 with about 1,065 chunks left, about 15 s each.
- **Long prompts** are 5,961 to 17,438 tokens (median 8,956); every eval question's gold is in one chapter.
- `w47app` is the source of truth for all three chapters' code; the starters in the repo were regenerated from it at 12:40.

## Steps

- [x] Unknowns tried (above)
- [x] Knowledge pairs: `finetune/knowledge.mjs` with E4B on 1,584 chunks, running in the scratchpad's `w45app` (`gen-knowledge.log`), about 6 hours from 07:05
- [x] Form data: `finetune/make-form.mjs` with E4B
- [x] PEFT runs (form, then knowledge) on `unsloth/gemma-3-1b-it`; MLX short run; serve and compare
- [x] RAG corpus loaded (notes, search, vectors) for the knowledge comparison and Chapter 46's agentic retrieval
- [x] Chapter 45: starter, doc, export, ERRATA, CLAUDE.md, commit
- [x] Chapter 46: real runs (agent evals on E2B and Qwen3, injection, agentic retrieval), starter, doc, export, commit
- [x] Chapter 47: real runs (screening false positives on the book, grounding on real answers, fallbacks, suggest), Playwright check of the page, design doc, starter, doc, export, commit
- [x] Indexes, reviews, final report

## Doc tabs (created 2026-12-20, 13:40)

- Ch 45 tab `641c1c13-083a`, body `2a16fd29-75eb`; pending blocks (session m7ag7wnht1n) `.343` sections 1-2, `.344` 3-4, `.345` 5, `.346` 6-7, `.347` 8, `.348` 9, `.349` 10 (Lab), `.350` 11-12, `.351` 13, `.352` 14-15.
- Ch 46 tab `6a7ee185-424c`, body `f6d6290c-598a`; `.381` 1-2, `.382` 3-4, `.383` 5-6, `.384` 7-8, `.385` 9, `.386` 10, `.387` 11 (Lab), `.388` 12-13, `.389` 14, `.390` 15-16.
- Ch 47 tab `df683d98-434f`, body `5bd59b02-e01b`; `.456` 1-2, `.457` 3-4, `.458` 5-6, `.459` 7-8, `.460` 9-10, `.461` 11-13, `.462` 14, `.463` 15 (Lab), `.464` 16-17, `.465` 18, `.466` 19-20.
- Fill with `python3 tools/fill_payload.py RENDERED GROUP m7ag7wnht1n.NNN` after rendering the draft with `tools/render_draft.py`.
- Widgets: Ch 45 LoRA `483cc11b-5bed`, Ch 46 agent loop `93ce3622-5079`, Ch 47 answer path `21f4e898-fb37` (embed with fill_payload.py --diagram).
- Ollama (2026-12-20, 14:15): detached, pid 31798 (kill it to stop), OLLAMA_NUM_PARALLEL=4 OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_CONTEXT_LENGTH=8192 LLAMA_ARG_CACHE_RAM=512 (the runner's RAM prompt cache, default 8 GiB, grew E4B's runner to 13.6 GB and the kernel killed it twice).
- MLX check (2026-12-20, 14:12-14:20, mlx 0.33.0 / mlx-lm 0.32.2 on the sandbox CPU, Gemma 3 270M from unsloth's HF repo, 8 train and 2 valid examples): `--iters 4 --steps-per-eval 2 --save-every 2 --batch-size 1 --val-batches 1 --mask-prompt --num-layers 16` printed `Trainable parameters: 0.629% (1.688M/268.098M)`, a table `iter train_loss tok/s tokens` (val at 1, 2, 4: 3.402, 2.230, 1.068; train loss only every 10 steps by default, `steps_per_report` 10), and wrote `0000002_adapters.safetensors`, `0000004_adapters.safetensors`, `adapters.safetensors` (the last save) and `adapter_config.json` (rank 8, scale 20, dropout 0, `num_layers` 16, `mask_prompt` true); each adapter file 6,773,752 bytes, float32 (1.688M x 4). `mlx_lm.server --adapter-path` with the adapter's B scaled 10,000x: a request naming `default_model` got the adapter (content null, 1 token), one naming the model's path got the base model ("Hello! How can I help you today?"). `response_format` with a json_schema was ignored (plain text). A streamed request with `include_usage` ended with a chunk of empty `choices` and `usage`, then `data: [DONE]`.

## Since 2026-12-20, 14:30

- **Docs filled** (every section without a run result): Chapter 45's 1-4, 8, 9, 13-15; Chapter 46's all but 5-8 (pending `.383`, `.384`); Chapter 47's all but 3-8 (pending `.457`, `.458`, `.459`). Chapter 45's pending: `.345`, `.346`, `.349`, `.350`. Start here's row 46 now cites DDIA page 516-520.
- **Ollama** (15:00): detached, `OLLAMA_NUM_PARALLEL=8 OLLAMA_CONTEXT_LENGTH=4096` (with `LLAMA_ARG_CACHE_RAM=512`, `OLLAMA_MAX_LOADED_MODELS=1`). Run one kind of prompt at a time: the form labels and the knowledge pairs run together reused no prompt prefix and went at 4 labels and under 1 chunk a minute; the labels alone at 8 workers went at 15 a minute.
- **Docker** restarted detached (15:00); `pgvector-b9` up on 5442. `notes_dev` holds the corpus (2,187 notes of `corpus@example.com`), `notes_search` generation 2 is live; `notes_vectors` had 32 of 2,187 embedded.
- **Found:** `mlx_lm.lora` reads `test.jsonl` from `--data` even when only training, and refuses a plain-text one with `--mask-prompt` (reproduced on 270M): the form test notes are now `test-notes.jsonl`. The form task's tags were underspecified (bare names: E4B's tags matched the generator's on 96 of 500; 249 notes tagged urgent): each tag now has a description (`TAG_ABOUT`), a 90-note pilot got 60% of tags right and 48% exact; all 550 are being relabeled (old labels kept as `labels.no-descriptions.jsonl`, `labels.pilot.jsonl`).
- **Running chain** (detached): `chain-knowledge.sh` (after the relabel: `knowledge.mjs` twice, CONCURRENCY=8; log `gen-knowledge.log`), then `chain-peft.sh` (rebuild the form set, backfill vectors, then a PEFT pilot at learning rates 1e-5, 1e-4 and 1e-3, 30 steps each, in `peft/pilot-*`; log `chain-peft.log`). After it: choose the rate, train form (200 steps) and knowledge (one epoch), serve with `serve/serve.py`, run the evals.
- Page checks (Playwright) rerun after the review fixes: 13 of 13 on `/ask-notes.html` (new: a stopped answer marked unchecked, an outside image removed from the checked answer, no evidence with feedback), 3 of 3 on `/agent.html`. Chapter 47's Break it reproduced (Break it 2 fails three tests, now said); Chapter 45's Break it 1 to 3 reproduced (3 fails two tests, now said); Break it 4 will be "learn too fast", from the pilot.

## Done (2026-12-21)

Every step above is finished: the three chapters are written, reviewed twice, exported and committed; the reference branch has the code, the second review's tests and `solutions/sandbox-batch9/`; `main` has the starters, the book, ERRATA and `CLAUDE.md`. Next is a Part V audit, proposed to the owner and not started.
