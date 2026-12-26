import numpy as np
from sklearn.datasets import make_friedman1
from sklearn.ensemble import GradientBoostingRegressor

from boost import fit_boosting, predict_boosting
from tree import predict


def test_boosting_matches_scikit_learn():
    X, y = make_friedman1(n_samples=300, noise=0.5, random_state=6)
    ours = fit_boosting(X, y, n_trees=25, learning_rate=0.2, max_depth=2, min_samples_leaf=3)
    theirs = GradientBoostingRegressor(
        n_estimators=25, learning_rate=0.2, max_depth=2, min_samples_leaf=3, random_state=0
    ).fit(X, y)
    test, _ = make_friedman1(n_samples=100, random_state=7)
    assert np.allclose(predict_boosting(ours, test), theirs.predict(test), rtol=0, atol=1e-9), (
        "start at the mean, fit each tree to y - F, add learning_rate times its prediction"
    )
    staged = list(theirs.staged_predict(test))
    assert np.allclose(predict_boosting(ours, test, n_trees=10), staged[9], atol=1e-9), "the first 10 trees alone"
    assert np.allclose(predict_boosting(ours, test, n_trees=0), np.mean(y)), "no trees: the mean everywhere"


def test_each_tree_fits_what_is_left():
    X, y = make_friedman1(n_samples=200, noise=0.3, random_state=8)
    model = fit_boosting(X, y, n_trees=15, learning_rate=0.5, max_depth=1)
    assert model.init == np.mean(y) and len(model.trees) == 15 and len(model.losses) == 16
    assert np.isclose(model.losses[0], np.var(y)), "before any tree, the error of the mean"
    assert all(c < a for a, c in zip(model.losses, model.losses[1:])), "training error falls with every tree"
    F = np.full(len(y), np.mean(y))
    for tree in model.trees[:3]:
        F = F + 0.5 * predict(tree, X)
    assert np.isclose(model.losses[3], np.mean((y - F) ** 2)), "losses[t] is the error after t trees"
    default = fit_boosting(X, y, n_trees=3, max_depth=1)
    explicit = fit_boosting(X, y, n_trees=3, learning_rate=0.1, max_depth=1)
    assert np.allclose(predict_boosting(default, X), predict_boosting(explicit, X)), "learning_rate defaults to 0.1"
    whole = np.array([0, 0, 0, 1] * 50)
    assert np.isclose(fit_boosting(X, whole, n_trees=1).losses[0], np.var(whole)), (
        "whole-number targets: F must be an array of floats, or the mean, 0.25, is cut to 0"
    )
