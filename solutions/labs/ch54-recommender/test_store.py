import re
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
    # The batch job rebuilds the store while this connection, holding the streamed ratings, is open.
    store.rebuild(tmp_path / "store.db", data, *replay(data, t_test), t_test)
    batch = replay(data, t_test)[0]
    other = store.connect(tmp_path / "store.db")
    for c in (other, conn):
        assert all(store.read_user(c, u) == batch[u] for u in range(1, data.n_users + 1)), (
            "after a rebuild, every connection reads the new store, whole")
        assert c.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    other.close()
    conn.close()
    assert sorted(p.name for p in tmp_path.iterdir()) == ["store.db"], "the rebuild leaves no file behind"


def test_record_rating_is_all_or_nothing(tmp_path):
    data, _, t_test = made_up()
    data, conn = fresh(tmp_path, t_test)
    u = int(data.user[0])
    before = store.read_user(conn, u)
    rated = next(iter(store.seen_items(conn, u)))
    with pytest.raises(KeyError):
        store.record_rating(conn, 99_999, 1, 4, t_test)
    with pytest.raises(KeyError):
        store.record_rating(conn, u, 99_999, 4, t_test)  # an unknown movie too
    with pytest.raises(ValueError):
        store.record_rating(conn, u, rated, 4, t_test)
    conn.execute("CREATE TRIGGER no_fives BEFORE INSERT ON ratings WHEN NEW.rating = 5 BEGIN SELECT RAISE(ABORT, 'no'); END")
    conn.execute("CREATE TRIGGER no_ones BEFORE INSERT ON ratings WHEN NEW.rating = 1 BEGIN SELECT RAISE(ROLLBACK, 'no'); END")
    fresh_item = next(i for i in range(1, data.n_items + 1) if i not in store.seen_items(conn, u))
    with pytest.raises(sqlite3.IntegrityError):
        store.record_rating(conn, u, fresh_item, 5, t_test)
    assert store.read_user(conn, u) == before, "a failed rating changes nothing: roll the whole transaction back"
    assert store.read_item(conn, fresh_item).count == replay(data, t_test)[1][fresh_item].count
    assert not conn.in_transaction
    try:
        store.record_rating(conn, u, fresh_item, 1, t_test)
    except sqlite3.IntegrityError:
        pass
    except Exception as e:  # noqa: BLE001
        pytest.fail(f"a trigger's RAISE(ROLLBACK) rolled back already, so your ROLLBACK failed too ({e!r}): "
                    "raise the first error (the IntegrityError), not the ROLLBACK's")
    else:
        pytest.fail("the trigger refuses a rating of 1: record_rating must raise its IntegrityError")
    assert store.read_user(conn, u) == before and not conn.in_transaction
    user, item = store.record_rating(conn, u, fresh_item, 4, t_test + 123)
    assert store.read_user(conn, u).count == before.count + 1
    assert (user.count, user.last_time) == (before.count + 1, t_test + 123), "returns the new states"
    stored = conn.execute("SELECT rating, time FROM ratings WHERE user_id = ? AND item_id = ?", (u, fresh_item)).fetchone()
    assert stored == (4, t_test + 123), f"the rating is stored with its stars and its time: {stored}"


class Paused(sqlite3.Connection):
    """A writer's connection that pauses right after it first reads the users table, until the other
    writer has read it too. If the other takes the write lock (BEGIN IMMEDIATE) before reading, it
    can't read until the paused one commits, so it lets the paused one go on."""

    def execute(self, sql, *args):
        if not self.read_users and re.match(r"\s*BEGIN\s+(IMMEDIATE|EXCLUSIVE)\b", sql, re.I) and self.arrived.is_set():
            self.meeting.abort()  # we'll read only after the paused writer commits: don't keep it waiting
        cursor = super().execute(sql, *args)
        if not self.read_users and re.match(r"\s*SELECT\b.*\bFROM\s+users\b", sql, re.I | re.S):
            self.read_users = True
            self.arrived.set()
            try:
                self.meeting.wait()
            except threading.BrokenBarrierError:
                pass
        return cursor


def two_writers(path, user, first, second, time):
    """Rates two movies for one user from two connections, lined up so that each could read the
    user's state before the other writes; returns each one's error, or None."""
    meeting, arrived, errors = threading.Barrier(2, timeout=5), threading.Event(), [None, None]

    def rate(k, item):
        c = sqlite3.connect(path, isolation_level=None, timeout=10, check_same_thread=False, factory=Paused)
        c.read_users, c.arrived, c.meeting = False, arrived, meeting
        try:
            store.record_rating(c, user, item, 3, time)
        except Exception as e:  # noqa: BLE001
            errors[k] = e
        finally:
            arrived.set()
            c.close()

    threads = [threading.Thread(target=rate, args=(0, first)), threading.Thread(target=rate, args=(1, second))]
    threads[0].start()
    arrived.wait(10)  # the second starts once the first has read the user
    threads[1].start()
    for t in threads:
        t.join(30)
    assert not any(t.is_alive() for t in threads), "a writer is still waiting after 30 s"
    return errors


def test_concurrent_ratings_for_one_user(tmp_path):
    data, _, t_test = made_up()
    data, conn = fresh(tmp_path, t_test)
    u = int(data.user[0])
    start = store.read_user(conn, u).count
    free = [i for i in range(1, data.n_items + 1) if i not in store.seen_items(conn, u)]
    errors = [repr(e) for e in two_writers(tmp_path / "store.db", u, free[0], free[1], t_test) if e]
    assert not errors, f"two writers for one user: {errors[:1]}. Take the write lock first (BEGIN IMMEDIATE)"
    assert store.read_user(conn, u).count == start + 2, (
        "no rating lost between two writers: both read the user's state, then each wrote its own count + 1. "
        "Read the states after BEGIN IMMEDIATE, so the second writer waits and reads the first one's")
    errors = two_writers(tmp_path / "store.db", u, free[2], free[2], t_test)
    kinds = sorted(type(e).__name__ for e in errors if e)
    assert kinds == ["ValueError"], (
        f"two writers rate the same movie at once: one must succeed and the other raise ValueError, not {kinds}. "
        "Look for the earlier rating inside the transaction, after BEGIN IMMEDIATE")
    assert store.read_user(conn, u).count == start + 3
