import numpy as np
import pytest

from data import make_line
from grad import numeric_grad, relative_error
from linreg import (
    Diverged,
    batches,
    fit_closed_form,
    fit_lstsq,
    fit_scaler,
    gradient_descent,
    max_stable_lr,
    mse,
    mse_grad,
    scale,
    unscale,
    with_bias,
)

W_TRUE = np.array([2.0, -3.0, 0.5])
B_TRUE = 4.0


# An independent gradient descent, written from the contract in linreg.py's docstrings, to check the
# exact path your version takes: the same shuffles, the same batches, the same steps.
def path(X, y, lr, epochs, batch_size, seed):
    n, d = X.shape
    w, b = np.zeros(d), 0.0
    rng = np.random.default_rng(seed)
    for _ in range(epochs):
        order = np.arange(n) if batch_size is None or batch_size >= n else rng.permutation(n)
        step = n if batch_size is None else batch_size
        for start in range(0, n, step):
            rows = order[start:start + step]
            r = X[rows] @ w + b - y[rows]
            w = w - lr * 2 * X[rows].T @ r / len(rows)
            b = b - lr * 2 * r.sum() / len(rows)
    return w, b


def test_mse_grad_by_hand():
    X = np.array([[1.0, 2.0], [3.0, -1.0], [0.0, 1.0]])
    y = np.array([1.0, 0.0, 2.0])
    w = np.array([0.5, -1.0])
    dw, db = mse_grad(X, y, w, 1.0)
    # residuals: 0.5 - 2 + 1 - 1 = -1.5, 1.5 + 1 + 1 - 0 = 3.5, -1 + 1 - 2 = -2
    assert np.allclose(dw, [2 / 3 * (-1.5 + 10.5), 2 / 3 * (-3 - 3.5 - 2)]), f"dw = (2/n) X.T @ r; got {dw}"
    assert np.isclose(db, 2 / 3 * (-1.5 + 3.5 - 2)), f"db = (2/n) sum(r); got {db}"

    X, y = make_line(40, W_TRUE, B_TRUE, noise=1.0, seed=1)
    w, b = np.array([0.3, 0.1, -0.7]), -0.4
    dw, db = mse_grad(X, y, w, b)
    theta = np.append(w, b)
    numeric = numeric_grad(lambda t: mse(X, y, t[:-1], t[-1]), theta)
    assert relative_error(np.append(dw, db), numeric) < 1e-6, (
        f"your gradient {np.append(dw, db)} disagrees with the numeric one {numeric}"
    )


def test_closed_form_recovers_the_weights_the_data_was_made_with(monkeypatch):
    X, y = make_line(500, W_TRUE, B_TRUE, noise=0.01, seed=2)

    def refused(*args, **kwargs):
        raise AssertionError("solve the normal equations with np.linalg.solve: not inv, pinv, lstsq or matrix_power")

    systems, real_solve = [], np.linalg.solve

    def recording_solve(a, b):
        systems.append((np.asarray(a, dtype=float), np.asarray(b, dtype=float)))
        return real_solve(a, b)

    with monkeypatch.context() as m:
        for name in ("inv", "pinv", "lstsq", "matrix_power"):
            m.setattr(np.linalg, name, refused)
        m.setattr(np.linalg, "solve", recording_solve)
        w, b = fit_closed_form(X, y)
    A = with_bias(X)
    G, r = A.T @ A, A.T @ y

    def is_normal_equations(a, rhs):
        # A.T @ A and A.T @ y themselves, or both divided by the number of rows: the same equations
        return a.shape == G.shape and any(
            np.allclose(a * k, G, rtol=0, atol=1e-13 * np.abs(G).max())
            and np.allclose(np.ravel(rhs) * k, r, rtol=0, atol=1e-13 * np.abs(r).max()) for k in (1, len(A)))

    assert any(is_normal_equations(a, rhs) for a, rhs in systems), (
        "solve the normal equations themselves, np.linalg.solve(A.T @ A, A.T @ y) with A = with_bias(X): "
        "not a QR or SVD route, and no ridge added for stability. The conditioning experiment measures "
        "the digits these equations lose"
    )
    assert np.allclose(w, W_TRUE, atol=0.01) and abs(b - B_TRUE) < 0.01, (
        f"expected about {W_TRUE} and {B_TRUE}, got {w} and {b}: is the column of ones there?"
    )
    assert isinstance(b, float), "b is a plain float"
    w2, b2 = fit_lstsq(X, y)
    assert np.allclose(w, w2, atol=1e-9) and abs(b - b2) < 1e-9, "the normal equations and lstsq agree here"


