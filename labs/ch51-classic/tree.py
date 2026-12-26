"""A decision tree from scratch (Chapter 51).

A tree asks one yes-or-no question at each node, "is feature f at most t?", and sends the row left or
right, until it reaches a leaf that holds a prediction: the mean target of the training rows that
landed there (regression), or their share of each class (classification). Training chooses each
question greedily: the one that makes the two sides most uniform.
"""

from dataclasses import dataclass
from typing import NamedTuple

import numpy as np


@dataclass
class Node:
    """One node. A leaf has left and right of None. value is the mean target (a float) for
    regression, or an array of class shares for classification. n counts its training rows."""

    value: object
    n: int
    feature: int = -1
    threshold: float = 0.0
    left: "Node | None" = None
    right: "Node | None" = None

    @property
    def is_leaf(self):
        return self.left is None


class Split(NamedTuple):
    feature: int
    threshold: float
    gain: float


def gini(counts):
    """Gini impurity from class counts: 1 - sum of each class's share squared. 0 for a node of one
    class; 0.5 for two classes in equal shares. 0 for no rows."""
    raise NotImplementedError("gini: not written yet (Step 2)")


def best_split(X, y, min_samples_leaf=1, n_classes=None):
    """The best question for these rows, as a Split, or None when no question is allowed.

    For each feature, sort the rows by it, and consider splitting between every two neighbors whose
    values differ, with at least min_samples_leaf rows on each side. The threshold is the midpoint,
    computed as a / 2 + b / 2, which can't overflow; rows with the feature at most the threshold go
    left. Two floats can be so close that their midpoint rounds to the larger one, b, which would send
    b left too: then use a as the threshold.

    The gain is how much the split lowers the node's impurity, summed over rows:
    - regression (n_classes None): the squared error. With s and n each side's sum of y and row
      count, the gain is s_left ** 2 / n_left + s_right ** 2 / n_right - s ** 2 / n. Make y floats
      first: with whole numbers, such as prices in cents, a squared sum can overflow 64 bits, and
      NumPy gives a wrong number without an error.
    - classification (n_classes classes, y holding 0 to n_classes - 1): n * gini(node) minus
      n_left * gini(left) and n_right * gini(right).

    Pick the largest gain. On a tie, keep the lower feature, then the lower threshold: replace the
    best only when a gain is strictly larger. Return None when no split has a gain above 0.
    Running sums (np.cumsum) make each feature one pass after its sort.
    """
    raise NotImplementedError("best_split: not written yet (Step 2)")


def leaf_value(y, n_classes):
    """The mean of y for regression, or each class's share for classification. Complete."""
    if n_classes is None:
        return float(np.mean(y))
    return np.bincount(y, minlength=n_classes) / len(y)


def fit_tree(X, y, max_depth=None, min_samples_leaf=1, n_classes=None, depth=0):
    """Grows a tree from these rows and returns its root Node.

    Stop, and make a leaf, when depth has reached max_depth (None means no limit), when every row
    has exactly the same target (5.0 and 5.00001 differ), or when best_split finds nothing.
    (Rounding can give a split of equal targets a tiny gain, such as 3e-14, so check the targets
    themselves.) Otherwise split, and grow each side with depth + 1. Every node, leaf or not,
    records leaf_value of its rows and their count.
    """
    raise NotImplementedError("fit_tree: not written yet (Step 3)")


def predict(node, X):
    """Each row's leaf value: an array of n floats for regression, or an (n, n_classes) array of
    class shares for classification. A row goes left when X[row, feature] <= threshold."""
    raise NotImplementedError("predict: not written yet (Step 3)")


def depth_of(node):
    """The number of questions on the longest path from the root to a leaf. Complete."""
    return 0 if node.is_leaf else 1 + max(depth_of(node.left), depth_of(node.right))


def leaves(node):
    """Every leaf, left to right. Complete."""
    return [node] if node.is_leaf else leaves(node.left) + leaves(node.right)
