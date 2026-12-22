import math
import time

import numpy as np

from conftest import made_up
from features import FEATURES, ItemState, UserState, apply_rating, pair_features, replay


def test_replay_counts_only_the_past():
    data, _, t_test = made_up()
    users, items = replay(data, t_test)
    before = data.time < t_test
    rule = "replay counts only ratings before until: one at until belongs to the window being predicted"
    assert [s.count for s in items] == np.bincount(data.item[before], minlength=data.n_items + 1).tolist(), rule
    assert [s.count for s in users] == np.bincount(data.user[before], minlength=data.n_users + 1).tolist(), rule
    u = int(data.user[0])
    mine = before & (data.user == u)
    assert users[u].rating_sum == data.rating[mine].sum()
    assert users[u].genre_counts == data.genres[data.item[mine]].sum(0).tolist()
    assert users[u].last_time == data.time[mine].max()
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


def test_pair_features(monkeypatch):
    now = 893_000_000  # 1998-04-19
    user = UserState(30, 1, count=4, rating_sum=14, last_time=now - 3 * 86_400, genre_counts=[0, 3, 1] + [0] * 16)
    item = ItemState(1995, [0, 1, 1] + [0] * 16, count=10, rating_sum=35)
    got = pair_features(user, item, now, 0.5, 0.25)
    assert len(got) == len(FEATURES)
    want = [0.5, 0.25, 10, 3.5, 3, 4, 3.5, 1.0, 3.0, 30, 1]
    assert np.allclose(got, want), dict(zip(FEATURES, got))
    cold = pair_features(UserState(20, 0), ItemState(0, [0] * 19), now, math.nan, 0.1)
    assert math.isnan(cold[0]) and math.isnan(cold[3]) and math.isnan(cold[4]) and math.isnan(cold[6])
    assert math.isnan(cold[7]) and math.isnan(cold[8]), "no ratings: unknown, not 0"
    assert cold[5] == 0 and cold[2] == 0
    monkeypatch.setenv("TZ", "Pacific/Kiritimati")  # 14 hours ahead of UTC
    time.tzset()
    try:
        late = pair_features(user, item, 915_145_200, 0.5, 0.25)  # 1998-12-31 23:00 UTC, already 1999 there
    finally:
        monkeypatch.undo()
        time.tzset()
    assert late[FEATURES.index("item_age_years")] == 3, "the year of now in UTC, whatever the machine's time zone"
