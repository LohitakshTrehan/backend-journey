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

## Ids and facts for the rest of the batch

- Doc tabs: Part V `c299ceb3-62ab` (body `114b7cfd-23ed`, order `b5`), Chapter 40 `6fbb8937-cf1b` (body `5fdafe26-1235`, order `b40`); its loop widget `2331b596-3ba2`. Chapter 41 `45be3bb3-9b3b` (body `ab17c859-79ec`); its widget `c19546a9-f09d`. Chapter 42 `7040ee48-48d5` (body `ec77b58e-6a95`); its HNSW widget `d404d603-4759`. Chapter 43 `d5487e0b-10ab` (body `09ce72d8-5478`); its pipeline widget `732a257c-199f`. Chapters 41 to 44 get orders `b41` to `b44` under Part V.
- AlgoMaster's AI Engineering course (`https://algomaster.io/learn/ai-engineering/<slug>`) replaced its Generative AI and RAG courses; every lesson loaded on 2026-12-19. Start here's rows 40 to 44 still name the old courses: fix them at the end of the batch.
- Ollama's log shows the sampler chain and prompt truncation (`truncating input prompt`): Qwen3's overlong prompt is cut silently, Gemma's refused with a 400.
- Gemini's docs: 3.5 Flash and later ignore temperature, top-p and top-k. Prices on 2026-12-19: 2.5 Flash-Lite $0.10/$0.40, 3.8 Flash $0.75/$3.75 (to $1.50/$7.50 on January 1, 2027), Gemini Embedding 001 $0.15 per million.
- Chapter 42's vector tests: `docker run -d --name pgvector-try -e POSTGRES_PASSWORD=dev -p 127.0.0.1:5442:5432 pgvector/pgvector:pg16` (or the chapter's `compose.vectors.yaml`), then `VECTOR_TESTS=1`. Its book benchmark caches EmbeddingGemma's vectors in `vectors/.bench-cache/`; embedding the 1,993 paragraphs took about 7 minutes on the sandbox CPU.
- Chapter 43's corpus in the sandbox: databases `rag_exp`, `rag_exp_search` (local Postgres) and `rag_exp_vectors` (pgvector); the comparison's output is in the scratchpad's `exp43/compare.md`. The Docker daemon stops after 2 hours: restart it and `docker start pgvector-try`.