def test_scaler_uses_the_statistics_it_is_given():
    rng = np.random.default_rng(3)
    X = np.column_stack([
        1000 + 50 * rng.standard_normal(200), rng.standard_normal(200), np.full(200, 0.1),
        5 + 1e-9 * rng.standard_normal(200), np.full(200, 2000.3),
        1e-12 * rng.standard_normal(200), 1.8e18 + 1e6 * rng.standard_normal(200), np.r_[0.0, np.ones(198), 0.0],
    ])
    mean, std = fit_scaler(X)
    Xs = scale(X, mean, std)
    assert np.allclose(Xs[:, :2].mean(axis=0), 0) and np.allclose(Xs[:, :2].std(axis=0), 1), (
        "scaled columns have mean 0 and standard deviation 1"
    )
    assert np.allclose(std[:2], X[:, :2].std(axis=0)), "the population standard deviation, np.std's default"
    assert std[2] == 1.0 and np.allclose(Xs[:, 2], 0, atol=1e-12), (
        f"a column of one value gets std 1 and scales to zeros, got std {std[2]!r}: "
        "its computed std down a column is about 7e-17, not exactly 0, so test max == min instead"
    )
    assert np.isclose(std[3], X[:, 3].std(), rtol=1e-6, atol=0), (
        f"a column that varies, however little, keeps its own std ({X[:, 3].std():.2e}), got {std[3]!r}: "
        "only a column of one value (max == min) gets 1"
    )
    assert std[4] == 1.0 and np.allclose(Xs[:, 4], 0, atol=1e-9), (
        f"a column of 200 copies of 2000.3 gets std 1 too, got {std[4]!r}: its computed std is about 7e-12 "
        "(and 4.5e-13 for the same values as a 1-D array), so no small threshold is safe; test max == min"
    )
    for i, what in [(5, "in tiny units"), (6, "of timestamps in nanoseconds"), (7, "whose first and last rows match")]:
        assert np.isclose(std[i], X[:, i].std(), rtol=1e-3, atol=0), (
            f"a column {what} varies too, so it keeps its own std ({X[:, i].std():.3g}), got {std[i]!r}"
        )
    later = np.array([[1050.0, 2.0, 0.1, 5.0, 2000.3, 0.0, 1.8e18, 1.0]])
    assert np.allclose(scale(later, mean, std), (later - mean) / std), "new rows use the training statistics"


def test_unscale_turns_scaled_weights_back_into_raw_ones():
    X, y = make_line(300, W_TRUE, B_TRUE, noise=0.5, seed=4, offset=[50.0, -20.0, 5.0], scale=[10.0, 3.0, 0.2])
    mean, std = fit_scaler(X)
    w_s, b_s = fit_closed_form(scale(X, mean, std), y)
    before = w_s.copy()
    w, b = unscale(w_s, b_s, mean, std)
    assert np.array_equal(w_s, before), "unscale returns new weights: the scaled ones must come back unchanged"
    w_raw, b_raw = fit_closed_form(X, y)
    assert np.allclose(w, w_raw) and np.isclose(b, b_raw), (
        f"unscaled {w}, {b} should equal the raw fit {w_raw}, {b_raw}"
    )


def test_batches_cover_every_row_once_per_epoch():
    rng = np.random.default_rng(5)
    first = batches(10, 4, rng)
    assert [len(rows) for rows in first] == [4, 4, 2], "slices of 4, then what's left"
    assert sorted(np.concatenate(first).tolist()) == list(range(10)), "every row exactly once"
    second = batches(10, 4, rng)
    assert not np.array_equal(np.concatenate(first), np.concatenate(second)), "each epoch shuffles again"
    expected = np.random.default_rng(5).permutation(10)
    assert np.array_equal(np.concatenate(first), expected), "one rng.permutation(n), cut into slices"

    rng = np.random.default_rng(6)
    full = batches(7, None, rng)
    assert len(full) == 1 and np.array_equal(full[0], np.arange(7)), "None means one batch of every row, in order"
    assert len(batches(7, 7, rng)) == 1 and len(batches(7, 50, rng)) == 1, "so does a batch of n or more"
    assert rng.random() == np.random.default_rng(6).random(), "full batches draw nothing from rng"


def test_batch_gradient_descent_walks_to_the_best_weights():
    X, y = make_line(200, W_TRUE, B_TRUE, noise=0.3, seed=7)
    fit = gradient_descent(X, y, lr=0.1, epochs=300)
    w, b = fit_closed_form(X, y)
    assert np.allclose(fit.w, w, atol=1e-6) and abs(fit.b - b) < 1e-6, (
        f"after 300 epochs, expected {w}, {b}; got {fit.w}, {fit.b}"
    )
    assert len(fit.losses) == 301, "losses[0] before training, then one per epoch"
    assert np.isclose(fit.losses[0], np.mean(y**2)), "losses[0] is the loss at w = 0, b = 0"
    assert all(c <= a + 1e-12 for a, c in zip(fit.losses, fit.losses[1:])), "at a small rate, the loss never rises"
    assert isinstance(fit.b, float), "b is a plain float"


