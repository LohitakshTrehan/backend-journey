import numpy as np

from conftest import made_up
from split import cutoff, popularity, random_split, top_k, truth, window


def test_cutoff():
    times = np.array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    assert cutoff(times, 0.5) == 6, "half the ratings come before 6"
    assert cutoff(times, 0.0) == 1
    assert cutoff(np.array([1, 1, 2, 2, 2, 3]), 0.5) == 2, "times[3]: the ratings at 2 count as after"
    data, t_label, t_test = made_up()
    assert t_label < t_test
    assert np.isclose((data.time < t_test).mean(), 0.8, atol=0.01)


def test_random_split_ignores_time():
    data, _, _ = made_up()
    train, test = random_split(data, 0.2, seed=1)
    assert len(train.time) + len(test.time) == len(data.time)
    assert abs(len(test.time) / len(data.time) - 0.2) < 0.02
    assert test.time.min() < np.median(data.time), "random test ratings come from early times too"
    again, _ = random_split(data, 0.2, seed=1)
    assert np.array_equal(train.time, again.time) and np.array_equal(train.user, again.user)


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
    data, _, t_test = made_up()
    train = window(data, end=t_test)
    counts = popularity(train, data.n_items)
    assert counts.shape == (data.n_items + 1,) and counts[0] == 0
    assert counts.sum() == len(train.item) and counts[train.item[0]] >= 1
