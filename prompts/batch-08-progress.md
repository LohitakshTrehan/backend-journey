# Batch 8 progress

The session writing batch 8 (`prompts/batch-08.md`) keeps this file current, so a session restarted after a usage limit, or a new one, can pick up where it stopped. Each finished chapter is committed and pushed (doc, lab, reference, export, ERRATA, `CLAUDE.md`), so a stop loses at most the chapter in progress.

## How to resume

1. Read `CLAUDE.md`, `prompts/batch-08.md` and this file.
2. Restart the sandbox services if the container is new: Postgres and Redis (`CLAUDE.md`'s "Sandbox notes"), Docker (its "Running Docker" step 1), and Ollama: download `https://ollama.com/download/ollama-linux-amd64.tar.zst` to the scratchpad, unpack it with `zstd`, then `SSL_CERT_FILE=/root/.ccr/ca-bundle.crt OLLAMA_MODELS=<scratchpad>/ollama-models ollama serve`, and pull `gemma4:e2b` and `embeddinggemma` (about 30 seconds).
3. The `reference-solutions` worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`.
4. Carry on from the first unchecked step below.

## Checked in the sandbox on 2026-12-19

- Ollama 0.40.24 serves `gemma4:e2b` (Q4_K_M, about 6.5 tokens a second on the sandbox's 4 CPU cores) and `embeddinggemma` (768 dimensions, vectors already of length 1). `/api/generate` returns `prompt_eval_count`, `eval_count`, `eval_duration` and, with `logprobs: true` and `top_logprobs`, each token's log probability and alternatives; `/api/ps` lists loaded models.
- pgvector: `mirror.gcr.io/pgvector/pgvector:pg16`, tagged `pgvector/pgvector:pg16`, runs extension version 1.0.0 on port 5442.
- transformers.js 4.3.2 runs cross-encoders in Node: `mixedbread-ai/mxbai-rerank-xsmall-v1` (8-bit, about 96 MB, ranked a 3-document check correctly) and `Xenova/ms-marco-MiniLM-L-6-v2` (8-bit, about 24 MB, put the right document second). Downloads from huggingface.co need `NODE_USE_ENV_PROXY=1` in the sandbox.

## Steps

- [x] Sandbox set up, unknowns tried
- [ ] Chapter 40
- [ ] Chapter 41
- [ ] Chapter 42
- [ ] Chapter 43
- [ ] Chapter 44
- [ ] Part V page and every index
- [ ] Reviews (one technical reviewer per chapter, one reading reviewer), fixes, ERRATA
- [ ] Final report to the owner
