"""Chapter 51's experiments on California housing. Complete: run fetch.py first, then

    uv run python experiments.py look        # the data, and its ceiling
    uv run python experiments.py models      # baselines, trees, a forest and boosting, ours and scikit-learn's
    uv run python experiments.py depth       # a tree's depth against its training and test error
    uv run python experiments.py importance  # which features matter, two ways, with a feature of pure noise
    uv run python experiments.py geography   # a random split against a split by area
    uv run python experiments.py clusters    # k-means on where the block groups are, ours and scikit-learn's
    uv run python experiments.py all

Each prints Markdown tables. Copy them into notes/ch51.md.
"""

import sys
import time

import numpy as np
from sklearn.cluster import KMeans
from sklearn.ensemble import GradientBoostingRegressor, HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LinearRegression
from sklearn.tree import DecisionTreeRegressor

from boost import fit_boosting, predict_boosting
from data import FEATURES, load_housing
from kmeans import kmeans
from metrics import mae, r2, rmse
from tree import depth_of, fit_tree, leaves, predict


def table(header, rows):
    print("| " + " | ".join(header) + " |")
    print("| " + " | ".join("---" for _ in header) + " |")
    for row in rows:
        print("| " + " | ".join(str(c) for c in row) + " |")
    print()


def random_split(n, seed=0, test_share=0.2):
    order = np.random.default_rng(seed).permutation(n)
    cut = int(n * (1 - test_share))
    return np.sort(order[:cut]), np.sort(order[cut:])


def timed(fit):
    start = time.perf_counter()
    model = fit()
    return model, time.perf_counter() - start


def look(X, y):
    print(f"{len(y):,} block groups, {X.shape[1]} features. Target: median house value in $100,000s.\n")
    rows = [[name, f"{X[:, j].min():.2f}", f"{np.median(X[:, j]):.2f}", f"{X[:, j].max():.2f}",
             f"{np.corrcoef(X[:, j], y)[0, 1]:+.2f}"] for j, name in enumerate(FEATURES)]
    rows.append(["MedHouseVal (target)", f"{y.min():.2f}", f"{np.median(y):.2f}", f"{y.max():.5f}", "-"])
    table(["Column", "Min", "Median", "Max", "Correlation with the target"], rows)
    top = int((y == y.max()).sum())
    print(f"{top} block groups ({100 * top / len(y):.1f}%) sit at the ceiling, {y.max():.5f}: $500,001 or more was "
          f"recorded as $500,001. {int((y == 5.0).sum())} more are exactly 5.00000.\n")


def models(X, y):
    train, test = random_split(len(y))
    rows = []

    def add(name, predictions, seconds):
        rows.append([name, f"{rmse(y[test], predictions):.3f}", f"{mae(y[test], predictions):.3f}",
                     f"{round(r2(y[test], predictions), 3) + 0.0:.3f}", f"{seconds:.2f}"])

    add("The training mean", np.full(len(test), y[train].mean()), 0.0)
    m, s = timed(lambda: LinearRegression().fit(X[train], y[train]))
    add("Linear regression (scikit-learn)", m.predict(X[test]), s)
    for depth in (3, 8):
        m, s = timed(lambda: fit_tree(X[train], y[train], max_depth=depth, min_samples_leaf=5))
        add(f"Our tree, depth {depth}", predict(m, X[test]), s)
    m, s = timed(lambda: DecisionTreeRegressor(max_depth=8, min_samples_leaf=5, random_state=0).fit(X[train], y[train]))
    add("scikit-learn's tree, depth 8", m.predict(X[test]), s)
    m, s = timed(lambda: RandomForestRegressor(n_estimators=200, min_samples_leaf=2, n_jobs=-1, random_state=0).fit(X[train], y[train]))
    add("Bagging: 200 trees on every feature (scikit-learn)", m.predict(X[test]), s)
    m, s = timed(lambda: RandomForestRegressor(
        n_estimators=200, max_features="sqrt", min_samples_leaf=2, n_jobs=-1, random_state=0).fit(X[train], y[train]))
    add("Random forest: 2 of 8 features at each split", m.predict(X[test]), s)
    m, s = timed(lambda: fit_boosting(X[train], y[train], n_trees=300, learning_rate=0.1, max_depth=3))
    add("Our boosting, 300 trees of depth 3", predict_boosting(m, X[test]), s)
    m, s = timed(lambda: GradientBoostingRegressor(n_estimators=300, learning_rate=0.1, max_depth=3, random_state=0).fit(X[train], y[train]))
    add("scikit-learn's GradientBoostingRegressor, the same", m.predict(X[test]), s)
    m, s = timed(lambda: HistGradientBoostingRegressor(random_state=0).fit(X[train], y[train]))
    add("HistGradientBoostingRegressor, defaults", m.predict(X[test]), s)
    m, s = timed(lambda: HistGradientBoostingRegressor(max_iter=1000, learning_rate=0.1, early_stopping=True, random_state=0).fit(X[train], y[train]))
    add(f"The same, up to 1,000 rounds, early stopping ({m.n_iter_} used)", m.predict(X[test]), s)
    print(f"A random 80/20 split: {len(train):,} training rows, {len(test):,} test rows. Errors in $100,000s.\n")
    table(["Model", "Test RMSE", "Test MAE", "Test R squared", "Fit seconds"], rows)


