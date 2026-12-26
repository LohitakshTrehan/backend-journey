import math

import numpy as np
import pytest

from data import make_blobs
from grad import numeric_grad, relative_error
from softmax import (
    accuracy,
    cross_entropy,
    cross_entropy_grad,
    fit_softmax,
    log_softmax,
    logsumexp,
    softmax,
    softmax_loss_grad,
)


def test_logsumexp_never_overflows():
    assert np.isclose(logsumexp(np.array([1.0, 2.0, 3.0])), math.log(math.e + math.e**2 + math.e**3))
    assert np.isclose(logsumexp(np.array([1000.0, 1000.0])), 1000 + math.log(2)), (
        "exp(1000) is inf: subtract the largest value first"
    )
    assert np.isclose(logsumexp(np.array([-1000.0, -1000.0])), -1000 + math.log(2)), (
        "and exp(-1000) is 0, whose log is -inf: subtracting the largest fixes that too"
    )
    rows = np.array([[0.0, 0.0], [1000.0, 1001.0], [0.0, -np.inf]])
    out = logsumexp(rows)
    assert out.shape == (3,), "one value per row, along the last axis"
    assert np.allclose(out, [math.log(2), 1001 + math.log(1 + math.e**-1), 0.0]), f"got {out}"
    assert logsumexp(rows, keepdims=True).shape == (3, 1), "keepdims keeps the axis, length 1"
    cols = logsumexp(np.array([[0.0, 5.0], [0.0, 5.0]]), axis=0)
    assert np.allclose(cols, [math.log(2), 5 + math.log(2)]), "axis=0 works down the columns"
    one = logsumexp(np.array([[0.0, 0.0]]))
    assert one.shape == (1,), f"a batch of one row gives one value, shape (1,), not {one.shape}: drop only the summed axis"


def test_softmax_matches_chapter_40_on_whole_rows():
    assert np.allclose(softmax(np.array([1.0, 2.0, 3.0])), [0.09003, 0.24473, 0.66524], atol=1e-5)
    assert np.allclose(softmax(np.array([1000.0, 1001.0])), [0.26894, 0.73106], atol=1e-5), "huge logits"
    assert np.allclose(softmax(np.array([1.0, 2.0]), temperature=0.5), [0.11920, 0.88080], atol=1e-5), (
        "temperature 0.5 divides the logits by 0.5"
    )
    assert np.allclose(softmax(np.array([1000.0, 0.0]), temperature=1000.0), [0.73106, 0.26894], atol=1e-5), (
        "divide the logits by the temperature before the softmax: afterwards, a probability that rounded to 0 stays 0"
    )
    logits = np.array([2.0, 1.0])
    softmax(logits, temperature=0.5)
    assert np.array_equal(logits, [2.0, 1.0]), "the caller's logits must come back unchanged"
    assert np.allclose(softmax(np.array([0.0, -np.inf, 0.0])), [0.5, 0.0, 0.5]), "-inf gets probability 0"
    rows = np.array([[1.0, 2.0, 3.0], [5.0, 5.0, 5.0], [-1e4, 0.0, 1e4]])
    p = softmax(rows)
    assert p.shape == (3, 3) and np.allclose(p.sum(axis=1), 1), "each row sums to 1 on its own"
    assert np.allclose(p[1], 1 / 3) and np.allclose(p[2], [0, 0, 1]), f"rows are independent; got\n{p}"
    with pytest.raises(ValueError):
        softmax(np.array([1.0, 2.0]), temperature=0)
    with pytest.raises(ValueError):
        softmax(np.array([1.0, 2.0]), temperature=-1)
    assert np.allclose(softmax([1, 2]), [0.26894, 0.73106], atol=1e-5), "a list of ints works too"
    cols = softmax(np.array([[1.0, 0.0], [3.0, 0.0]]), axis=0)
    assert np.allclose(cols, [[0.11920, 0.5], [0.88080, 0.5]], atol=1e-5), "axis=0 normalizes each column"


def test_log_softmax_is_exact_where_softmax_rounds_to_zero():
    out = log_softmax(np.array([0.0, -1000.0]))
    assert np.isfinite(out).all(), f"log(softmax) would give -inf here; z - logsumexp(z) gives {out}"
    assert np.allclose(out, [0.0, -1000.0])
    rows = log_softmax(np.array([[1.0, 2.0], [3.0, 3.0]]))
    assert np.allclose(rows, np.log([[0.26894142, 0.73105858], [0.5, 0.5]])), "row by row"
    cols = log_softmax(np.array([[1.0, 0.0], [3.0, 0.0]]), axis=0)
    assert np.allclose(cols, np.log([[0.11920292, 0.5], [0.88079708, 0.5]])), "axis=0 works down the columns"


