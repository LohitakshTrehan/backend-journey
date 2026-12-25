"""The port of Chapter 44's metrics, on Chapter 44's own test values. Complete code: passes from the start."""

import math

from metrics import mean, ndcg_at_k, percentile, recall_at_k, reciprocal_rank, score


def test_the_port_matches_chapter_44():
    gold = {"a", "b"}
    assert recall_at_k(["x", "a", "y", "b"], gold, 2) == 0.5
    assert recall_at_k(["x", "a", "y", "b"], gold, 4) == 1
    assert recall_at_k(["x", "y"], gold, 5) == 0
    assert recall_at_k(["a"], gold, 10) == 0.5
    assert recall_at_k(["a", "a", "x"], gold, 2) == 0.5
    assert recall_at_k(["a", "b"], set(), 5) is None
    assert recall_at_k(["x", "y", "a"], gold, 2) == 0
    assert recall_at_k(["a", "b", "c"], {"a", "b", "c"}, 2) == 2 / 3
    assert reciprocal_rank(["x", "y", "b", "a"], gold) == 1 / 3
    assert reciprocal_rank(["a"], gold) == 1 and reciprocal_rank(["x", "y"], gold) == 0
    assert reciprocal_rank([], gold) == 0 and reciprocal_rank(["a"], set()) is None
    assert reciprocal_rank([f"x{i}" for i in range(11)] + ["a"], gold) == 1 / 12
    assert [percentile([5, 100, 20, 9], p) for p in (50, 95, 0, 100)] == [9, 100, 5, 100]
    assert [percentile(list(range(1, 54)), p) for p in (50, 95)] == [27, 51]
    assert percentile([], 50) is None
    assert mean([1, None, 0]) == 0.5 and mean([None]) is None
    assert math.isclose(ndcg_at_k(["x", "a"], {"a": 1}, 10), 1 / math.log2(3))
    assert math.isclose(ndcg_at_k(["c", "b", "a"], {"a": 3, "b": 2, "c": 1}, 3),
                        (1 + 2 / math.log2(3) + 3 / 2) / (3 + 2 / math.log2(3) + 1 / 2))
    assert ndcg_at_k(["a", "b", "c"], {"c": 1, "b": 2, "a": 3}, 2) == 1
    assert ndcg_at_k(["b", "a"], {"a": 1, "b": 3}, 1) == 1
    assert ndcg_at_k(["x", "a"], {"a": 1, "b": 1}, 1) == 0
    assert math.isclose(ndcg_at_k(["a", "a", "b"], {"a": 1, "b": 1}, 3), (1 + 1 / 2) / (1 + 1 / math.log2(3)))
    assert ndcg_at_k(["a", "b"], {}, 5) is None and ndcg_at_k(["a"], {"b": 0}, 5) is None


def test_score_averages_over_users():
    out = score({1: [5, 6, 7], 2: [9]}, {1: {6}, 2: {1, 2}, 3: {4}}, k=2)
    assert out["users"] == 3
    assert math.isclose(out["recall@2"], (1 + 0 + 0) / 3), "a user with no list scores 0"
    assert math.isclose(out["mrr"], (1 / 2) / 3)
