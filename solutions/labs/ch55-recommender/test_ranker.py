import math

import numpy as np
import torch

import pipeline
from data import DAY
from features import FEATURES, ItemState, UserState, feature_matrix, pair_features, replay
from ranker import build_rows, candidate_lists, rerank
from split import truth, window

TINY = dict(dim=8, mf_epochs=2, lr=0.05, lam=0.01, tower_epochs=1, candidates=10)


def test_candidate_lists():
    a = np.array([0, 7, 6, 5, 4, 3, 2, 1.0])               # prefers 1, 2, 3
    b = np.array([0, 1, 2, 3, 4, 5, 6, 7.0])               # prefers 7, 6, 5
    c = np.array([0, 0.1, 0.2, 0.9, 0.5, 0.6, 0.8, 0.3])   # prefers 3, 6, 5, 4
    sources = [lambda u: a, lambda u: None if u == 7 else b, lambda u: c]
    seen = {6: {1}}
    got = candidate_lists([6, 7], sources, seen, n=2)
    assert seen == {6: {1}}, "candidate_lists leaves the caller's seen unchanged: copy a user's set before adding to it"
    assert got[6] == [2, 3, 7, 6, 5, 4], "the best 2 of each source in turn, skipping what was seen or already given"
    assert got[7] == [1, 2, 3, 6], "a source that can't score the user is skipped, and the sources after it still count"
    assert candidate_lists([5], [lambda u: None], {}, n=2) == {5: []}, "a user nobody can score gets an empty list"


def test_build_rows_and_rerank():
    users = {1: UserState(30, 0, 2, 8, 100, [0, 1] + [0] * 17)}
    items = [ItemState(0, [0] * 19)] + [ItemState(1990, [0, 1] + [0] * 17, count=c) for c in (3, 4, 5)]
    X, y, row_users, row_items = build_rows({1: [3, 1, 2]}, users, items, 893_000_000,
                                            lambda u, i: float(i), lambda u, i: -float(i), labels={1: {2}})
    assert X.shape == (3, len(FEATURES))
    assert row_items.tolist() == [3, 1, 2] and row_users.tolist() == [1, 1, 1] and y.tolist() == [0, 0, 1]
    assert X[:, FEATURES.index("mf_score")].tolist() == [3, 1, 2]
    assert X[:, FEATURES.index("item_count")].tolist() == [5, 3, 4]
    want = feature_matrix([pair_features(users[1], items[i], 893_000_000, float(i), -float(i)) for i in (3, 1, 2)])
    assert np.array_equal(X, want, equal_nan=True), "each row is pair_features of its user and movie, both scores included"
    assert build_rows({1: [1]}, users, items, 893_000_000, lambda u, i: 0.0, lambda u, i: 0.0)[1] is None
    _, y, _, _ = build_rows({1: [1, 2]}, users, items, 893_000_000, lambda u, i: 0.0, lambda u, i: 0.0, labels={})
    assert y.tolist() == [0, 0], "a user missing from labels rated none of their candidates: 0, not a KeyError"
    got = rerank(np.array([0.2, 0.9, 0.5, 0.5, 0.1]), np.array([4, 4, 4, 4, 9]), np.array([8, 7, 6, 2, 1]), 3)
    assert got == {4: [7, 2, 6], 9: [1]}, "by score, ties to the smaller movie id, at most k per user"
    assert all(type(u) is int and all(type(i) is int for i in lst) for u, lst in got.items()), (
        "users and movies as Python ints (int(...)), not NumPy integers: the service logs them as JSON")


def test_the_ranker_beats_its_sources(trained):
    data, t_label, t_test, stage, ranker, rows = trained
    X, y, row_users, _ = rows
    assert 0 < y.mean() < 0.5, "a few candidates per user were rated"
    assert ranker.get_params()["early_stopping"] is False
    states = replay(data, t_label)[0]
    days = [(t_label - states[u].last_time) / DAY if states[u].count else math.nan for u in row_users.tolist()]
    assert np.allclose(X[:, FEATURES.index("days_since_last")], days, equal_nan=True), (
        "the ranker's rows describe each user as of t_label, when its labels' window opens")
    assert np.isnan(X[:, FEATURES.index("mf_score")]).any(), "cold users have no factor score"
    result = pipeline.evaluate(stage, ranker, window(data, start=t_test), 10, {**pipeline.SETTINGS, "candidates": 30})
    want = truth(window(data, end=t_test), window(data, start=t_test))
    warm = set(window(data, end=t_test).user.tolist())
    for m, r in result.items():
        assert (r["all"]["users"], r["warm"]["users"], r["cold"]["users"]) == (
            len(want), len(set(want) & warm), len(set(want) - warm)), f"{m}: warm users rated something before the test"
    assert result["mf"]["cold"] == result["popularity"]["cold"], "a user without factors gets the popular movies"
    assert "recall@5" in pipeline.evaluate(stage, None, window(data, start=t_test), 5)["popularity"]["all"]
    recall = {m: r["all"]["recall@10"] for m, r in result.items()}
    best_single = max(recall[m] for m in ("popularity", "mf", "towers"))
    assert recall["ranker"] > 1.4 * recall["popularity"], recall
    assert recall["ranker"] > 0.9 * best_single, (
        f"the ranker sees every source's score and more, so it should come close to the best of them: {recall}")
    # Nothing a stage or the ranker is trained on may come from the window it's judged on.
    past = window(data, end=t_test)
    a, b = pipeline.fit_stage(data, t_label, TINY), pipeline.fit_stage(past, t_label, TINY)
    for name in ("P", "Q", "b"):
        assert np.array_equal(getattr(a.mf, name), getattr(b.mf, name)), "the factorization saw ratings after now"
    sa, sb = a.towers.state_dict(), b.towers.state_dict()
    assert all(torch.equal(sa[k], sb[k]) for k in sa), "the towers saw ratings after now"
    assert (a.user_states, a.item_states, a.known_items) == (b.user_states, b.item_states, b.known_items)
    assert np.array_equal(a.counts, b.counts)
    (_, (Xa, ya, _, _)), (_, (Xb, yb, _, _)) = (pipeline.train_ranker(d, t_label, t_test, TINY) for d in (data, past))
    assert np.array_equal(Xa, Xb, equal_nan=True) and np.array_equal(ya, yb), (
        "the ranker's rows or labels saw ratings from the test window")
