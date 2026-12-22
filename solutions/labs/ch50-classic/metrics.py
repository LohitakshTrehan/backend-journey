"""Measuring a regression (Chapter 50). y and pred are arrays of the same length."""

import numpy as np


def rmse(y, pred):
    """The root mean squared error: the square root of the mean of (pred - y) ** 2, in the target's
    own units. Big misses count more."""
    return float(np.sqrt(np.mean((np.asarray(pred) - np.asarray(y)) ** 2)))


def mae(y, pred):
    """The mean absolute error: the mean of |pred - y|. Every miss counts by its size."""
    return float(np.mean(np.abs(np.asarray(pred) - np.asarray(y))))


def r2(y, pred):
    """R squared: 1 - (the squared error) / (the squared error of always predicting the mean of y).
    1 is perfect, 0 is no better than the mean, and it's negative when worse."""
    y = np.asarray(y)
    return float(1.0 - np.sum((np.asarray(pred) - y) ** 2) / np.sum((y - y.mean()) ** 2))