def test_cross_entropy_is_the_surprise_at_the_true_class():
    k = 5
    assert np.isclose(cross_entropy(np.zeros((4, k)), np.array([0, 1, 2, 3])), math.log(k)), (
        "a model that knows nothing gives each class 1/k: a loss of log(k)"
    )
    logits = np.array([[2.0, 1.0, 0.1], [0.5, 2.5, 0.3]])
    expected = -(math.log(softmax(logits[0])[0]) + math.log(softmax(logits[1])[2])) / 2
    assert np.isclose(cross_entropy(logits, np.array([0, 2])), expected), "the mean of -log p(true class)"
    worst = cross_entropy(np.array([[1000.0, 0.0]]), np.array([1]))
    assert np.isclose(worst, 1000.0), f"a confident wrong answer costs 1000, not inf or nan; got {worst}"
    masked = cross_entropy(np.array([[0.0, -np.inf, 1.0]]), np.array([0]))
    assert np.isclose(masked, math.log(1 + math.e)), (
        f"a class switched off with -inf must not make the loss nan (got {masked}): pick the true class's "
        "log_softmax with logp[np.arange(n), labels] instead of multiplying by a one-hot row (0 * -inf is nan)"
    )


def test_cross_entropy_grad_matches_the_numeric_one():
    rng = np.random.default_rng(13)
    logits = rng.standard_normal((6, 4)) * 3
    labels = rng.integers(0, 4, size=6)
    before = logits.copy()
    g = cross_entropy_grad(logits, labels)
    assert np.array_equal(logits, before), "the caller's logits must come back unchanged"
    numeric = numeric_grad(lambda z: cross_entropy(z, labels), logits)
    assert g.shape == logits.shape
    assert relative_error(g, numeric) < 1e-6, f"(softmax - one_hot) / n; got\n{g}\nnumeric\n{numeric}"
    assert np.allclose(g.sum(axis=1), 0), "each row's gradient sums to 0: probability moves, it isn't made"


def test_softmax_loss_grad_follows_the_chain_rule():
    rng = np.random.default_rng(14)
    X = rng.standard_normal((8, 3))
    y = rng.integers(0, 4, size=8)
    W = rng.standard_normal((3, 4))
    b = rng.standard_normal(4)
    loss, dW, db = softmax_loss_grad(X, y, W, b)
    assert np.isclose(loss, cross_entropy(X @ W + b, y))
    assert dW.shape == (3, 4) and db.shape == (4,)
    assert relative_error(dW, numeric_grad(lambda m: cross_entropy(X @ m + b, y), W)) < 1e-6, "dW = X.T @ G"
    assert relative_error(db, numeric_grad(lambda v: cross_entropy(X @ W + v, y), b)) < 1e-6, "db = G summed over rows"


def test_fit_softmax_separates_three_clusters():
    X, y = make_blobs(100, [[0, 3], [3, -2], [-3, -2]], spread=1.0, seed=15)
    W, b, losses = fit_softmax(X, y, k=3)
    assert len(losses) == 201, "the defaults are lr=0.5 and epochs=200; " "one loss before each step, and one after the last"
    assert np.isclose(losses[0], math.log(3)), "from zeros, every class gets 1/3"
    assert all(a > c for a, c in zip(losses, losses[1:])), "the loss falls every step"
    assert accuracy(X, y, W, b) >= 0.95, f"accuracy {accuracy(X, y, W, b):.2f}"
    # The same training, written out, for the defaults, and then for four classes, of which no row is the last.
    for k, lr, epochs, (W, b, losses) in [(3, 0.5, 200, (W, b, losses)), (4, 0.1, 5, fit_softmax(X, y, 4, lr=0.1, epochs=5))]:
        assert W.shape == (2, k) and len(losses) == epochs + 1, f"k={k}, lr={lr}, epochs={epochs}: use all three"
        G, c = np.zeros((2, k)), np.zeros(k)
        for _ in range(epochs):
            P = np.exp(X @ G + c - logsumexp(X @ G + c, keepdims=True))
            P[np.arange(len(y)), y] -= 1
            G, c = G - lr * X.T @ P / len(y), c - lr * P.sum(axis=0) / len(y)
        assert np.allclose(W, G, atol=1e-10) and np.allclose(b, c, atol=1e-10), (
            f"k={k}, lr={lr}, epochs={epochs}: one step per epoch with softmax_loss_grad on all the rows, from zeros"
        )
