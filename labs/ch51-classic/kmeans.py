"""k-means from scratch (Chapter 51): grouping rows without labels.

Pick k centers. Assign each row to its nearest center. Move each center to the mean of its rows.
Repeat until no row changes its center. The result depends on the start, so start well (k-means++)
and try several starts, keeping the one with the lowest inertia: the total squared distance from
each row to its center.
"""

from typing import NamedTuple

import numpy as np


class Clustering(NamedTuple):
    centers: np.ndarray  # (k, d)
    labels: np.ndarray  # each row's center
    inertia: float
    iterations: int


def squared_distances(X, centers):
    """An (n, k) array: the squared distance from each row to each center. Complete."""
    return ((X[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)


def kmeans_plus_plus(X, k, rng):
    """k starting centers, spread out, chosen from the rows.

    The first is X[rng.integers(len(X))]. Each next one is a row drawn with
    rng.choice(len(X), p=d2 / d2.sum()), where d2 is each row's squared distance to its nearest
    center chosen so far: far rows are likely, rows already at a center never are. Returns a
    (k, d) array, a copy of those rows. With fewer distinct rows than k, every distance reaches 0
    and rng.choice raises ValueError: pick a smaller k.
    """
    raise NotImplementedError("kmeans_plus_plus: not written yet (Step 5)")


def assign(X, centers):
    """Each row's nearest center: an array of n center numbers. A tie goes to the lower number."""
    raise NotImplementedError("assign: not written yet (Step 5)")


def lloyd(X, centers, max_iter=300):
    """Runs k-means from these centers (Lloyd's algorithm).

    Work on a copy of centers, as floats: the caller's array must not change, and a mean must not be
    cut to a whole number. Each iteration: assign every row, then move each center to the mean of
    its rows; a center with no rows stays where it is. Stop after the first iteration whose
    assignment is the same as the previous one's, or after max_iter. Returns Clustering with the
    final centers, the assignment to them, its inertia, and the number of iterations run.
    """
    raise NotImplementedError("lloyd: not written yet (Step 5)")


def inertia(X, centers, labels):
    """The sum of each row's squared distance to its own center. Complete."""
    return float(((X - centers[labels]) ** 2).sum())


def kmeans(X, k, seed=0, n_init=10):
    """The best of n_init runs, each from its own k-means++ start, by inertia. Complete."""
    rng = np.random.default_rng(seed)
    runs = [lloyd(X, kmeans_plus_plus(X, k, rng)) for _ in range(n_init)]
    return min(runs, key=lambda run: run.inertia)
