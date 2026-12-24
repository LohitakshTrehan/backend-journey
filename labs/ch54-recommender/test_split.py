import numpy as np

from conftest import made_up
from split import cutoff, popularity, random_split, top_k, truth, window


def test_cutoff():
    times = np.array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    assert cutoff(times, 0.5) == 6, "half the ratings come before 6"
    assert type(cutoff(times, 0.5)) is int, (
        "cutoff returns a Python int (int(...)), not a NumPy integer: the pipeline saves it in JSON, which can't hold one")
    assert [cutoff(times, share) for share in (0.0, 0.05, 0.55, 0.95)] == [1, 1, 6, 10], (
        "times[int(share * len(times))]: int drops the fraction, never rounds it up")
    assert cutoff(np.array([1, 1, 2, 2, 2, 3]), 0.5) == 2, "times[3]: the ratings at 2 count as after"
    data, t_label, t_test = made_up()
    assert t_label < t_test
    assert np.isclose((data.time < t_test).mean(), 0.8, atol=0.01)
    early, late = window(data, end=t_test), window(data, start=t_test)
    assert len(early.time) + len(late.time) == len(data.time) and late.time.min() == t_test > early.time.max(), (
        "a rating at the cutoff counts as after it")


def test_random_split_ignores_time():
    data, _, _ = made_up()
    train, test = random_split(data, 0.2, seed=1)
    assert len(train.time) + len(test.time) == len(data.time)
    assert abs(len(test.time) / len(data.time) - 0.2) < 0.02
    assert test.time.min() < np.median(data.time), "random test ratings come from early times too"
    again, _ = random_split(data, 0.2, seed=1)
    assert np.array_equal(train.time, again.time) and np.array_equal(train.user, again.user)
    small = data.subset(np.arange(len(data.time)) < 12)
    train, test = random_split(small, 0.3, seed=7)
    rows = [3, 6, 11]  # np.random.default_rng(7).random(12) < 0.3
    assert test.time.tolist() == small.time[rows].tolist() and test.item.tolist() == small.item[rows].tolist(), (
        "test holds the ratings whose number from rng.random(len(data.time)) is below test_share, "
        "rng = np.random.default_rng(seed): here rows 3, 6 and 11 of 12, in order")
    assert train.time.tolist() == np.delete(small.time, rows).tolist(), "train holds the other rows, in order"


def test_truth():
    data, _, t_test = made_up()
    before, after = window(data, end=t_test), window(data, start=t_test)
    want = truth(before, after)
    seen_before = {}
    for u, i in zip(before.user.tolist(), before.item.tolist()):
        seen_before.setdefault(u, set()).add(i)
    assert set(want) <= set(after.user.tolist())
    assert any(u not in seen_before for u in want), "users new in the test window are in the truth too"
    for u, items in want.items():
        assert items and not items & seen_before.get(u, set())
    toy_train = data.subset(np.zeros(len(data.time), dtype=bool))
    assert truth(toy_train, data.subset(data.user == 1)) == {1: set(data.item[data.user == 1].tolist())}
    repeat = data.subset(data.user == 1)
    assert truth(repeat, repeat) == {}, "a user whose test movies were all rated before is left out"


def test_top_k_and_popularity():
    scores = np.array([9.0, 1.0, 5.0, 5.0, 3.0, 7.0])
    assert top_k(scores, set(), 3) == [5, 2, 3], "movie 0 never; ties to the smaller id"
    assert top_k(scores, {5, 2}, 2) == [3, 4], "skip what the user has seen"
    assert top_k(scores, set(), 10) == [5, 2, 3, 4, 1]
    assert top_k(np.array([9.0, -0.5, 0.0, -np.inf, -2.0]), set(), 3) == [2, 1, 4], "a score of 0 or less is still a score"
    got = top_k(scores, set(), 3)
    assert type(got) is list and all(type(i) is int for i in got), "a list of Python ints (.tolist()), not NumPy integers"
    flat = np.r_[0.0, np.ones(300)]
    flat[[17, 250]] = 2
    assert top_k(flat, {250}, 6) == [17, 1, 2, 3, 4, 5], "ties go to the smaller id in a long array too (a stable order)"
    data, _, t_test = made_up()
    train = window(data, end=t_test)
    counts = popularity(train, data.n_items)
    assert counts.shape == (data.n_items + 1,) and counts[0] == 0
    assert counts.dtype == np.float64, (
        "popularity returns float64 counts (.astype(np.float64)): the service sets movie 0's to -inf, "
        "which an integer array can't hold")
    assert counts.sum() == len(train.item) and counts[train.item[0]] >= 1
    early = popularity(train.subset(train.item <= 3), data.n_items)
    assert early.shape == (data.n_items + 1,) and early[4:].sum() == 0, (
        "one count per movie id up to n_items, even when the last movies have no ratings (minlength=n_items + 1)")
