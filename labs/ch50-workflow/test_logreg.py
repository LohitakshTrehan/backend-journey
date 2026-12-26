import math

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.linear_model import LogisticRegression

from logreg import LogReg, fit_logreg, log_loss, logreg_grad, predict_proba, sigmoid, sklearn_alpha


def numeric_grad(f, x, h=1e-6):
    x = np.array(x, dtype=float)
    g = np.zeros_like(x)
    for i in range(x.size):
        old = x[i]
        x[i] = old + h
        up = f(x)
        x[i] = old - h
        down = f(x)
        x[i] = old
        g[i] = (up - down) / (2 * h)
    return g


def blobs(n, seed):
    rng = np.random.default_rng(seed)
    y = (rng.random(n) < 0.3).astype(float)
    X = rng.standard_normal((n, 4)) * 0.5 + np.outer(y, [1.0, -0.5, 0.0, 0.3])
    return X, y


def test_sigmoid_never_overflows():
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        p = sigmoid(np.array([-1000.0, -2.0, 0.0, 2.0, 1000.0]))
    assert np.allclose(p, [0.0, 1 / (1 + math.e**2), 0.5, 1 / (1 + math.e**-2), 1.0]), f"got {p}"
    assert np.isclose(sigmoid(3.0), 1 / (1 + math.exp(-3))), "a plain number works too"


def test_log_loss_is_stable():
    y = np.array([1.0, 0.0, 1.0])
    z = np.array([2.0, -1.0, 0.0])
    p = 1 / (1 + np.exp(-z))
    expected = -np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))
    assert np.isclose(log_loss(y, z), expected)
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        assert np.isclose(log_loss(np.array([1.0]), np.array([-1000.0])), 1000.0), "confidently wrong costs 1000, not inf"
        assert np.isclose(log_loss(np.array([0.0]), np.array([-1000.0])), 0.0)
        assert np.isclose(log_loss(np.array([0.0]), np.array([1000.0])), 1000.0), "and the other way round"
        assert np.isclose(log_loss(np.array([1.0]), np.array([1000.0])), 0.0)


def test_gradient_matches_the_numeric_one_on_dense_and_sparse_rows():
    X, y = blobs(30, seed=1)
    rng = np.random.default_rng(2)
    w, b, lam = rng.standard_normal(4), 0.3, 0.05
    loss, dw, db = logreg_grad(X, y, w, b, lam)
    expected_loss = log_loss(y, X @ w + b) + lam * np.sum(w**2)
    assert np.isclose(loss, expected_loss), "the loss includes the penalty, lam * sum(w ** 2)"
    numeric = numeric_grad(lambda t: log_loss(y, X @ t[:-1] + t[-1]) + lam * np.sum(t[:-1] ** 2), np.append(w, b))
    assert np.allclose(np.append(dw, db), numeric, atol=1e-7), f"got {np.append(dw, db)}, numeric {numeric}"
    sparse = logreg_grad(csr_matrix(X), y, w, b, lam)
    assert np.isclose(sparse[0], loss) and np.allclose(sparse[1], dw) and np.isclose(sparse[2], db), (
        "a scipy.sparse matrix gives the same answer"
    )


def test_fit_matches_scikit_learn():
    X, y = blobs(400, seed=3)
    lam = 1e-3
    model = fit_logreg(X, y, lam=lam, lr=1.0, epochs=3000)
    assert isinstance(model, LogReg) and len(model.losses) == 3001
    assert np.isclose(model.losses[0], math.log(2)), "from zeros, every probability is 0.5"
    assert all(c <= a + 1e-12 for a, c in zip(model.losses, model.losses[1:])), "the loss never rises at this rate"
    theirs = LogisticRegression(alpha=sklearn_alpha(lam, len(y)), tol=1e-12, max_iter=10_000).fit(X, y)
    assert np.allclose(model.w, theirs.coef_[0], atol=1e-4) and abs(model.b - theirs.intercept_[0]) < 1e-4, (
        f"weights {model.w}, {model.b} should match scikit-learn's {theirs.coef_[0]}, {theirs.intercept_[0]}"
    )
    assert np.allclose(predict_proba(X, model), theirs.predict_proba(X)[:, 1], atol=1e-4)
    assert np.isclose(model.losses[-1], logreg_grad(X, y, model.w, model.b, lam)[0]), (
        "the last loss is the one after the final step, at the weights returned"
    )
    one = fit_logreg(X, y, lam=lam, lr=0.5, epochs=1)
    _, dw, db = logreg_grad(X, y, np.zeros(4), 0.0, lam)
    assert np.allclose(one.w, -0.5 * dw) and np.isclose(one.b, -0.5 * db), "one step of size lr from zeros"
    assert len(one.losses) == 2 and np.isclose(one.losses[1], logreg_grad(X, y, one.w, one.b, lam)[0]), (
        "losses[1] is the loss after the first step"
    )
    two = fit_logreg(X, y, lam=0.05, lr=0.5, epochs=2)
    _, dw, db = logreg_grad(X, y, one.w, one.b, 0.05)
    assert np.allclose(two.w, one.w - 0.5 * dw) and np.isclose(two.b, one.b - 0.5 * db), "each step uses the lam it's given"
