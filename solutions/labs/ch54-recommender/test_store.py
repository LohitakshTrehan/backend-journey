import re
import sqlite3
import threading
from contextlib import closing

import numpy as np
import pytest

import store
from conftest import made_up
from features import replay


def fresh(tmp_path, until):
    data, _, _ = made_up()
    users, items = replay(data, until)
    return data, store.create(tmp_path / "store.db", data, users, items, until)


def test_streamed_ratings_match_a_replay(tmp_path, monkeypatch):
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
    assert conn.execute("PRAGMA journal_mode").fetchone() == ("wal",), "store.connect turns on write-ahead logging"
    store.log_request(conn, t_test, 1, {"user_age": 30.0}, [1, 2])
    # The batch job catches up: a later batch, whose cutoff lands on a rating's own time, while this
    # connection, holding the streamed ratings, is open. One user's age was wrong in the store.
    later = np.sort(data.time[after])
    until = int(later[len(later) // 2])
    conn.execute("UPDATE users SET age = 99 WHERE user_id = 1")
    old = totals(conn)
    batch_users, batch_items = replay(data, until)
    seen_totals, watcher, real = set(), store.connect(tmp_path / "store.db"), store.connect

    def watched(path):
        c = real(path)
        c.set_progress_handler(lambda: seen_totals.add(totals(watcher)), 500)
        return c

    monkeypatch.setattr(store, "connect", watched)
    store.rebuild(tmp_path / "store.db", data, batch_users, batch_items, until)
    monkeypatch.undo()
    watcher.close()
    other = store.connect(tmp_path / "store.db")
    for c in (other, conn):
        assert all(store.read_user(c, u) == users[u] for u in range(1, data.n_users + 1)), (
            "after a rebuild, the store holds the batch's states plus every rating recorded since its cutoff "
            "(a rating at the cutoff itself is the batch's to skip and the store's to keep)")
        assert store.read_items(c)[1:] == items[1:]
        assert c.execute("SELECT count(*) FROM ratings").fetchone() == (len(data.time),)
        assert c.execute("SELECT count(*) FROM requests").fetchone() == (1,), (
            "the rebuild keeps the request log: it's the next training set, and the drift check reads it")
        assert c.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    assert totals(conn) != old and seen_totals and seen_totals <= {old, totals(conn)}, (
        f"while the rebuild ran, another connection read {len(seen_totals - {old, totals(conn)})} states that were "
        "neither the old store nor the new one: do it all in one transaction (BEGIN IMMEDIATE ... COMMIT)")
    other.close()
    conn.close()
    assert sorted(p.name for p in tmp_path.iterdir() if not p.name.startswith("store.db-")) == ["store.db"], (
        "the rebuild leaves no file behind")
    store.rebuild(tmp_path / "new.db", data, batch_users, batch_items, until)
    with closing(store.connect(tmp_path / "new.db")) as c:
        assert store.read_user(c, 1) == batch_users[1], "a rebuild with no store yet creates one"
        # A rating arrives live, later than the next batch's cutoff, for a pair that batch holds too.
        k = int(np.argmax(data.time >= until))
        u, i, r = int(data.user[k]), int(data.item[k]), int(data.rating[k])
        store.record_rating(c, u, i, r, int(data.time.max()) + 10)
        everything = replay(data, int(data.time.max()) + 1)
        store.rebuild(tmp_path / "new.db", data, *everything, int(data.time.max()) + 1)
        assert store.read_user(c, u) == everything[0][u], "a rating the batch already holds counts once"


def totals(conn):
    return conn.execute("SELECT (SELECT count(*) FROM ratings), (SELECT total(count) FROM users), "
                        "(SELECT total(age) FROM users), (SELECT total(count) FROM items)").fetchone()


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

    read_users = True  # inert until two_writers sets it up: store.connect runs its PRAGMAs first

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


class PausedSqlite:
    """The sqlite3 module, as store.connect sees it, but its connections are Paused ones."""

    def __getattr__(self, name):
        return getattr(sqlite3, name)

    @staticmethod
    def connect(*args, **kwargs):
        return sqlite3.connect(*args, factory=Paused, **kwargs)


def two_writers(path, user, first, second, time):
    """Rates two movies for one user from two connections, lined up so that each could read the
    user's state before the other writes; returns each one's error, or None."""
    meeting, arrived, errors = threading.Barrier(2, timeout=5), threading.Event(), [None, None]

    def rate(k, item):
        c = store.connect(path)  # its settings (the busy timeout) are under test too
        c.read_users, c.arrived, c.meeting = False, arrived, meeting
        try:
            store.record_rating(c, user, item, 3, time)
        except Exception as e:  # noqa: BLE001
            errors[k] = e
        finally:
            arrived.set()
            c.close()

    threads = [threading.Thread(target=rate, args=(0, first)), threading.Thread(target=rate, args=(1, second))]
    real, store.sqlite3 = store.sqlite3, PausedSqlite()
    try:
        threads[0].start()
        arrived.wait(10)  # the second starts once the first has read the user
        threads[1].start()
        for t in threads:
            t.join(30)
    finally:
        store.sqlite3 = real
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
