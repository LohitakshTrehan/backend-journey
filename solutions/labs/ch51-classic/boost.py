"""Gradient boosting from scratch (Chapter 51), on the tree from tree.py.

Start with the mean. Then, again and again, fit a small tree to what the model still gets wrong (the
residuals), and add a fraction of it. Each tree corrects the sum of the ones before it. For squared
error the residuals are the negative gradient of the loss, which gives the method its name.
"""

from typing import NamedTuple

import numpy as np

from tree import fit_tree, predict


class Boosted(NamedTuple):
    init: float  # the mean of the training targets
    learning_rate: float
    trees: list
    losses: list  # the training mean squared error before any tree, then after each


def fit_boosting(X, y, n_trees=100, learning_rate=0.1, max_depth=3, min_samples_leaf=1):
    """Fits n_trees regression trees in sequence.

    F starts as the mean of y everywhere, an array of floats even if y holds whole numbers. For each
    tree: fit_tree on (X, y - F) with max_depth and min_samples_leaf, then
    F += learning_rate * predict(tree, X). Record mean((y - F) ** 2) before the first tree and after
    each. Returns Boosted.
    """
    init = float(np.mean(y))
    F = np.full(len(y), init)
    trees, losses = [], [float(np.mean((y - F) ** 2))]
    for _ in range(n_trees):
        tree = fit_tree(X, y - F, max_depth=max_depth, min_samples_leaf=min_samples_leaf)
        F = F + learning_rate * predict(tree, X)
        trees.append(tree)
        losses.append(float(np.mean((y - F) ** 2)))
    return Boosted(init, learning_rate, trees, losses)


def predict_boosting(model, X, n_trees=None):
    """The mean plus learning_rate times the sum of the first n_trees trees' predictions (all of
    them when n_trees is None)."""
    out = np.full(len(X), model.init)
    for tree in model.trees[:n_trees]:
        out = out + model.learning_rate * predict(tree, X)
    return out
