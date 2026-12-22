# Batch 10 progress

The session writing batch 10 (`prompts/batch-10.md`) keeps this file current, so a restarted session can pick up where it stopped.

## How to resume

1. Read `CLAUDE.md`, `prompts/batch-10.md` and this file.
2. Python: `/usr/bin/python3.12` and `uv` 0.11 are in the sandbox. A scratch venv with every package: `uv venv -p /usr/bin/python3.12 .venv`, then `uv pip install numpy==2.5.5 scikit-learn==1.10.0 pytest==9.2.0 pytest-randomly==5.1.0`, and `uv pip install --index-url https://download.pytorch.org/whl/cpu torch==2.16.0` (sandbox only: the book installs `torch` from PyPI).
3. The `reference-solutions` worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`. Batch 10's references go in `solutions/labs/ch48-math/` and so on.

## Checked in the sandbox on 2026-12-22

- PyPI on 2026-12-22: numpy 2.5.5, scikit-learn 1.10.0, pytest 9.2.0, pytest-randomly 5.1.0, torch 2.16.0 (all need Python 3.11 or 3.12 and later).
- UCI SMS Spam Collection: `https://archive.ics.uci.edu/static/public/228/sms+spam+collection.zip`, 203,415 bytes, SHA-256 `1587ea43e58e82b14ff1f5425c88e17f8496bfcdb67a583dbff9eefaf9963ce3`; `SMSSpamCollection` 5,574 lines (4,827 ham, 747 spam), SHA-256 `7d039a24a6083ed9ef0f806ebad56bbb976e3aeb8de05669173bfdc4996c239d`; 5,171 distinct texts, 403 repeated copies (a natural leakage trap).
- California housing: `fetch_california_housing` downloads `cal_housing_py3.pkz` (366,871 bytes) from figshare; 20,640 rows, 8 features; source StatLib `houses.zip` (Pace and Barry, 1997).
- Digits: `load_digits` ships with scikit-learn (1,797 images, 8 by 8).
- **AlgoMaster has no "ML: Mathematical Foundations", "Core ML Concepts", "Supervised Learning" or "Deep Learning" course** (`/learn/machine-learning`, `/learn/ml`, `/learn/deep-learning` answer 404). It has the **ML System Design** course (`/learn/ml-system-design/...`, 61 lessons: fundamentals, data, training, evaluation, A/B tests, deployment, monitoring, drift, and a spam detection design), the **AI/ML animations** (`/animations/ai-ml/ml-...`: gradient descent, linear and logistic regression, backpropagation, decision tree, random forest, gradient boosting, k-means, precision-recall, ROC, cross-validation, regularization, optimizers, activation functions, training-serving skew, data drift), and the Python course's NumPy lessons (`/learn/python/numpy-basics`, `numpy-arrays`, `numpy-operations`). Start here's rows 48 to 54 name courses that don't exist: fix 48 to 51 with the indexes; tell the owner rows 52 to 54 need the same in batch 11.

## Steps

- [x] Chapter 48: lab, runs, draft, doc, export, commit (Start here row 48 and indexes wait for step 4)
- [x] Chapter 49: lab, runs, draft, doc, export, commit
- [x] Chapter 50: lab, runs, draft, doc, export, commit
- [x] Chapter 51: lab, runs, draft, doc, export, commit
- [x] Part VI page (tab `b6`; its chapter links filled as each chapter was written)
- [x] Indexes (Start here, READMEs, postprocess, CLAUDE.md, solutions/README.md); Part VI's 116 links checked (98 pages by title, 18 YouTube links by oEmbed)
- [x] Reviews (one technical reviewer per chapter, one reading reviewer), fixes, ERRATA (all four chapters and the Part VI page fixed and pushed)
- [ ] Final report

## Doc tabs (created 2026-12-22)

- Part VI tab `7b116e8b-e0c0` (order `b6`), body `162590c3-49ae`.
- Ch 48 tab `5cd8f4d4-8e44` (order `b48` under Part VI), body `f9f08ee4-f0ff`; pending blocks (session m7ag7wnht1n) `.467` sections 1-2, `.468` 3-4, `.469` 5, `.470` 6, `.471` 7 (diagram), `.472` 8-9, `.473` 10-12, `.474` 13, `.475` 14 (Lab), `.476` 15-16, `.477` 17, `.478` 18-19.
- Draft and rendered draft: `<scratchpad>/drafts/ch48.md`, `ch48.rendered.md` (render with `tools/render_draft.py` after the starter is in `labs/ch48-math/`).
- Ch 49 tab `f4f5ec20-6b15` (order `b49`), body `fc8721df-c67e`; pending `.408` 1, `.409` 2 (diagram), `.410` 3-4, `.411` 5, `.412` 6, `.413` 7-8, `.414` 9-10, `.415` 11-12, `.416` 13, `.417` 14 (Lab), `.418` 15-16, `.419` 17, `.420` 18-19. Workflow widget `813d4d35-bf98`. Ch 48's widget `6372cd5a-4347`.
- Ch 50 tab `7a0239c9-3e1d` (order `b50`), body `b5c1d90e-a485`; pending `.464` 1-2, `.465` 3 (diagram), `.466` 4, `.467` 5-6, `.468` 7, `.469` 8-9, `.470` 10, `.471` 11 (Lab), `.472` 12-13, `.473` 14, `.474` 15-16. Tree widget `4995afb1-e59d`.
- Ch 51 tab `7d2028f2-fc36` (order `b51`), body `04ffe072-064a`; pending `.435` 1-2, `.436` 3 (diagram), `.437` 4-5, `.438` 6, `.439` 7-8, `.440` 9, `.441` 10 (Lab), `.442` 11-12, `.443` 13, `.444` 14-15. Graph widget `353da3ba-02da`.

## Reviews (started 2026-12-22)

- One technical reviewer per chapter (scratch folders `<scratchpad>/rv48` to `rv51`: chapter, starter, reference with a venv, `mutate.py`), and one reading reviewer for the Part VI page and Chapters 48 to 51 (`<scratchpad>/rvread`). They report only; reproduce each finding before fixing it, then log it in ERRATA.
