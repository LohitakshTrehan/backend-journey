"""Chapter 49's experiments. Complete: run them once your tests pass.

    uv run python experiments.py rates        # learning rates around the edge of divergence
    uv run python experiments.py batches      # batch, mini-batch and stochastic gradient descent
    uv run python experiments.py scaling      # the same fit on raw and on scaled features
    uv run python experiments.py conditioning # normal equations against lstsq on nearly equal columns
    uv run python experiments.py softmax      # softmax done naively and with the max subtracted
    uv run python experiments.py all

Each prints a Markdown table. Copy them into notes/ch49.md.
"""

import sys
import time
import warnings

import numpy as np

from data import make_collinear, make_line
import linreg as lb
from linreg import (
    Diverged,
    fit_closed_form,
    fit_lstsq,
    fit_scaler,
    gradient_descent,
    max_stable_lr,
    mse,
    scale,
    with_bias,
)
from softmax import cross_entropy, softmax

W_TRUE = np.array([2.0, -3.0, 0.5])
B_TRUE = 4.0


def table(header, rows):
    print("| " + " | ".join(header) + " |")
    print("| " + " | ".join("---" for _ in header) + " |")
    for row in rows:
        print("| " + " | ".join(str(c) for c in row) + " |")
    print()


def epochs_to_reach(losses, target):
    for epoch, loss in enumerate(losses):
        if loss <= target:
            return epoch
    return None


def rates():
    X, y = make_line(1000, W_TRUE, B_TRUE, noise=0.5, seed=0, offset=[1.0, -2.0, 0.5], scale=[1.0, 2.0, 0.5])
    best = mse(X, y, *fit_closed_form(X, y))
    edge = max_stable_lr(X)
    print(f"Edge of divergence: lr = {edge:.4f}. Best possible loss {best:.4f}.\n")
    rows = []
    for share in [0.01, 0.1, 0.5, 0.9, 0.99, 1.01, 1.1]:
        lr = share * edge
        try:
            fit = gradient_descent(X, y, lr=lr, epochs=5000)
            reached = epochs_to_reach(fit.losses, best * 1.0001)
            after = fit.losses[10]
            rows.append([f"{share:.2f}", f"{lr:.4f}", f"{after:.4f}", reached if reached is not None else "not in 5,000"])
        except Diverged as e:
            rows.append([f"{share:.2f}", f"{lr:.4f}", "-", f"diverged at epoch {e.epoch}"])
    table(["Share of the edge", "lr", "Loss after 10 epochs", "Epochs to within 0.01% of the best"], rows)


def rows_to_within(X, y, target, lr, batch_size, seed, limit):
    """Steps like gradient_descent, checking the loss on all rows after every step: rows read until
    the loss is within target, or None after limit rows."""
    n, d = X.shape
    w, b = np.zeros(d), 0.0
    rng = np.random.default_rng(seed)
    read = 0
    while read < limit:
        for rows in lb.batches(n, batch_size, rng):
            dw, db = lb.mse_grad(X[rows], y[rows], w, b)
            w, b = w - lr * dw, b - lr * db
            read += len(rows)
            if mse(X, y, w, b) <= target:
                return read
            if read >= limit:
                return None
    return None


