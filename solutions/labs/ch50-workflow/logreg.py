"""Logistic regression from scratch (Chapter 50): Chapter 49's gradient descent, with two classes.

The model scores each message, z = X @ w + b, and turns the score into a probability of spam with
the sigmoid. Training lowers the log loss, Chapter 49's cross-entropy for two classes, plus an L2
penalty, lam * sum(w ** 2), that keeps the weights small so the model can't lean on a rare word.
"""

from typing import NamedTuple

import numpy as np


def sigmoid(z):
    """1 / (1 + exp(-z)), without overflow: exp(1000) is inf.

    For z >= 0 use 1 / (1 + exp(-z)); for z < 0 use exp(z) / (1 + exp(z)), so the exponent is never
    positive. Works on arrays (np.where evaluates both branches: compute exp(-abs(z)) once).
    """
    z = np.asarray(z, dtype=float)
    e = np.exp(-np.abs(z))
    return np.where(z >= 0, 1 / (1 + e), e / (1 + e))


def log_loss(y, z):
    """The mean log loss for labels y (0 or 1) and scores z: -(y log p + (1 - y) log(1 - p)), with
    p = sigmoid(z). Computed from z as logaddexp(0, z) - y * z, which stays finite for any z."""
    return float(np.mean(np.logaddexp(0, z) - y * z))


def logreg_grad(X, y, w, b, lam):
    """The penalized loss and its gradients: log_loss(y, X @ w + b) + lam * sum(w ** 2).

    With p = sigmoid(X @ w + b) and n rows: dw = X.T @ (p - y) / n + 2 * lam * w, and
    db = mean(p - y). The bias isn't penalized. X may be a NumPy array or a scipy.sparse matrix:
    X @ w and X.T @ v work on both. Returns (loss, dw, db).
    """
    z = X @ w + b
    g = sigmoid(z) - y
    loss = log_loss(y, z) + lam * float(w @ w)
    return loss, X.T @ g / len(y) + 2 * lam * w, float(np.mean(g))


class LogReg(NamedTuple):
    w: np.ndarray
    b: float
    losses: list  # losses[0] before training, losses[e] after epoch e


def fit_logreg(X, y, lam=1e-4, lr=4.0, epochs=4000):
    """Batch gradient descent from w = zeros and b = 0: each epoch, one step with logreg_grad on all
    the rows. Records the penalized loss before training and after each epoch. Returns LogReg."""
    w = np.zeros(X.shape[1])
    b = 0.0
    losses = []
    for _ in range(epochs):
        loss, dw, db = logreg_grad(X, y, w, b, lam)
        losses.append(loss)
        w = w - lr * dw
        b = b - lr * db
    losses.append(logreg_grad(X, y, w, b, lam)[0])
    return LogReg(w, float(b), losses)


def predict_proba(X, model):
    """The probability of spam for each row. Complete."""
    return sigmoid(X @ model.w + model.b)


def sklearn_alpha(lam, n):
    """scikit-learn 1.10's LogisticRegression minimizes mean(log losses) + alpha * sum(w ** 2) / (2 * n),
    for n rows (its old C is 1 / alpha). Ours, mean(log losses) + lam * sum(w ** 2), is the same when
    alpha = 2 * lam * n. Complete."""
    return 2.0 * lam * n
