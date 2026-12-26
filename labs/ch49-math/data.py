"""Synthetic data with a known answer (Chapter 49). Complete.

Real data never tells you the right weights. Data you make yourself does, so a fit that comes back
wrong is the code's fault, not the data's.
"""

import numpy as np


def make_line(n, w, b, noise=0.1, seed=0, offset=0.0, scale=1.0):
    """n rows of features and targets: y = X @ w + b + noise.

    Each feature is offset + scale * a draw from the bell curve with mean 0 and standard deviation 1
    (a standard normal), so offset and scale make the features sit far from 0 or spread wide, as real
    ones do (a price in thousands, an age in tens).
    Returns (X, y): X has shape (n, len(w)), y shape (n,).
    """
    rng = np.random.default_rng(seed)
    w = np.asarray(w, dtype=float)
    X = offset + np.asarray(scale, dtype=float) * rng.standard_normal((n, w.size))
    y = X @ w + b + noise * rng.standard_normal(n)
    return X, y


def make_collinear(n, eps, seed=0):
    """Two features that are almost the same column: x2 = x1 + eps * noise, and y = x1 + x2 + 1.

    The smaller eps is, the harder it is to tell the two weights apart, and the more digits the
    normal equations lose (the lab's conditioning experiment).
    """
    rng = np.random.default_rng(seed)
    x1 = rng.standard_normal(n)
    x2 = x1 + eps * rng.standard_normal(n)
    X = np.column_stack([x1, x2])
    y = x1 + x2 + 1.0
    return X, y


def make_blobs(n_per_class, centers, spread=1.0, seed=0):
    """Points around each center, labeled by which center they came from, shuffled.

    centers is a (k, d) array-like. Returns (X, y): X has shape (k * n_per_class, d), y holds the
    class numbers 0 to k - 1.
    """
    rng = np.random.default_rng(seed)
    centers = np.asarray(centers, dtype=float)
    k, d = centers.shape
    X = np.concatenate([c + spread * rng.standard_normal((n_per_class, d)) for c in centers])
    y = np.repeat(np.arange(k), n_per_class)
    order = rng.permutation(len(y))
    return X[order], y[order]
