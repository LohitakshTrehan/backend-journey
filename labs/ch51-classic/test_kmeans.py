import numpy as np
from sklearn.cluster import KMeans
from sklearn.datasets import make_blobs

from kmeans import assign, kmeans, kmeans_plus_plus, lloyd


def test_assign_picks_the_nearest_center():
    X = np.array([[0.0, 0.0], [10.0, 0.0], [4.0, 0.0], [5.0, 0.0]])
    centers = np.array([[0.0, 0.0], [10.0, 0.0]])
    assert assign(X, centers).tolist() == [0, 1, 0, 0], "5 is equally far from both: the lower number"


def test_kmeans_plus_plus_draws_far_rows():
    X, _ = make_blobs(n_samples=300, centers=4, random_state=9)
    got = kmeans_plus_plus(X, 4, np.random.default_rng(1))
    rng = np.random.default_rng(1)
    chosen = [X[rng.integers(len(X))]]
    for _ in range(3):
        d2 = ((X[:, None] - np.array(chosen)[None]) ** 2).sum(axis=2).min(axis=1)
        chosen.append(X[rng.choice(len(X), p=d2 / d2.sum())])
    assert got.shape == (4, 2) and np.array_equal(got, np.array(chosen)), (
        "first rng.integers(n), then rng.choice(n, p=d2 / d2.sum()) for each next center"
    )
    same = np.zeros((5, 2))
    same[0] = 1.0
    picks = kmeans_plus_plus(same, 2, np.random.default_rng(2))
    assert not np.array_equal(picks[0], picks[1]), "a row already chosen has distance 0, so never again"


def test_lloyd_matches_scikit_learn_from_the_same_start():
    X, _ = make_blobs(n_samples=500, centers=5, cluster_std=2.0, random_state=4)
    start = X[[0, 1, 2, 3, 4]].copy()
    ours = lloyd(X, start)
    theirs = KMeans(n_clusters=5, init=start, n_init=1, algorithm="lloyd", tol=0, max_iter=300).fit(X)
    assert np.allclose(ours.centers, theirs.cluster_centers_), "same start, same centers"
    assert np.array_equal(ours.labels, theirs.labels_) and np.isclose(ours.inertia, theirs.inertia_)
    assert np.array_equal(start, X[[0, 1, 2, 3, 4]]), "the starting centers given aren't changed"
    assert ours.iterations == theirs.n_iter_, (
        f"{ours.iterations} iterations against scikit-learn's {theirs.n_iter_}: count from 1, including the one "
        "that only confirms nothing changed"
    )
    short = lloyd(X, start, max_iter=2)
    stopped = KMeans(n_clusters=5, init=start, n_init=1, algorithm="lloyd", tol=0, max_iter=2).fit(X)
    assert short.iterations == 2 and np.allclose(short.centers, stopped.cluster_centers_), "max_iter=2: two moves"
    assert np.array_equal(short.labels, stopped.labels_), "after the last move, assign the rows once more"
    assert np.isclose(short.inertia, stopped.inertia_), "and measure the inertia from that assignment"
    tiny = lloyd(X * 1e-12, start * 1e-12)
    assert tiny.iterations == ours.iterations and np.array_equal(tiny.labels, ours.labels), (
        "the same data in other units takes the same steps: stop when no row changes center, not when the "
        "centers move less than some distance"
    )


def test_an_empty_cluster_keeps_its_center():
    X = np.array([[0.0], [1.0], [10.0], [11.0]])
    result = lloyd(X, np.array([[0.5], [10.5], [100.0]]))
    assert np.allclose(result.centers.ravel(), [0.5, 10.5, 100.0]), "no rows: the center stays"
    assert result.labels.tolist() == [0, 0, 1, 1] and np.isclose(result.inertia, 1.0)
    whole = lloyd(np.array([[0], [1], [10], [11]]), np.array([[0], [10]]))
    assert np.allclose(whole.centers.ravel(), [0.5, 10.5]), "whole-number rows: the centers must still be floats"
    alone = lloyd(np.array([[0.0], [1.0], [10.0]]), np.array([[0.5], [9.0]]))
    assert np.allclose(alone.centers.ravel(), [0.5, 10.0]), "a center with one row moves onto it"
    best = kmeans(make_blobs(n_samples=200, centers=3, random_state=11)[0], 3, seed=0, n_init=5)
    assert best.centers.shape == (3, 2)
    X = make_blobs(n_samples=300, centers=8, cluster_std=2.0, random_state=12)[0]
    rng = np.random.default_rng(0)
    runs = [lloyd(X, kmeans_plus_plus(X, 5, rng)) for _ in range(5)]
    assert np.isclose(kmeans(X, 5, seed=0, n_init=5).inertia, min(run.inertia for run in runs)), (
        "kmeans keeps the run with the lowest inertia, from one rng shared by every run"
    )
