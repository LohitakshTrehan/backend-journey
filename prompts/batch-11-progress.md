# Batch 11 progress

The session writing batch 11 (`prompts/batch-11.md`) keeps this file current, so a restarted session can pick up where it stopped.

## How to resume

1. Read `CLAUDE.md`, `prompts/batch-11.md` and this file.
2. Python: `/usr/bin/python3.12` and `uv` 0.11 are in the sandbox. A scratch venv with every package: `uv venv -p /usr/bin/python3.12 venv`, then `uv pip install numpy==2.5.5 scikit-learn==1.10.0 pytest==9.2.0 pytest-randomly==5.1.0 pillow fastapi==0.168.4 uvicorn==0.58.0 httpx==0.29.0 onnx==1.24.0 onnxruntime==1.32.0 onnxscript==0.7.2`, then `uv pip install --index-url https://download.pytorch.org/whl/cpu torch==2.16.0` and `uv pip install --no-deps --index-url https://download.pytorch.org/whl/cpu torchvision==0.29.1`, and copy torchvision 0.29.2's `datasets/utils.py` over the installed one (see below).
3. The `reference-solutions` worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`. Batch 11's references go in `solutions/labs/ch52-cnn/` and so on.
4. The DDIA extract: `pdftotext -layout <the owner's upload> <scratchpad>/ddia/ddia.txt`, then `DDIA_TEXT=... python3 tools/ddia_pages.py toc 10`. Never commit it.

## The owner's choices (2026-12-22)

- **52:** linear warmup then cosine decay in the lab (one-cycle and step decay explained in the lesson); the NumPy convolution has its backward pass (im2col and col2im), checked against PyTorch's autograd.
- **53:** Chapter 40's BPE and sampler ported to Python as complete code, checked against the JavaScript on the same text; the model is 4 layers, 4 heads, 128 dimensions and a context of 128 (about 0.84M weights by characters, 1.07M with a 1,024-token BPE), 5,000 steps for the chapter's numbers; a 6-layer, 2.8M model trained longer is the Kaggle Hard problem.
- **54:** matrix factorization by **SGD** (not ALS; the owner chose SGD over the recommendation), two towers in PyTorch in the lab, and scikit-learn's `HistGradientBoostingClassifier` as the ranker.

## Checked in the sandbox on 2026-12-22

