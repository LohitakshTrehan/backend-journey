"""Fitting a line two ways (Chapter 48): solve for the best weights directly, or walk downhill to them.

The model is y ≈ X @ w + b: one weight per feature, plus a bias. The loss is the mean squared error.
"""

from typing import NamedTuple

import numpy as np


def predict(X, w, b):
    """The model's guesses: X @ w + b, one per row."""
    return X @ w + b


def mse(X, y, w, b):
    """The mean squared error: the average of (guess - target) squared."""
    return float(np.mean((predict(X, w, b) - y) ** 2))


def mse_grad(X, y, w, b):
    """The gradient of mse with respect to w and b, worked out by hand.

    With r = X @ w + b - y (the residuals) and n rows: dw = (2 / n) * X.T @ r, and db = (2 / n) * the
    sum of r. Returns (dw, db): dw shaped like w, db a float.
    """
    n = len(y)
    r = predict(X, w, b) - y
    return (2.0 / n) * (X.T @ r), float((2.0 / n) * r.sum())


def with_bias(X):
    """X with a column of ones added on the right: the bias is the weight of a feature that's always 1."""
    return np.column_stack([X, np.ones(len(X))])


def fit_closed_form(X, y):
    """The least-squares weights in one step, from the normal equations.

    With A = with_bias(X), the best (w, b) solve (A.T @ A) theta = A.T @ y. Solve that system with
    np.linalg.solve (never invert the matrix), and split theta into w (all but the last) and b (the last).
    Returns (w, b), b a float.
    """
    A = with_bias(X)
    theta = np.linalg.solve(A.T @ A, A.T @ y)
    return theta[:-1], float(theta[-1])


def fit_lstsq(X, y):
    """The same weights from np.linalg.lstsq, which works on A itself instead of A.T @ A. Complete."""
    theta = np.linalg.lstsq(with_bias(X), y, rcond=None)[0]
    return theta[:-1], float(theta[-1])


def fit_scaler(X):
    """Each column's mean and standard deviation, from the rows given (the training rows only).

    Use the population standard deviation (np.std's default). A column that holds one value only
    (its max equals its min) gets a standard deviation of 1, so scaling it gives zeros, not a division
    by zero. Returns (mean, std), each an array with one value per column.
    """
    mean = X.mean(axis=0)
    std = X.std(axis=0)
    std = np.where(np.ptp(X, axis=0) == 0, 1.0, std)
    return mean, std


def scale(X, mean, std):
    """(X - mean) / std, column by column, with the statistics given: at serving time, the training ones."""
    return (X - mean) / std


def unscale(w, b, mean, std):
    """Turns weights learned on scaled features into weights for the raw ones.

    A model trained on (X - mean) / std predicts sum(w * (x - mean) / std) + b. Multiply it out:
    the raw weights are w / std, and the raw bias is b - sum(w * mean / std). Returns (w, b).
    """
    w_raw = w / std
    return w_raw, float(b - np.sum(w_raw * mean))


class Diverged(ArithmeticError):
    """Gradient descent's loss blew up: the learning rate is too high for this data. Complete."""

    def __init__(self, epoch, loss):
        super().__init__(f"diverged at epoch {epoch}: loss {loss:.3g}; lower the learning rate")
        self.epoch = epoch
        self.loss = loss


class Fit(NamedTuple):
    w: np.ndarray
    b: float
    losses: list  # losses[0] before training, losses[e] after epoch e, on all the rows


def batches(n, batch_size, rng):
    """The row numbers of one epoch's batches.

    batch_size None (or n or more) means one batch of every row, in order, drawing nothing from rng:
    batch gradient descent. Otherwise shuffle once with rng.permutation(n) and cut the shuffled order
    into consecutive slices of batch_size; the last may be shorter. Every row appears exactly once.
    Returns a list of integer arrays.
    """
    if batch_size is None or batch_size >= n:
        return [np.arange(n)]
    order = rng.permutation(n)
    return [order[start:start + batch_size] for start in range(0, n, batch_size)]


def gradient_descent(X, y, lr, epochs, batch_size=None, seed=0):
    """Fits (w, b) by gradient descent from w = zeros and b = 0.

    Make one rng = np.random.default_rng(seed) for the whole run. Each epoch, for each batch from
    batches(n, batch_size, rng), take one step: w -= lr * dw and b -= lr * db, with mse_grad on that
    batch's rows. losses starts with mse on all the rows at w = 0, b = 0; after each epoch, counting
    from 1, append mse on all the rows. If that loss isn't finite, or is more than a million times
    losses[0], raise Diverged(epoch, loss). Returns Fit(w, b, losses).
    """
    n, d = X.shape
    w = np.zeros(d)
    b = 0.0
    rng = np.random.default_rng(seed)
    losses = [mse(X, y, w, b)]
    with np.errstate(over="ignore", invalid="ignore"):
        for epoch in range(1, epochs + 1):
            for rows in batches(n, batch_size, rng):
                dw, db = mse_grad(X[rows], y[rows], w, b)
                w = w - lr * dw
                b = b - lr * db
            loss = mse(X, y, w, b)
            losses.append(loss)
            if not np.isfinite(loss) or loss > 1e6 * losses[0]:
                raise Diverged(epoch, loss)
    return Fit(w, float(b), losses)


def max_stable_lr(X):
    """The learning rate above which batch gradient descent on mse diverges, for these features.

    The loss's curvature is the matrix H = (2 / n) * A.T @ A, with A = with_bias(X). Each step
    multiplies the error along H's eigenvector of eigenvalue lam by (1 - lr * lam), so every
    direction shrinks only while lr < 2 / lam for the largest lam. Return 2 / that largest eigenvalue
    (np.linalg.eigvalsh returns them in ascending order).
    """
    A = with_bias(X)
    H = (2.0 / len(X)) * (A.T @ A)
    return float(2.0 / np.linalg.eigvalsh(H)[-1])
