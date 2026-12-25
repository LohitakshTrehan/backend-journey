"""Matrix factorization from scratch in NumPy, trained by stochastic gradient descent (Chapter 55).

Each user u gets a vector P[u] and each movie i a vector Q[i] and a bias b[i]; a movie's score for
a user is P[u] @ Q[i] + b[i]. Training uses BPR (Bayesian personalized ranking): for a movie i the
user rated and a movie j drawn at random, it pushes i's score above j's. That's a ranking loss: it
cares about the order of the movies for each user, which is what a recommendation shows.
"""

import dataclasses

import numpy as np


def sigmoid(x):
    """Chapter 50's logistic function, in a form that doesn't overflow. Complete."""
    return np.where(x >= 0, 1 / (1 + np.exp(-np.abs(x))), np.exp(-np.abs(x)) / (1 + np.exp(-np.abs(x))))


@dataclasses.dataclass
class MF:
    """The factors: P (n_users + 1, dim), Q (n_items + 1, dim) and b (n_items + 1,). Complete."""

    P: np.ndarray
    Q: np.ndarray
    b: np.ndarray

    @classmethod
    def start(cls, n_users, n_items, dim, seed=0):
        rng = np.random.default_rng(seed)
        return cls(rng.normal(0, 0.1, (n_users + 1, dim)), rng.normal(0, 0.1, (n_items + 1, dim)),
                   np.zeros(n_items + 1))

    def scores(self, user):
        """Every movie's score for one user: (n_items + 1,)."""
        return self.Q @ self.P[user] + self.b


def bpr_objective(mf, u, i, j, lam):
    """What BPR maximizes over a batch of triples, summed: for each triple, log sigmoid(x) with
    x = P[u] @ (Q[i] - Q[j]) + b[i] - b[j], minus lam / 2 times the squared size of the five
    things it touched (P[u], Q[i], Q[j], b[i], b[j]). Complete: the tests check bpr_step with it."""
    x = np.sum(mf.P[u] * (mf.Q[i] - mf.Q[j]), axis=1) + mf.b[i] - mf.b[j]
    reg = (np.sum(mf.P[u] ** 2, 1) + np.sum(mf.Q[i] ** 2, 1) + np.sum(mf.Q[j] ** 2, 1) + mf.b[i] ** 2 + mf.b[j] ** 2)
    return float(np.sum(np.log(sigmoid(x)) - lam / 2 * reg))


def bpr_step(mf, u, i, j, lr, lam):
    """One step of stochastic gradient ascent on bpr_objective for arrays u, i, j; returns the
    batch's mean log sigmoid(x), before the step.

    With g = sigmoid(-x), the derivative of log sigmoid(x), each triple's gradients are:
    P[u]: g * (Q[i] - Q[j]) - lam * P[u];  Q[i]: g * P[u] - lam * Q[i];  Q[j]: -g * P[u] - lam * Q[j];
    b[i]: g - lam * b[i];  b[j]: -g - lam * b[j].
    Compute them all from the values before the step, then add lr times each with np.add.at: a user
    or a movie can appear in several triples of one batch, and each adds its share.
    """
    pu, qi, qj = mf.P[u], mf.Q[i], mf.Q[j]
    x = np.sum(pu * (qi - qj), axis=1) + mf.b[i] - mf.b[j]
    g = sigmoid(-x)[:, None]
    dpu = g * (qi - qj) - lam * pu
    dqi = g * pu - lam * qi
    dqj = -g * pu - lam * qj
    dbi = g[:, 0] - lam * mf.b[i]
    dbj = -g[:, 0] - lam * mf.b[j]
    np.add.at(mf.P, u, lr * dpu)
    np.add.at(mf.Q, i, lr * dqi)
    np.add.at(mf.Q, j, lr * dqj)
    np.add.at(mf.b, i, lr * dbi)
    np.add.at(mf.b, j, lr * dbj)
    return float(np.mean(np.log(sigmoid(x))))


def fit_bpr(train, n_users, n_items, dim=32, epochs=30, lr=0.05, lam=0.01, batch_size=256, seed=0):
    """Trains MF.start(n_users, n_items, dim, seed) with bpr_step; returns (mf, history), the mean
    of each epoch's batch results.

    Use one rng = np.random.default_rng(seed). Each epoch, shuffle the training ratings with
    rng.permutation, cut them into batches of batch_size, and for each batch draw one negative movie
    per rating with rng.integers(1, n_items + 1): uniform over every movie, so now and then a movie
    the user did rate, which BPR tolerates.
    """
    mf = MF.start(n_users, n_items, dim, seed)
    rng = np.random.default_rng(seed)
    users, items = train.user, train.item
    history = []
    for _ in range(epochs):
        order = rng.permutation(len(users))
        results = []
        for start in range(0, len(order), batch_size):
            rows = order[start:start + batch_size]
            negatives = rng.integers(1, n_items + 1, len(rows))
            results.append(bpr_step(mf, users[rows], items[rows], negatives, lr, lam))
        history.append(float(np.mean(results)))
    return mf, history