- PyPI on 2026-12-22: numpy 2.5.5, torch 2.16.0 (2026-12-17), torchvision 0.29.2 (2026-10-28, `py3-none` wheels on torch's stable ABI, `torch>=2.14.0`, with a macOS arm64 wheel), scikit-learn 1.10.0, pytest 9.2.0, pytest-randomly 5.1.0, fastapi 0.168.4, uvicorn 0.58.0, httpx 0.29.0, pydantic 2.14.4, starlette 1.11.2, onnx 1.24.0, onnxruntime 1.32.0, onnxscript 0.7.2, pillow 13.0.0.
- **torchvision in the sandbox:** PyPI's Linux x86 wheel of 0.29.2 is the CUDA build (`_C_stable.so` needs `libcudart.so.13`), so with the CPU torch it fails to import (`operator torchvision::nms does not exist`). The CPU index has torchvision only to 0.29.1+cpu, which loads with torch 2.16.0+cpu. The only Python difference from 0.29.2 is `datasets/utils.py`'s `tar.extractall(..., filter="data")`, so the venv runs 0.29.1+cpu with 0.29.2's `datasets/utils.py` copied in. The book pins 0.29.2 from PyPI. ERRATA says so.
- **CIFAR-10** through `torchvision.datasets.CIFAR10(download=True)`: `https://www.cs.toronto.edu/~kriz/cifar-10-python.tar.gz` (redirects to `cave.cs.toronto.edu`), 170,498,071 bytes, MD5 `c58f30108f718f92721af3b95e74349a` (torchvision's check), SHA-256 `6d958be074577803d12ecdefd02955f39262c83c16fe9348329d7fe0b5c001ce`; about 6 minutes at 0.5 MB/s here. 50,000 training and 10,000 test images, 32 by 32, uint8.
- **MovieLens 100K:** `https://files.grouplens.org/datasets/movielens/ml-100k.zip`, 4,924,029 bytes, SHA-256 `50d2a982c66986937beb9ffb3aa76efe955bf3d5c6b761f4e3a7cd717c6a3229`; `u.data` `06416e597f82b7342361e41163890c81036900f418ad91315590814211dca490`, `u.item` `553841ebc7de3a0fd0d6b62a204ea30c1e651aacfb2814c7a6584ac52f2c5701`, `u.user` `f120e114da2e8cf314fd28f99417c94ae9ddf1cb6db8ce0e4b5995d40e90e62c`. 100,000 ratings, 943 users, 1,682 movies, 1997-09-20 to 1998-04-22. License: research use, no redistribution, no commercial use without permission, cite Harper and Konstan (2015). GroupLens's server chains to "emSign Root CA - G1", which is in Mozilla's bundle of 2026-12-03 (curl.se) but not in the sandbox's CA bundle: the sandbox downloads with that root added to a copy of `/root/.ccr/ca-bundle.crt` (`SSL_CERT_FILE`, sandbox only).
- 68% of MovieLens users rated everything within one day (median span 49 minutes). A global time split at the 80th percentile of time (1998-03-07) leaves 301 test users, 109 with history.
- **Timing (sandbox CPU, 4 cores):** a tiny GPT (4 layers, 4 heads, 128 dims, context 128, batch 32) takes about 74 ms a step (0.84M weights, characters) and 76 ms with a 1,024-token vocabulary; 6 layers, 192 dims, context 256: 418 ms. A CNN of six 3-by-3 conv layers with batch norm at width 32 (289K weights): about 84 ms a batch of 128, about 33 s an epoch; width 64 (1.15M): about 112 s an epoch.
- **AlgoMaster:** the ML System Design course (`/learn/ml-system-design/...`) has two-tower-architecture, multi-stage-ranking, embedding-based-retrieval, feature-stores, feature-serving, data-and-model-drift-detection, model-monitoring, ab-testing-for-ml, online-evaluation, offline-evaluation, design-product-recommendation-system, design-video-recommendation-system, data-sampling-and-augmentation, loss-functions-and-optimization, hyperparameter-tuning, transfer-learning-and-fine-tuning, distributed-training, model-optimization, embeddings-and-representation-learning; the AI/ML animations (`/animations/ai-ml/...`) have ml-optimizers, ml-regularization, ml-feature-scaling, ai-vision-transformer, ai-self-attention, ai-multi-head-attention, ai-attention-masking, ai-positional-encoding, ai-rope, ai-transformer-block, ai-layer-norm, ai-kv-cache, ai-gpt-generation-loop, ai-bpe, ai-token-sampling, ml-two-tower, ml-multistage-ranking, ml-feature-store, ml-training-serving-skew, ml-data-drift, ml-model-monitoring, ml-shadow-deployment; the AI Engineering course has transformer-architecture, how-llms-generate-text and llm-training-pipeline. No CNN animation. Check every title before citing.
- **DDIA** chapter 10 sections: "The Output of Batch Workflows" 411-414; chapter 11: "Keeping Systems in Sync" 452-454, "Change Data Capture" 454-457, "Stream Joins" 472-476 (from `tools/ddia_pages.py toc`).

## Doc tabs

- Ch 52 tab `54b242ee-7a55` (order `b52` under Part VI), body `40a0c3a0-d345`; pending blocks (session m7ag7wnht1n) `.417` sections 1-2, `.418` 3, `.419` 4 (diagram), `.420` 5-6, `.421` 7, `.422` 8-9, `.423` 10-11, `.424` 12-13, `.425` 14-15, `.426` 16 (Lab), `.427` 17-18, `.428` 19, `.429` 20-21. im2col widget `24d85087-9566` (screenshot in `book/images/ch52-im2col.png`).
- Ch 53 tab `18721a51-4d25` (order `b53`), body `f0c66430-5b4a`; pending `.425` sections 1-2, `.426` 3, `.427` 4-5, `.428` 6 (diagram), `.429` 7, `.430` 8, `.431` 9-10, `.432` 11-12, `.433` 13 (Lab), `.434` 14-15, `.435` 16, `.436` 17-18. Block widget `395de415-cef7` (`book/images/ch53-block.png`).
- Ch 54 tab `5bd79fb9-cf09` (order `b54`), body `40429a23-3a06`; pending `.503` sections 1-2, `.504` 3 (diagram), `.505` 4, `.506` 5, `.507` 6-7, `.508` 8, `.509` 9, `.510` 10, `.511` 11, `.512` 12-13, `.513` 14 (Lab), `.514` 15-16, `.515` 17, `.516` 18-19. Stages widget `8fad9854-f9b8` (`book/images/ch54-stages.png`).
- Doc sections filled (2026-12-22, about 06:55 UTC): Ch 52 all but `.417` (1-2, the fair MLP table), `.427` (17-18, Break it), `.428` (19, Hard problem runs); Ch 53 all but `.427` (4-5, positions), `.429` (7, chars and BPE), `.430` (8, cache and samples), `.433` (13, times), `.434` (14-15, Break it); Ch 54 all but `.503` (1-2, look and leak), `.506` (5, towers), `.507` (6-7, candidates, rank, importance), `.509` (9, serve), `.510` (10, drift), `.513` (14, times), `.514` (15-16, Break it), `.515` (17, Hard problem 1's ONNX run).
- Drafts: `<scratchpad>/drafts/ch52.md`, `ch53.md`, `ch54.md`; `<scratchpad>/queue2.sh` runs Ch 52's quiet rerun, then Ch 53's and Ch 54's experiments (outputs in `run52/out-*-quiet.md`, `r53/labs/ch53-transformer/out-all.md`, `run54/out-all.md`) (`@@TABLE name@@` markers wait for the experiments' tables).

## State of the work (update as it moves)

- References live in the `reference-solutions` worktree (`<scratchpad>/refsol/solutions/labs/ch52-cnn`, `ch53-transformer`, `ch54-recommender`); all three reference suites pass (21, 18 and 27 tests). Ch 52's starter is in `labs/ch52-cnn/` (from `tools/stub_py.py`; `<scratchpad>/steps52.sh` rebuilds each step's state: 0, 3, 5, 9, 11, 14, 21 passing). Ch 53's and 54's starters are in `labs/` (Ch 54's regenerated from the final reference; its step counts need rechecking: 2, 6, 8, 11, 14, 17, 21, 26 expected).
- Ch 52's experiments run from `<scratchpad>/run52/` (a copy of the reference with `data` linked to `<scratchpad>/data-cifar`), by `runall.sh`, writing `out-<name>.md`. Its first two epochs were slowed by other work: rerun `train` alone at the end (delete `checkpoints/train`), and the `conv` and `devices` experiments too.
- Ch 52 measured so far (sandbox CPU, 4 threads): main run 15 epochs, test 0.874 (validation 0.880), about 33 s an epoch; no augmentation: train 0.990, test 0.860; constant rate: test 0.822; conv: loops 1,608 ms, im2col 4.1 ms forward and 3.7 backward, PyTorch 0.20 and 1.17 (float64).
- Ch 54 design: BPR (pairwise SGD) for the factorization; two towers with the logQ correction (without it, warm recall 0.06 against 0.25 on the made-up data) and id dropout for cold users; HGB ranker with `early_stopping=False`; SQLite store in WAL mode, `record_rating` with `BEGIN IMMEDIATE`; PSI with a missing-value bin; FastAPI with `httpx2` for the test client (Starlette 1.11 warns that `httpx` is deprecated). The made-up data has a hidden taste factor, so the factorization beats popularity.
- Gemma 3 1B's config (`unsloth/gemma-3-1b-it` on Hugging Face): 26 layers, hidden 1,152, MLP 6,912, 4 query heads and 1 key-value head of 256, vocabulary 262,144, context 32,768, RoPE, sliding window 512 on five layers in six. For Ch 53's comparison table.

- Mutant lists: `<scratchpad>/mutants/m52.py`, `m53.py`, `m54.py` (run with `tools/mutate_py.py LAB MUTANTS --work DIR`, after linking the scratch venv as the lab's `.venv`). Run them only when no timed experiment is running.
- Tests strengthened after the starters were made (copy the reference tests into `labs/` again before committing): Ch 52 `test_model.py` (average pool), `test_train.py` (weighted epoch loss, the generator advances, stopper count, `weights_only` refusal, a new seed each epoch, history lr, scheduler steps); Ch 53 `test_generate.py` (a third test: the cache is used, evaluation mode) and `test_train.py` (clipping), now 18 tests: 2, 5, 8, 13, 16, 18 by step; Ch 54's starter must be regenerated (`fit_towers` gained `correct`; experiments, `pipeline.py` `__main__`, `.gitignore`).
- Ch 52 numbers: MLP at peak 0.1 reached test 0.466 (1,707,274 weights): rerun it at 0.02 for a fair table; no batch norm 0.816; eval mode 0.874, training mode 0.846 (batch 512) and 0.814 (16), eval again after 0.851; classes: cat 0.743 worst, cat as dog 97, dog as cat 92. The quiet rerun's epochs took 33 to 39 s (my test runs leaked in): quote "about 33 to 39 s an epoch", no seconds column.

## Steps

- [x] Setup: venv, data, DDIA extract, AlgoMaster, the owner's choices
- [x] Chapter 52: lab, mutants, runs, draft, doc, export, commit (4d6ef61)
- [x] Chapter 53: lab, mutants, runs, draft, doc, export, commit (42de118)
- [x] Chapter 54: lab, mutants, runs, draft, doc, export, commit (2571aed)
- [x] Indexes (Part VI page, Start here rows 52 to 54 and "Written so far", READMEs, postprocess, CLAUDE.md, solutions/README.md); links checked
- [x] Reviews (one technical reviewer per chapter, one reading reviewer), fixes, ERRATA
- [x] Final report; propose Part VI's audit

## After the chapters (2026-12-22, about 09:00 UTC)

- All three chapters are in the doc, exported, and committed on `main` (4d6ef61, 42de118, 2571aed); references on `reference-solutions` (b963d6c), with `solutions/sandbox-batch11/` holding the Hard problem checks.
- Counts: Ch 52 fails all 21 (steps 3, 5, 9, 11, 14, 21); Ch 53 fails 17 of 19 (5, 8, 13, 17, 19); Ch 54 fails 24 of 26 (6, 8, 11, 14, 17, 21, 26). Random order twice: all pass.
- Mutants: 52: 62, 3 accepted at first (2 closed, 1 equivalent); 53: 48, 9 (7 closed, 2 equivalent); 54: 62, 4 (all closed). Lists in `<scratchpad>/mutants/`.
- Found while writing: Ch 53's raw sinusoidal table drowned the tokens (fixed: divided by sqrt(C)); Ch 54's live store seemed to hurt warm users (the review's McNemar test showed it was noise); `tools/check_quotes.py` now parses fences by line.
- Next: reviews (one technical reviewer per chapter, one reading reviewer for the page and the three chapters), then fixes, ERRATA, the final report.

## After the reviews (2026-12-22)

- Three technical reviewers (194, 152 and 142 wrong implementations) and one reading reviewer. Two fixer agents strengthened Chapters 52's and 54's tests; Chapter 53's were strengthened in this session. Every finding reproduced before fixing; ERRATA has a row per chapter.
- Counts: Ch 52 still fails all 21 (steps 3, 5, 9, 11, 14, 21); Ch 53 fails 19 of 22 (6, 9, 15, 19, 22); Ch 54 still fails 24 of 26 (6, 8, 11, 14, 17, 21, 26). References pass in random order, twice.
- Mutants rerun on the final code: 52: 258, 27 accepted (6 correct controls, 16 equivalent, 3 harmless, 2 GPU-only); 53: 152, 20 accepted (equivalent, harmless, the BOM case, MPS-only); 54: 217 review + 27 fixer, 23 accepted (all equivalent).
- Reruns on a quiet CPU: Ch 53 attention (PyTorch on one thread), Ch 54 serve (three modes with McNemar), importance (per-user AUC, user features shuffled between users), drift.
- Done at the owner's request: Chapter 40's `decode` and `tokenText` keep a leading BOM (`ignoreBOM: true`); its round-trip test and Chapter 53's fixture check it.
