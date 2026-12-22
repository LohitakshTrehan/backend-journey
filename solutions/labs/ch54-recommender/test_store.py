import sqlite3
import threading

import pytest

import store
from conftest import made_up
from features import replay


def fresh(tmp_path, until):
    data, _, _ = made_up()
    users, items = replay(data, until)
    return data, store.create(tmp_path / "store.db", data, users, items, until)


def test_streamed_ratings_match_a_replay(tmp_path):
    data, _, t_test = made_up()
    data, conn = fresh(tmp_path, t_test)
    after = data.time >= t_test
    for u, i, r, t in zip(data.user[after].tolist(), data.item[after].tolist(), data.rating[after].tolist(),
                          data.time[after].tolist()):
        store.record_rating(conn, u, i, r, t)
    users, items = replay(data, data.time.max() + 1)
    for u in range(1, data.n_users + 1):
        assert store.read_user(conn, u) == users[u], f"user {u}: the stream and the batch disagree"
    assert store.read_items(conn)[1:] == items[1:]
    assert len(store.seen_items(conn, int(data.user[-1]))) == users[int(data.user[-1])].count


def test_record_rating_is_all_or_nothing(tmp_path):
    data, _, t_test = made_up()
    data, conn = fresh(tmp_path, t_test)
    u = int(data.user[0])
    before = store.read_user(conn, u)
    rated = next(iter(store.seen_items(conn, u)))
    with pytest.raises(KeyError):
        store.record_rating(conn, 99_999, 1, 4, t_test)
    with pytest.raises(ValueError):
        store.record_rating(conn, u, rated, 4, t_test)
    conn.execute("CREATE TRIGGER no_fives BEFORE INSERT ON ratings WHEN NEW.rating = 5 BEGIN SELECT RAISE(ABORT, 'no'); END")
    fresh_item = next(i for i in range(1, data.n_items + 1) if i not in store.seen_items(conn, u))
    with pytest.raises(sqlite3.IntegrityError):
        store.record_rating(conn, u, fresh_item, 5, t_test)
    assert store.read_user(conn, u) == before, "a failed rating changes nothing: roll the whole transaction back"
    assert store.read_item(conn, fresh_item).count == replay(data, t_test)[1][fresh_item].count
    assert not conn.in_transaction
    store.record_rating(conn, u, fresh_item, 4, t_test)
    assert store.read_user(conn, u).count == before.count + 1


def test_concurrent_ratings_for_one_user(tmp_path):
    data, _, t_test = made_up()
    data, conn = fresh(tmp_path, t_test)
    u = int(data.user[0])
    start = store.read_user(conn, u).count
    free = [i for i in range(1, data.n_items + 1) if i not in store.seen_items(conn, u)][:40]
    errors = []

    def rate(movies):
        c = store.connect(tmp_path / "store.db")
        try:
            for i in movies:
                store.record_rating(c, u, i, 3, t_test)
        except Exception as e:  # noqa: BLE001
            errors.append(repr(e))
        finally:
            c.close()

    threads = [threading.Thread(target=rate, args=(free[k::2],)) for k in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    assert not errors, f"two writers for one user: {errors[:1]}. Take the write lock first (BEGIN IMMEDIATE)"
    assert store.read_user(conn, u).count == start + 40, "no rating lost between two writers"
