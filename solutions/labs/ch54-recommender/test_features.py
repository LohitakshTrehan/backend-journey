import dataclasses
import math
import time

import numpy as np

from conftest import made_up
from data import DAY
from features import FEATURES, ItemState, UserState, apply_rating, pair_features, replay


def test_replay_counts_only_the_past():
    data, _, t_test = made_up()
    users, items = replay(data, t_test)
    for state in items + users:
        values = dataclasses.asdict(state)
        plain = all(type(v) is int or type(v) is list and all(type(x) is int for x in v) for v in values.values())
        kinds = {k: type(v).__name__ + (f" of {type(v[0]).__name__}" if isinstance(v, list) and v else "")
                 for k, v in values.items()}
        assert plain, f"states hold Python ints and lists of ints (int(...), .tolist()), not NumPy values: {kinds}"
    before = data.time < t_test
    rule = "replay counts only ratings before until: one at until belongs to the window being predicted"
    assert [s.count for s in items] == np.bincount(data.item[before], minlength=data.n_items + 1).tolist(), rule
    assert [s.count for s in users] == np.bincount(data.user[before], minlength=data.n_users + 1).tolist(), rule
    u = int(data.user[0])
    mine = before & (data.user == u)
    assert users[u].rating_sum == data.rating[mine].sum()
    assert users[u].genre_counts == data.genres[data.item[mine]].sum(0).tolist()
    assert users[u].last_time == data.time[mine].max()
    assert [s.age for s in users] == data.age.tolist() and [s.female for s in users] == data.female.tolist(), (
        "each user's state starts from data.age and data.female")
    assert [s.year for s in items] == data.year.tolist() and [s.genres for s in items] == data.genres.tolist(), (
        "each movie's state starts from data.year and data.genres")
    at = data.time[before].max()
    exactly = replay(data, at)[1]
    assert sum(s.count for s in exactly) < sum(s.count for s in items), "a rating at `until` itself doesn't count"


def test_apply_rating():
    user, item = UserState(30, 1), ItemState(1995, [0, 1, 0, 1] + [0] * 15)
    apply_rating(user, item, 4, 1000)
    apply_rating(user, ItemState(1990, [0, 1] + [0] * 17), 2, 2000)
    assert (user.count, user.rating_sum, user.last_time) == (2, 6, 2000)
    assert user.genre_counts[:4] == [0, 2, 0, 1]
    assert (item.count, item.rating_sum) == (1, 4)
    apply_rating(user, ItemState(1990, [0] * 19), 3, 1500)  # it arrived late
    assert (user.count, user.last_time) == (3, 2000), "a late rating counts, but last_time stays the latest"


def test_pair_features(monkeypatch):
    now = 893_000_000  # 1998-04-19
    # 4 ratings of movies whose genres add up to 6
    user = UserState(30, 1, count=4, rating_sum=13, last_time=now - 302_400, genre_counts=[0, 3, 1, 2] + [0] * 15)
    item = ItemState(1995, [0, 1, 1, 0] + [0] * 15, count=8, rating_sum=29)
    got = pair_features(user, item, now, 0.5, 0.25)
    assert len(got) == len(FEATURES)
    want = [0.5, 0.25, 8, 3.625, 3, 4, 3.25, 4 / 6, 3.5, 30, 1]
    hints = {"genre_match": "the user's genre shares, genre_counts over their sum (6 here, not the count, 4)",
             "days_since_last": "(now - last_time) / DAY, not rounded", "user_mean_rating": "not rounded"}
    for name, g, w in zip(FEATURES, got, want):
        assert math.isclose(g, w, rel_tol=1e-9), f"{name}: {g} should be {w}. {hints.get(name, '')}"
    cold = pair_features(UserState(20, 0), ItemState(0, [0] * 19), now, math.nan, 0.1)
    assert math.isnan(cold[0]) and math.isnan(cold[3]) and math.isnan(cold[4]) and math.isnan(cold[6])
    assert math.isnan(cold[7]) and math.isnan(cold[8]), "no ratings: unknown, not 0"
    assert cold[5] == 0 and cold[2] == 0
    odd = pair_features(UserState(20, 0, 1, 4, 0), ItemState(1999, [0] * 19), now, 0.5, 0.25)
    assert odd[FEATURES.index("days_since_last")] == now / DAY, "a user is without ratings when count is 0, not when last_time is"
    assert odd[FEATURES.index("item_age_years")] == -1, "1998 - 1999: not cut off at 0"
    later = UserState(20, 0, 1, 4, now + 2 * DAY)  # a replay asks about a moment before the user's last rating
    assert pair_features(later, item, now, 0.5, 0.25)[FEATURES.index("days_since_last")] == -2
    no_genre = pair_features(UserState(20, 0, 1, 4, now), ItemState(1990, [1] + [0] * 18), now, 0.5, 0.25)
    assert math.isnan(no_genre[FEATURES.index("genre_match")]), "one rating, of a movie with no genres: no shares to match"
    monkeypatch.setenv("TZ", "Pacific/Kiritimati")  # 14 hours ahead of UTC
    time.tzset()
    try:
        late = pair_features(user, item, 915_145_200, 0.5, 0.25)  # 1998-12-31 23:00 UTC, already 1999 there
    finally:
        monkeypatch.undo()
        time.tzset()
    assert late[FEATURES.index("item_age_years")] == 3, "the year of now in UTC, whatever the machine's time zone"
    new_year = pair_features(user, ItemState(1990, [0] * 19), 915_150_600, 0.5, 0.25)  # 1999-01-01 00:30 UTC
    assert new_year[FEATURES.index("item_age_years")] == 9, "the calendar year of now, not days over 365.25"
