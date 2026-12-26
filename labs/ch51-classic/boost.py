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
    raise NotImplementedError("fit_boosting: not written yet (Step 4)")


def predict_boosting(model, X, n_trees=None):
    """The mean plus learning_rate times the sum of the first n_trees trees' predictions (all of
    them when n_trees is None)."""
    raise NotImplementedError("predict_boosting: not written yet (Step 4)")
