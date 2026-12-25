"""Measuring a regression (Chapter 51). y and pred are arrays of the same length."""

import numpy as np


def rmse(y, pred):
    """The root mean squared error: the square root of the mean of (pred - y) ** 2, in the target's
    own units. Big misses count more."""
    raise NotImplementedError("rmse: not written yet (Step 1)")


def mae(y, pred):
    """The mean absolute error: the mean of |pred - y|. Every miss counts by its size."""
    raise NotImplementedError("mae: not written yet (Step 1)")


def r2(y, pred):
    """R squared: 1 - (the squared error) / (the squared error of always predicting the mean of y).
    1 is perfect, 0 is no better than the mean, and it's negative when worse."""
    raise NotImplementedError("r2: not written yet (Step 1)")
