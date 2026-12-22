# Part VI · ML foundations

Part VI is optional. It opens what Part V used as a given: how a model learns its weights from data. It builds machine learning from the math up: gradients and losses, the workflow of data, features and evaluation, classic models, neural networks from scratch, deep learning with PyTorch, transformers from the inside, and a recommender served in production. Each chapter builds its core idea from scratch in NumPy; in most chapters from 49 on, it then uses the library practitioners use, scikit-learn or PyTorch, and compares the two. Part VI runs from week 61 to week 74.

It ends with a recommender you trained, answering from a small Python service, with its inputs watched for drift.

| Chapter | Estimated hours | Weeks |
| --- | --- | --- |
| [48 · Just enough math for ML](48-just-enough-math-for-ml.md) | 12–16 | 61–62 |
| [49 · The ML workflow](49-the-ml-workflow.md) | 12–16 | 63–64 |
| [50 · Classic models](50-classic-models.md) | 12–16 | 65–66 |
| [51 · Neural networks from scratch](51-neural-networks-from-scratch.md) | 12–16 | 67–68 |
| [52 · Deep learning with PyTorch](52-deep-learning-with-pytorch.md) | 12–16 | 69–70 |
| [53 · Transformers from the inside](53-transformers-from-the-inside.md) | 12–16 | 71–72 |
| [54 · Ranking, recommendations and ML in production](54-ranking-recommendations-and-ml-in-production.md) | 12–16 | 73–74 |

Each chapter takes two weeks of 6 to 8 hours. The labs are standalone Python 3.12 folders in `labs/`, each with a `pyproject.toml` and a `uv.lock`: `uv sync` installs one, and `uv run pytest` runs its tests, which are small, seeded and fast on a laptop's CPU. Where a lab needs a public dataset, a script in the lab downloads it, and none is committed. Every chapter has a section on running models in production: leakage, skew between training and serving, offline and online metrics, A/B tests and monitoring, each where it fits.

Your Mac runs every lab. Where a training run is slow on an M1, as Chapter 52's and Chapter 53's may be, the chapter offers a free GPU notebook on Kaggle as a fallback, and Kaggle's competitions appear in Hard problems, scored on their leaderboards. Part VI cites DDIA only in Chapter 54.
