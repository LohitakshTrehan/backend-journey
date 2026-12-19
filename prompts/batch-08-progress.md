# Batch 8 progress

The session writing batch 8 (`prompts/batch-08.md`) keeps this file current, so a session restarted after a usage limit, or a new one, can pick up where it stopped. Each finished chapter is committed and pushed (doc, lab, reference, export, ERRATA, `CLAUDE.md`), so a stop loses at most the chapter in progress.

## How to resume

1. Read `CLAUDE.md`, `prompts/batch-08.md` and this file.
2. Restart the sandbox services if the container is new: Postgres and Redis (`CLAUDE.md`'s "Sandbox notes"), Docker (its "Running Docker" step 1), and Ollama: download `https://ollama.com/download/ollama-linux-amd64.tar.zst` to the scratchpad, unpack it with `zstd`, then `SSL_CERT_FILE=/root/.ccr/ca-bundle.crt OLLAMA_MODELS=<scratchpad>/ollama-models ollama serve`, and pull `gemma4:e2b` and `embeddinggemma` (about 30 seconds).
3. The `reference-solutions` worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`.
4. Carry on from the first unchecked step below.

## Checked in the sandbox on 2026-12-19

- Ollama 0.40.24 serves `gemma4:e2b` (Q4_K_M, about 6.5 tokens a second on the sandbox's 4 CPU cores) and `embeddinggemma` (768 dimensions, vectors already of length 1). `/api/generate` returns `prompt_eval_count`, `eval_count`, `eval_duration` and, with `logprobs: true` and `top_logprobs`, each token's log probability and alternatives; `/api/ps` lists loaded models.
- pgvector: `mirror.gcr.io/pgvector/pgvector:pg16`, tagged `pgvector/pgvector:pg16`, runs extension version 1.0.0 on port 5442. The book now pins `pgvector/pgvector:1.0.0-pg16`.
- transformers.js 4.3.2 runs cross-encoders in Node: `mixedbread-ai/mxbai-rerank-xsmall-v1` (8-bit, about 96 MB, ranked a 3-document check correctly) and `Xenova/ms-marco-MiniLM-L-6-v2` (8-bit, about 24 MB, put the right document second). Downloads from huggingface.co need `NODE_USE_ENV_PROXY=1` in the sandbox.

## Steps

- [x] Sandbox set up, unknowns tried
- [x] Chapter 40 (doc, lab, reference, export, ERRATA, CLAUDE.md; Start here waits for the end of the batch)
- [x] Chapter 41 (doc, starter, reference, export, ERRATA, CLAUDE.md)
- [x] Chapter 42 (doc, starter, reference, export, ERRATA, CLAUDE.md)
- [x] Chapter 43 (doc, starter, reference, export, ERRATA, CLAUDE.md)
- [ ] Chapter 44 (in progress: tab `cf28fc8d-4d23`, body `e05d59b4-9aec`, widget `60b8a42c-029c`; every section filled except the gate and models one (pending block `m7ag7wnht1n.516`), which waits for the Qwen3 comparison run; retrieval now scored per gold passage (`goldIndex` maps chunk to passage), and the sandbox's earlier runs were rescored from their records; starter in `starters/ch44/`; reference in the scratchpad's `w44app/`, copied to the reference worktree but not committed)
- [ ] Part V page and every index (done: Start here's rows 40 to 44, its "Written so far" and labs paragraph, in the doc; not yet exported to `book/` and committed)
- [ ] Reviews (one technical reviewer per chapter, one reading reviewer), fixes, ERRATA: Chapters 40 and 41 reviewed and fixed (committed); the reading review's findings fixed in the doc for the Part V page and Chapters 40 to 44, and exported, not yet committed (ERRATA row written); Chapter 44's technical reviewer started (`review44`); Chapters 42 and 43's reviewers still to start
- [ ] Final report to the owner

## Review fix queue (2026-12-19, evening)

Reviewer reports are summarized here; their scratch folders hold the mutants and probes (`review42`, `review43`, `review44` in the scratchpad).

- **Chapter 44 (code done, copied to `starters/ch44` and the reference; prose and code quotes sent to the doc; the gate-and-models block `m7ag7wnht1n.516` waits for the scratchpad's `exp44/chain2.sh` (E2B, E4B, Qwen3 on every third question, then the full E2B run re-judged); while it runs, the scratchpad's `w44app/rag/ingest.mjs` is the old one (owner-less ids, to match the sandbox corpus): restore `ingest.new.mjs` and copy `starters/ch44/evals/dataset.jsonl` (q28 and q34 now have two gold passages) into `w44app` when it ends):** the judge now also returns `refused` (yes/no), and a refusal is "no evidence, or the judge says refused" for both kinds of question; `faithful` and `relevant` count only judged answers that didn't refuse; `summarize` leaves failed questions out of `questions` (so the gate sees them as missing) and lists them in `failed`; the gate also checks `refusedAnswerable` (rose), `refusedOffTopic` (fell) and `relevant`, with `maxRefusedChange` 0.05 and `maxGradeDrop` 0.05 (renamed from `maxFaithfulDrop`); `cohensKappa` is null when pe is 1; `answerAll` and `judgeAll` retry retryable model errors (`withRetries`: Retry-After plus Chapter 28's backoff), record `error`/`judgeError` and go on, call `onRecord` (the CLI saves after every question), store each source's text, add a model re-ranker's cost, keep `bestScore`, honor `RAG_MIN_SCORE`; `judgeAll` skips "no evidence" records; `loadDataset(files, { optional })`; CLIs use `fileURLToPath` and `realpathSync` (symlinks); the gold check compares stored bodies; `label.mjs` shows source text and asks "refused"; `calibrate.mjs` covers refused. Tests: still 10, steps 2, 4, 7, 10; the reviewer's 178 mutants plus 95 new ones all caught except equivalents. Still to do: text (gate table, refusal rule, kappa null, retries, Break it 3 "inside the try", HP1 gold at gain 3, HP2 "same index" and seed needs an adapter change, MT-Bench wording, embeddinggemma unloaded, the chapter's q14 example replaced by a question not in the set, q28 and q34 paraphrased and given second gold passages), re-judge the E2B and E4B runs, rerun Qwen3 (its first run died at judgment 15 when a reviewer's runaway mutant hit the memory cgroup's OOM killer, losing all 18 answers: the motivating example for saving as you go).
- **Chapter 43 (code, tests, starter, reference and doc text done in the evening; not yet exported, committed, or rerun against the reviewer's mutants):** route tests for its failure paths (cancel, 503, budget 429, exact prompt, owner from the session only); `selectEvidence` and long notes; ingest ids must include the owner (and Chapter 44's `goldIndex` with it), cut titles by code points, only delete notes ingest made; `chunkByHeading` tests (indented closing fences, blank line after a heading, `~~~` in a backtick fence, a fence with an info string inside a longer one, `# C#`); `chunkFixed` (a word is a run of non-whitespace; refuse bad options before anything else, so `overlap >= size` can't loop forever); `buildRagPrompt` escaping (all occurrences, any case, no `>`); `rerankPrompt` escapes titles; the model re-ranker gets the signal and a timeout; a failed cross-encoder load isn't cached; `checkCitations` sorts numerically; `parseRanking` accepts `**3**` and `#1`; text items 12a to 12g.
- **Chapter 42:** reviewer still running.

## Ids and facts for the rest of the batch

- Doc tabs: Part V `c299ceb3-62ab` (body `114b7cfd-23ed`, order `b5`), Chapter 40 `6fbb8937-cf1b` (body `5fdafe26-1235`, order `b40`); its loop widget `2331b596-3ba2`. Chapter 41 `45be3bb3-9b3b` (body `ab17c859-79ec`); its widget `c19546a9-f09d`. Chapter 42 `7040ee48-48d5` (body `ec77b58e-6a95`); its HNSW widget `d404d603-4759`. Chapter 43 `d5487e0b-10ab` (body `09ce72d8-5478`); its pipeline widget `732a257c-199f`. Chapters 41 to 44 get orders `b41` to `b44` under Part V.
- AlgoMaster's AI Engineering course (`https://algomaster.io/learn/ai-engineering/<slug>`) replaced its Generative AI and RAG courses; every lesson loaded on 2026-12-19. Start here's rows 40 to 44 still name the old courses: fix them at the end of the batch.
- Ollama's log shows the sampler chain and prompt truncation (`truncating input prompt`): Qwen3's overlong prompt is cut silently, Gemma's refused with a 400.
- Gemini's docs: 3.5 Flash and later ignore temperature, top-p and top-k. Prices on 2026-12-19: 2.5 Flash-Lite $0.10/$0.40, 3.8 Flash $0.75/$3.75 (to $1.50/$7.50 on January 1, 2027), Gemini Embedding 001 $0.15 per million.
- Chapter 42's vector tests: `docker run -d --name pgvector-try -e POSTGRES_PASSWORD=dev -p 127.0.0.1:5442:5432 pgvector/pgvector:pg16` (or the chapter's `compose.vectors.yaml`), then `VECTOR_TESTS=1`. Its book benchmark caches EmbeddingGemma's vectors in `vectors/.bench-cache/`; embedding the 1,993 paragraphs took about 7 minutes on the sandbox CPU.
- Chapter 43's corpus in the sandbox: databases `rag_exp`, `rag_exp_search` (local Postgres) and `rag_exp_vectors` (pgvector); the comparison's output is in the scratchpad's `exp43/compare.md`. The Docker daemon stops after 2 hours: restart it and `docker start pgvector-try`.
