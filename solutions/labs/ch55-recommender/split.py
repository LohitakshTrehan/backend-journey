"""Splitting ratings by time, as production does, and at random, as it shouldn't (Chapter 55)."""

import numpy as np


def cutoff(times, share):
    """The time that puts `share` of the ratings before it: times[int(share * len(times))], for
    times sorted ascending, as a Python int. A rating at that time or later counts as after it."""
    return int(times[int(share * len(times))])


def window(data, start=None, end=None):
    """The ratings with start <= time < end (either bound may be None). Complete."""
    mask = np.ones(len(data.time), dtype=bool)
    if start is not None:
        mask &= data.time >= start
    if end is not None:
        mask &= data.time < end
    return data.subset(mask)


def random_split(data, test_share, seed=0):
    """(train, test): a random test_share of the ratings goes to test, whatever its time. This is
    the split that leaks the future into training.

    Draw one number per rating with rng.random(len(data.time)), rng = np.random.default_rng(seed):
    a rating goes to test when its number is below test_share. Each part keeps the ratings' order.
    """
    rng = np.random.default_rng(seed)
    test = rng.random(len(data.time)) < test_share
    return data.subset(~test), data.subset(test)


def seen(data):
    """{user: set of movies they rated} over data's ratings. Complete."""
    out = {}
    for u, i in zip(data.user.tolist(), data.item.tolist()):
        out.setdefault(u, set()).add(i)
    return out


def truth(train, test):
    """{user: set of movies} that each user in test rated in test and not in train: what a good
    recommendation at the split would have shown them. A user whose test movies were all rated in
    train already is left out."""
    before = seen(train)
    out = {}
    for u, items in seen(test).items():
        new = items - before.get(u, set())
        if new:
            out[u] = new
    return out


def top_k(scores, exclude, k):
    """The k movies with the highest scores, best first, as a list of ids (Python ints). scores has
    one entry per movie id, index 0 included: skip movie 0 and every id in exclude. Ties go to the
    smaller id."""
    scores = np.asarray(scores, dtype=np.float64)
    order = np.lexsort((np.arange(len(scores)), -scores))
    out = []
    for i in order.tolist():
        if i != 0 and i not in exclude:
            out.append(i)
            if len(out) == k:
                break
    return out


def popularity(train, n_items):
    """Each movie's number of ratings in train: a float64 array of n_items + 1 counts, index 0 at 0
    (floats, so a caller can set a count to -inf)."""
    return np.bincount(train.item, minlength=n_items + 1).astype(np.float64)


def recommend_popular(train, users, k):
    """{user: the k most-rated movies in train that the user hasn't rated}, for each user. Complete."""
    counts = popularity(train, len(train.year) - 1)
    before = seen(train)
    return {u: top_k(counts, before.get(u, set()), k) for u in users}
