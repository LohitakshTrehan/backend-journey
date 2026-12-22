import math

import numpy as np

from drift import proportions, psi, quantile_edges, report, status


def test_proportions():
    edges = np.array([1.0, 2.0, 3.0])
    got = proportions([0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 9.0, math.nan], edges)
    assert got.tolist() == [1 / 8, 2 / 8, 2 / 8, 2 / 8, 1 / 8], "a value on an edge goes to the bin above; nan last"
    assert proportions([], edges).tolist() == [0, 0, 0, 0, 0]
    assert math.isclose(proportions(np.arange(100.0), quantile_edges(np.arange(100.0))).sum(), 1)
    values = [math.nan] * 7 + list(range(1, 101))
    assert quantile_edges(values).tolist() == np.quantile(np.arange(1.0, 101.0), np.arange(1, 10) / 10).tolist(), (
        "the edges are the deciles of the values that aren't missing: nine inner edges")
    assert quantile_edges([5.0] * 50 + [6.0] * 50).tolist() == [5.0, 5.5, 6.0], "repeated edges once each"
    assert quantile_edges([math.nan, math.nan]).tolist() == []


def test_psi():
    assert psi([0.25, 0.25, 0.5], [0.25, 0.25, 0.5]) == 0
    assert math.isclose(psi([0.5, 0.5], [0.9, 0.1]), 0.4 * math.log(1.8) + 0.4 * math.log(5))
    assert math.isclose(psi([0.5, 0.5, 0.0], [0.5, 0.4, 0.1]), -0.1 * math.log(0.8) + (0.1 - 1e-4) * math.log(0.1 / 1e-4)), (
        "a bin empty in training: raise its share to eps first")
    assert psi([0.5, 0.5], [0.9, 0.1]) == psi([0.5, 0.5], [0.9, 0.1]) > psi([0.5, 0.5], [0.6, 0.4]) > 0
    assert math.isclose(psi([0.5, 0.49995, 0.00005], [0.5, 0.5, 0.0]), 0.00005 * math.log(0.5 / 0.49995)), (
        "a share above 0 but below eps is raised to eps too (np.maximum), so 0.00005 and 0 count as the same")


def test_report_flags_a_shift():
    rng = np.random.default_rng(0)
    training = rng.normal(0, 1, 5000)
    reference = {"x": {"edges": quantile_edges(training).tolist(),
                       "expected": proportions(training, quantile_edges(training)).tolist()}}
    same = report(reference, {"x": rng.normal(0, 1, 2000).tolist()})["x"]
    moved = report(reference, {"x": rng.normal(0.8, 1, 2000).tolist()})["x"]
    missing = report(reference, {"x": [math.nan] * 300 + rng.normal(0, 1, 700).tolist()})["x"]
    assert same["status"] == "ok" and moved["status"] == "act", (same, moved)
    assert missing["status"] == "act", "a surge of missing values (new users) is drift too"
    empty = report(reference, {})["x"]
    assert empty == {"psi": None, "status": "no data", "n": 0}, "no data: psi is None (JSON has no nan), not nan"
    assert [status(v) for v in (0.0999, 0.1, 0.2, 0.2499, 0.25)] == ["ok", "watch", "watch", "watch", "act"]