@pytest.mark.parametrize("batch_size", [32, 1, 5])
def test_mini_batch_and_stochastic_take_exactly_the_specified_steps(batch_size):
    X, y = make_line(64, W_TRUE, B_TRUE, noise=0.3, seed=8)
    fit = gradient_descent(X, y, lr=0.01, epochs=3, batch_size=batch_size, seed=11)
    w, b = path(X, y, 0.01, 3, batch_size, 11)
    assert np.allclose(fit.w, w, rtol=0, atol=1e-12) and abs(fit.b - b) < 1e-12, (
        f"batch_size {batch_size}: expected {w}, {b}, got {fit.w}, {fit.b}. One rng for the run, "
        "batches(n, batch_size, rng) each epoch, one step per batch with that batch's mean gradient"
    )
    assert len(fit.losses) == 4 and np.isclose(fit.losses[-1], np.mean((X @ w + b - y) ** 2)), (
        "each epoch's loss is measured on all the rows, not the last batch's"
    )
    w0, _ = path(X, y, 0.01, 3, batch_size, 0)
    assert np.allclose(gradient_descent(X, y, lr=0.01, epochs=3, batch_size=batch_size).w, w0, rtol=0, atol=1e-12), (
        "seed defaults to 0"
    )


def test_noisy_steps_still_get_close():
    X, y = make_line(1000, W_TRUE, B_TRUE, noise=0.5, seed=9)
    best = mse(X, y, *fit_closed_form(X, y))
    for batch_size, lr in [(32, 0.05), (1, 0.002)]:
        fit = gradient_descent(X, y, lr=lr, epochs=10, batch_size=batch_size, seed=1)
        assert fit.losses[-1] < best * 1.02, (
            f"batch_size {batch_size}: loss {fit.losses[-1]:.4f} should be within 2% of the best, {best:.4f}"
        )


def test_too_high_a_rate_raises_diverged():
    X, y = make_line(100, W_TRUE, B_TRUE, noise=0.3, seed=10)
    with pytest.raises(Diverged) as caught:
        gradient_descent(X, y, lr=5.0, epochs=1000)
    assert 1 <= caught.value.epoch <= 20, f"it should blow up within a few epochs, not at {caught.value.epoch}"
    assert caught.value.loss > 1e6 * np.mean(y**2) or not np.isfinite(caught.value.loss)
    X, y = make_line(1000, W_TRUE, B_TRUE, noise=0.3, seed=10)
    try:  # 1,000 one-row steps overflow within the first epoch, and the loss is nan
        fit = gradient_descent(X, y, lr=5.0, epochs=2, batch_size=1)
    except Diverged as e:
        assert e.epoch == 1, f"check after every epoch, counting from 1: got epoch {e.epoch}"
    else:
        pytest.fail(f"no Diverged, though the losses were {fit.losses}: nan > anything is False, so check np.isfinite too")


def test_max_stable_lr_is_the_edge_of_divergence():
    X, y = make_line(200, W_TRUE, B_TRUE, noise=0.3, seed=12, offset=[3.0, -1.0, 2.0], scale=[2.0, 1.0, 0.5])
    A = np.column_stack([X, np.ones(len(X))])
    expected = 2 / np.linalg.eigvalsh(2 / len(X) * A.T @ A).max()
    edge = max_stable_lr(X)
    assert np.isclose(edge, expected), f"expected 2 / the largest eigenvalue of (2/n) A.T @ A = {expected:.5f}, got {edge}"
    fit = gradient_descent(X, y, lr=0.95 * edge, epochs=3000)
    w, b = fit_closed_form(X, y)
    assert np.allclose(fit.w, w, atol=1e-3), "at 95% of the edge, batch gradient descent converges"
    with pytest.raises(Diverged) as caught:
        gradient_descent(X, y, lr=1.05 * edge, epochs=3000)
    # The same run, written out: the loss on all rows after each epoch, counting from 1, until it passes
    # a million times the loss at w = 0, b = 0.
    w, b, first = np.zeros(3), 0.0, mse(X, y, np.zeros(3), 0.0)
    for epoch in range(1, 3001):
        r = X @ w + b - y
        w, b = w - 1.05 * edge * 2 * X.T @ r / len(y), b - 1.05 * edge * 2 * r.sum() / len(y)
        loss = mse(X, y, w, b)
        if not np.isfinite(loss) or loss > 1e6 * first:
            break
    assert caught.value.epoch == epoch and np.isclose(caught.value.loss, loss), (
        f"expected Diverged at epoch {epoch} with loss {loss:.3g}, got epoch {caught.value.epoch} and "
        f"loss {caught.value.loss:.3g}: check after every epoch, count epochs from 1, and compare with a "
        "million times losses[0]"
    )
