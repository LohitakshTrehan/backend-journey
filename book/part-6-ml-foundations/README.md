# Part VI · ML foundations

Part VI is optional. It opens what Part V used as a given: how a model learns its weights from data. It builds machine learning from the math up: gradients and losses; the workflow of data, features and evaluation; classic models; neural networks from scratch; deep learning with PyTorch; transformers from the inside; and a recommender served in production. Each chapter builds its core idea from scratch in NumPy; in most chapters from 50 on, it then uses the library practitioners use, scikit-learn or PyTorch, and compares the two. Part VI runs from week 63 to week 76.

It ends with a recommender you trained, answering from a small Python service, with its inputs watched for drift.

That recommender takes something from every chapter before it, so skip none of them. They also build on each other, so read them in order. Press **Back** to see what comes back from each one, and where. The names needn't mean much yet: each chapter explains its own.

![Chapter 55's recommender is built from the chapters before it](../images/part-6-map.png)

*[Click here to play with this interaction](../assets/part-6-map/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7b116e8b-e0c0).*

| Chapter | Estimated hours | Weeks |
| --- | --- | --- |
| [49 · Just enough math for ML](49-just-enough-math-for-ml.md) | 12–16 | 63–64 |
| [50 · The ML workflow](50-the-ml-workflow.md) | 12–16 | 65–66 |
| [51 · Classic models](51-classic-models.md) | 12–16 | 67–68 |
| [52 · Neural networks from scratch](52-neural-networks-from-scratch.md) | 12–16 | 69–70 |
| [53 · Deep learning with PyTorch](53-deep-learning-with-pytorch.md) | 12–16 | 71–72 |
| [54 · Transformers from the inside](54-transformers-from-the-inside.md) | 12–16 | 73–74 |
| [55 · Ranking, recommendations and ML in production](55-ranking-recommendations-and-ml-in-production.md) | 12–16 | 75–76 |

Each chapter takes two weeks of 6 to 8 hours. The labs are standalone Python 3.12 folders in `labs/`, each with a `pyproject.toml` and a `uv.lock`: `uv sync` installs one, and `uv run pytest` runs its tests, which are small, seeded and fast on a laptop's CPU. Where a lab needs a public dataset, a script in the lab downloads it, and none is committed. Every chapter has a section on running models in production: leakage, skew between training and serving, offline and online metrics, A/B tests and monitoring, each where it fits.

Your Mac runs every lab. Where a training run is slow on an M1, as Chapter 53's and Chapter 54's may be, the chapter offers a free GPU notebook on Kaggle as a fallback, and Kaggle's competitions appear in Hard problems, scored on their leaderboards. Part VI cites DDIA only in Chapter 55.
