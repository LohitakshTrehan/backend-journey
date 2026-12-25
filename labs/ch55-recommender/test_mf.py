import copy

import numpy as np

from conftest import made_up
from metrics import score
from mf import MF, bpr_objective, bpr_step, fit_bpr
from split import recommend_popular, seen, top_k, truth, window


def numeric_gradient(mf, u, i, j, lam, name, h=1e-6):
    array = getattr(mf, name)
    grad = np.zeros_like(array)
    for idx in np.ndindex(array.shape):
        old = array[idx]
        array[idx] = old + h
        up = bpr_objective(mf, u, i, j, lam)
        array[idx] = old - h
        down = bpr_objective(mf, u, i, j, lam)
        array[idx] = old
        grad[idx] = (up - down) / (2 * h)
    return grad


def test_bpr_step_follows_the_gradient():
    mf = MF.start(n_users=4, n_items=6, dim=3, seed=1)
    mf.b[:] = np.random.default_rng(2).normal(0, 0.3, 7)
    # user 2 twice, movie 3 as a positive and as a negative, and one triple with i == j
    u, i, j = np.array([2, 2, 1, 4, 3]), np.array([3, 5, 3, 1, 6]), np.array([4, 3, 2, 1, 2])
    before = copy.deepcopy(mf)
    grads = {name: numeric_gradient(before, u, i, j, 0.05, name) for name in ("P", "Q", "b")}
    x = np.sum(before.P[u] * (before.Q[i] - before.Q[j]), 1) + before.b[i] - before.b[j]
    result = bpr_step(mf, u, i, j, lr=0.01, lam=0.05)
    assert np.isclose(result, np.mean(np.log(1 / (1 + np.exp(-x))))), "returns the mean log sigmoid(x) before the step"
    for name in ("P", "Q", "b"):
        moved = (getattr(mf, name) - getattr(before, name)) / 0.01
        assert np.allclose(moved, grads[name], atol=1e-6), (
            f"{name} moved by lr times something other than the objective's gradient; "
            "a user or movie in several triples must add every triple's share (np.add.at)")


def test_fit_bpr_beats_popularity():
    data, _, t_test = made_up()
    train, test = window(data, end=t_test), window(data, start=t_test)
    mf, history = fit_bpr(train, data.n_users, data.n_items, dim=16, epochs=30, seed=0)
    assert len(history) == 30 and history[-1] > history[0], "the objective rises"
    want = truth(train, test)
    warm = {u: v for u, v in want.items() if u in set(train.user.tolist())}
    before = seen(train)
    recs = {u: top_k(mf.scores(u), before.get(u, set()), 10) for u in warm}
    ours = score(recs, warm)["recall@10"]
    popular = score(recommend_popular(train, warm, 10), warm)["recall@10"]
    assert ours > popular + 0.03, f"for users it knows, BPR should beat popularity: {ours:.3f} against {popular:.3f}"
    got, got_history = fit_bpr(train, data.n_users, data.n_items, dim=4, epochs=2, lr=0.03, lam=0.2, batch_size=100, seed=3)
    mine, rng, mine_history = MF.start(data.n_users, data.n_items, 4, 3), np.random.default_rng(3), []
    for _ in range(2):
        order, results = rng.permutation(len(train.user)), []
        for start in range(0, len(order), 100):
            rows = order[start:start + 100]
            negatives = rng.integers(1, data.n_items + 1, len(rows))
            results.append(bpr_step(mine, train.user[rows], train.item[rows], negatives, 0.03, 0.2))
        mine_history.append(float(np.mean(results)))
    assert np.array_equal(got.P, mine.P) and np.array_equal(got.Q, mine.Q) and got_history == mine_history, (
        "fit_bpr's own lr and lam, and one rng, in this order: a permutation of the ratings each epoch, then one rng.integers(1, n_items + 1) "
        "per batch (movie 0 is the unknown id, never a negative)")
