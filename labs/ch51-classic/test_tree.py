import numpy as np
import pytest
from sklearn.datasets import make_classification, make_friedman1
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor

from tree import best_split, depth_of, fit_tree, gini, leaves, predict


def test_gini():
    assert gini([5, 0]) == 0.0, "one class: pure"
    assert gini([5, 5]) == 0.5
    assert np.isclose(gini([1, 1, 1]), 2 / 3)
    assert gini([0, 0]) == 0.0, "no rows: 0, not nan"


def test_best_split_by_hand():
    X = np.array([[1.0, 7.0], [2.0, 7.0], [3.0, 7.0], [4.0, 7.0]])
    y = np.array([1.0, 1.0, 5.0, 5.0])
    s = best_split(X, y)
    assert s.feature == 0 and s.threshold == 2.5, f"between 2 and 3, on feature 0, the only one that varies: {s}"
    assert np.isclose(s.gain, 16.0), "squared error 16 before (each row 2 from the mean of 3), 0 after"
    assert best_split(X, y, min_samples_leaf=3) is None, "no split leaves 3 rows on each side of 4"
    assert best_split(X, np.full(4, 2.0)) is None, "nothing to gain when every target is the same"
    labels = np.array([0, 0, 1, 1])
    c = best_split(X, labels, n_classes=2)
    assert c.threshold == 2.5 and np.isclose(c.gain, 2.0), "gini 0.5 on 4 rows is 2.0 before, 0 after"
    ties = best_split(np.array([[1.0, 1.0], [2.0, 2.0]]), np.array([0.0, 1.0]))
    assert ties.feature == 0, "a tie keeps the lower feature"
    repeated = best_split(np.array([[1.0], [1.0], [2.0], [2.0]]), np.array([0.0, 1.0, 0.0, 9.0]))
    assert repeated.threshold == 1.5, "never between two equal values"
    a = np.nextafter(1.0, 2.0)
    b = np.nextafter(a, 2.0)
    s = best_split(np.array([[a], [b]]), np.array([0.0, 1.0]))
    assert s is not None and s.threshold == a, (
        f"a / 2 + b / 2 rounds to b here ({a / 2 + b / 2!r}): use a, or b goes left with it"
    )
    huge = best_split(np.array([[1e308], [1.7e308]]), np.array([0.0, 1.0]))
    assert huge.threshold == 1e308 / 2 + 1.7e308 / 2, "(a + b) / 2 overflows to inf here: a / 2 + b / 2 doesn't"
    level = best_split(np.array([[1.0], [2.0], [3.0], [4.0]]), np.array([1.0, 5.0, 5.0, 1.0]))
    assert level.threshold == 1.5, "1.5 and 3.5 gain the same: a tie keeps the lower threshold"
    cents = best_split(X, np.array([3_000_000_000, 3_000_000_000, 7_000_000_000, 7_000_000_000]))
    assert cents.threshold == 2.5 and np.isclose(cents.gain, 1.6e19), (
        f"whole-number targets: a squared sum overflows int64, so make y floats first: {cents}"
    )
    flat = best_split(np.array([[7.0, 1.0], [7.0, 2.0], [7.0, 3.0], [7.0, 4.0]]), y)
    assert flat is not None and (flat.feature, flat.threshold) == (1, 2.5), (
        "a feature with one value has no split: skip it and go on to the next"
    )


def test_a_value_at_the_threshold_goes_left():
    X = np.array([[1.0, 7.0], [2.0, 7.0], [3.0, 7.0], [4.0, 7.0]])
    tree = fit_tree(X, np.array([1.0, 1.0, 5.0, 5.0]))
    assert predict(tree, np.array([[2.5, 0.0], [2.6, 0.0]])).tolist() == [1.0, 5.0], "<= threshold goes left"
    a = np.nextafter(1.0, 2.0)
    b = np.nextafter(a, 2.0)
    tree = fit_tree(np.array([[a], [b]]), np.array([0.0, 1.0]))
    assert predict(tree, np.array([[a], [b]])).tolist() == [0.0, 1.0], "two neighboring floats, split apart"
    close = fit_tree(np.array([[0.0], [1.0]]), np.array([5.0, 5.00001]))
    assert len(leaves(close)) == 2, "5.0 and 5.00001 are different targets: only targets exactly equal make a leaf"
    root = fit_tree(X, np.array([1.0, 1.0, 5.0, 5.0]), max_depth=0)
    assert root.is_leaf, "max_depth=0 is a limit too: one leaf. Only None means no limit"
    assert np.array_equal(predict(root, X), [3.0] * 4), "a tree of one leaf still predicts one number per row"
    root = fit_tree(X, np.array([1.0, 1.0, 5.0, 5.0]))
    assert root.value == 3.0 and root.n == 4, "every node, leaf or not, records leaf_value of its rows and their count"


@pytest.mark.parametrize("max_depth,min_leaf", [(1, 1), (3, 1), (5, 4), (None, 10)])
def test_regression_tree_matches_scikit_learn(max_depth, min_leaf):
    X, y = make_friedman1(n_samples=300, noise=0.5, random_state=2)
    ours = fit_tree(X, y, max_depth=max_depth, min_samples_leaf=min_leaf)
    theirs = DecisionTreeRegressor(max_depth=max_depth, min_samples_leaf=min_leaf, random_state=0).fit(X, y)
    test, _ = make_friedman1(n_samples=200, random_state=3)
    assert np.allclose(predict(ours, test), theirs.predict(test), rtol=0, atol=1e-10), (
        f"max_depth={max_depth}, min_samples_leaf={min_leaf}: predictions differ from scikit-learn's"
    )
    assert depth_of(ours) == theirs.get_depth() and len(leaves(ours)) == theirs.get_n_leaves()
    assert all(leaf.n >= min_leaf for leaf in leaves(ours)), "every leaf keeps min_samples_leaf rows"
    assert np.allclose(predict(ours, X[:5]), theirs.predict(X[:5])) and predict(ours, X[:0]).shape == (0,)
    assert ours.n == len(y) and (ours.is_leaf or ours.left.n + ours.right.n == len(y)), "every node counts its rows"
    tiny = fit_tree(X, y * 1e-6, max_depth=max_depth, min_samples_leaf=min_leaf)
    tiny_theirs = DecisionTreeRegressor(max_depth=max_depth, min_samples_leaf=min_leaf, random_state=0).fit(X, y * 1e-6)
    assert len(leaves(tiny)) == tiny_theirs.get_n_leaves(), "targets a million times smaller still split: any gain above 0"
    same = fit_tree(np.arange(10.0)[:, None], np.full(10, 5.00001))
    assert same.is_leaf, (
        "every target the same: a leaf, though rounding gives a split a gain of 6e-14, and np.var(y) isn't 0 either. "
        "Compare the targets themselves"
    )


def test_classification_tree_matches_scikit_learn():
    X, y = make_classification(n_samples=400, n_features=6, n_informative=4, n_classes=3, random_state=4)
    ours = fit_tree(X, y, max_depth=4, n_classes=3)
    theirs = DecisionTreeClassifier(max_depth=4, random_state=0).fit(X, y)
    assert np.allclose(ours.value, np.bincount(y) / 400), "a node that splits records its class shares too"
    test, _ = make_classification(n_samples=100, n_features=6, n_informative=4, n_classes=3, random_state=5)
    p = predict(ours, test)
    assert p.shape == (100, 3) and np.allclose(p.sum(axis=1), 1), "each row: a share for every class"
    assert np.allclose(p, theirs.predict_proba(test), atol=1e-12), "class shares differ from scikit-learn's"