def depth(X, y):
    train, test = random_split(len(y))
    rows = []
    for d in (1, 2, 3, 4, 6, 8, 10, 12, 15, 20, None):
        m = fit_tree(X[train], y[train], max_depth=d)
        rows.append([d if d is not None else "no limit", len(leaves(m)), depth_of(m),
                     f"{rmse(y[train], predict(m, X[train])):.3f}", f"{rmse(y[test], predict(m, X[test])):.3f}"])
    table(["max_depth", "Leaves", "Depth reached", "Training RMSE", "Test RMSE"], rows)
    m = fit_tree(X[train], y[train], max_depth=2)
    print("The depth-2 tree's questions:\n")
    for path, node in walk(m):
        if node.is_leaf:
            print(f"- {path or 'root'}: predict {node.value:.2f} ({node.n:,} rows)")
    print()


def walk(node, path=""):
    if node.is_leaf:
        return [(path, node)]
    name, t = FEATURES[node.feature], node.threshold
    sep = " and " if path else ""
    return walk(node.left, f"{path}{sep}{name} <= {t:.3f}") + walk(node.right, f"{path}{sep}{name} > {t:.3f}")


def importance(X, y):
    train, test = random_split(len(y))
    noise = np.random.default_rng(1).random(len(y))
    Xn = np.column_stack([X, noise])
    names = FEATURES + ["Noise (random)"]
    forest = RandomForestRegressor(n_estimators=200, min_samples_leaf=1, n_jobs=-1, random_state=0).fit(Xn[train], y[train])
    perm = permutation_importance(forest, Xn[test], y[test], n_repeats=5, random_state=0, n_jobs=-1)
    order = np.argsort(-forest.feature_importances_)
    rows = [[names[j], f"{forest.feature_importances_[j]:.3f}", f"{perm.importances_mean[j]:.3f}"] for j in order]
    print("A random forest with a ninth column of random numbers. Impurity importance comes from training; "
          "permutation importance is the drop in test R squared when one column is shuffled.\n")
    table(["Feature", "Impurity importance", "Permutation importance (test)"], rows)


def geography(X, y):
    rows = []
    cells = np.floor(X[:, 6] / 0.5).astype(int) * 1000 + np.floor(X[:, 7] / 0.5).astype(int)
    distinct = np.unique(cells)
    for seed in range(3):
        train, test = random_split(len(y), seed=seed)
        rng = np.random.default_rng(seed)
        held = set(rng.choice(distinct, size=int(0.2 * len(distinct)), replace=False).tolist())
        in_test = np.array([c in held for c in cells])
        area_train, area_test = np.flatnonzero(~in_test), np.flatnonzero(in_test)
        for name, (a, b) in (("Random rows", (train, test)), ("Whole areas held out", (area_train, area_test))):
            m = HistGradientBoostingRegressor(random_state=0).fit(X[a], y[a])
            rows.append([seed, name, f"{len(b):,}", f"{rmse(y[b], m.predict(X[b])):.3f}", f"{r2(y[b], m.predict(X[b])):.3f}"])
    print(f"Areas are cells of half a degree of latitude by half a degree of longitude ({len(distinct)} with data); "
          "20% of them are held out whole. HistGradientBoostingRegressor with its defaults.\n")
    table(["Seed", "Test set", "Test rows", "Test RMSE", "Test R squared"], rows)


def clusters(X, y):
    places = X[:, [6, 7]]
    rows = []
    for k in (2, 3, 4, 5, 6, 8, 10):
        ours, s1 = timed(lambda: kmeans(places, k, seed=0, n_init=10))
        theirs, s2 = timed(lambda: KMeans(n_clusters=k, n_init=10, random_state=0).fit(places))
        rows.append([k, f"{ours.inertia:,.0f}", f"{theirs.inertia_:,.0f}", f"{s1:.2f}", f"{s2:.2f}"])
    print("k-means on each block group's latitude and longitude, 10 starts each.\n")
    table(["k", "Our inertia", "scikit-learn's inertia", "Our seconds", "scikit-learn's seconds"], rows)
    best = kmeans(places, 5, seed=0, n_init=10)
    order = np.argsort(-np.bincount(best.labels))
    rows = [[f"{best.centers[c, 0]:.2f}, {best.centers[c, 1]:.2f}", f"{np.sum(best.labels == c):,}",
             f"{np.median(X[best.labels == c, 0]):.2f}", f"{y[best.labels == c].mean():.2f}"] for c in order]
    print("The 5 regions k-means found, largest first, with values it never saw:\n")
    table(["Center (latitude, longitude)", "Block groups", "Median MedInc", "Mean house value"], rows)
    Z = (X - X.mean(axis=0)) / X.std(axis=0)
    sizes = np.sort(np.bincount(kmeans(Z, 4, seed=0, n_init=10).labels))[::-1]
    print(f"On all 8 features, scaled to mean 0 and spread 1, the 4 clusters hold {', '.join(f'{v:,}' for v in sizes)} "
          f"block groups: the outliers (an AveOccup of {X[:, 5].max():,.0f}) take clusters of their own.\n")


EXPERIMENTS = {"look": look, "models": models, "depth": depth, "importance": importance,
               "geography": geography, "clusters": clusters}

if __name__ == "__main__":
    X, y = load_housing()
    names = sys.argv[1:] or ["all"]
    for name in names:
        if name != "all" and name not in EXPERIMENTS:
            sys.exit(f"unknown experiment {name}: choose from {', '.join(EXPERIMENTS)} or all")
        for key, experiment in EXPERIMENTS.items():
            if name in (key, "all"):
                print(f"## {key}\n")
                experiment(X, y)