def batches():
    X, y = make_line(200_000, np.linspace(-2, 2, 10), 1.0, noise=1.0, seed=1)
    best = mse(X, y, *fit_closed_form(X, y))
    print(f"200,000 rows, 10 features. Best possible loss {best:.4f}.\n")
    rows = []
    for name, batch_size, lr in [("Batch", None, 0.5), ("Mini-batch of 64", 64, 0.05), ("Stochastic (1)", 1, 0.001)]:
        start = time.perf_counter()
        fit = gradient_descent(X, y, lr=lr, epochs=3, batch_size=batch_size, seed=2)
        seconds = (time.perf_counter() - start) / 3
        steps = 1 if batch_size is None else -(-len(y) // batch_size)
        limit = 1_000_000 if batch_size != 1 else 20_000
        read = rows_to_within(X, y, best * 1.01, lr, batch_size, 2, limit=limit)
        gap = 100 * (fit.losses[-1] - best) / best
        rows.append([
            name, lr, f"{steps:,}", f"{seconds:.3f}",
            f"{read:,}" if read is not None else f"not in {limit:,}",
            f"{fit.losses[1]:.4f}", f"{fit.losses[3]:.4f} ({gap:.2f}% above)",
        ])
    table(["Way", "lr", "Steps an epoch", "Seconds an epoch", "Rows read to within 1%", "Loss after 1 epoch", "After 3 epochs"], rows)


def scaling():
    X, y = make_line(1000, [0.003, 2.0], 5.0, noise=0.5, seed=3, offset=[2000.0, 0.0], scale=[500.0, 1.0])
    best = mse(X, y, *fit_closed_form(X, y))
    mean, std = fit_scaler(X)
    Xs = scale(X, mean, std)
    rows = []
    for name, features in [("Raw", X), ("Scaled", Xs)]:
        edge = max_stable_lr(features)
        fit = gradient_descent(features, y, lr=0.9 * edge, epochs=20_000)
        reached = epochs_to_reach(fit.losses, best * 1.01)
        lam = np.linalg.eigvalsh(2 / len(features) * with_bias(features).T @ with_bias(features))
        rows.append([
            name, f"{edge:.3g}", f"{lam[-1] / lam[0]:.3g}",
            reached if reached is not None else "not in 20,000", f"{fit.losses[-1]:.4f}",
        ])
    print(f"A price around 2,000 (spread 500) and a feature around 0 (spread 1). Best loss {best:.4f}.\n")
    table(["Features", "Edge lr", "Largest / smallest curvature", "Epochs to within 1% (at 0.9 of the edge)", "Loss after 20,000"], rows)


def conditioning():
    rows = []
    for eps in [1e-2, 1e-4, 1e-6, 1e-8]:
        X, y = make_collinear(1000, eps, seed=4)
        A = with_bias(X)
        errors = []
        for fit in (fit_closed_form, fit_lstsq):
            try:
                w, b = fit(X, y)
                errors.append(f"{np.max(np.abs(np.append(w, b) - [1, 1, 1])):.1e}")
            except np.linalg.LinAlgError as e:
                errors.append(f"refused: {e}")
        rows.append([f"{eps:.0e}", f"{np.linalg.cond(A):.1e}", f"{np.linalg.cond(A.T @ A):.1e}", *errors])
    print("x2 = x1 + eps * noise, y = x1 + x2 + 1 exactly: the right answer is w = [1, 1], b = 1.\n")
    table(["eps", "cond(A)", "cond(A.T A)", "Error, normal equations", "Error, lstsq"], rows)


def naive_softmax(z):
    e = np.exp(z)
    return e / e.sum()


def softmax_demo():
    rows = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for z in ([1.0, 2.0, 3.0], [1000.0, 1001.0, 1002.0], [-1000.0, -1001.0, -1002.0]):
            z = np.array(z)
            rows.append([str(z.tolist()), np.round(naive_softmax(z), 4).tolist(), np.round(softmax(z), 4).tolist()])
    table(["Logits", "exp(z) / sum", "exp(z - max) / sum"], rows)
    logits = np.array([2.0, 1.0, 0.1])
    rows = [[t, np.round(softmax(logits, temperature=t), 3).tolist()] for t in (0.25, 0.5, 1.0, 2.0, 4.0)]
    print("Chapter 40's temperature, on logits [2, 1, 0.1]:\n")
    table(["Temperature", "Probabilities"], rows)
    rows = []
    for p in (0.9, 0.5, 0.1, 0.01, 1e-6):
        logits = np.array([[np.log(p), np.log(1 - p)]])
        rows.append([p, f"{cross_entropy(logits, np.array([0])):.3f}"])
    print("Cross-entropy for one row, by the probability given to the true class:\n")
    table(["p(true class)", "Loss, -ln p"], rows)


EXPERIMENTS = {
    "rates": rates,
    "batches": batches,
    "scaling": scaling,
    "conditioning": conditioning,
    "softmax": softmax_demo,
}

if __name__ == "__main__":
    names = sys.argv[1:] or ["all"]
    for name in names:
        for key, run in EXPERIMENTS.items():
            if name in (key, "all"):
                print(f"## {key}\n")
                run()
        if name != "all" and name not in EXPERIMENTS:
            sys.exit(f"unknown experiment {name}: choose from {', '.join(EXPERIMENTS)} or all")
