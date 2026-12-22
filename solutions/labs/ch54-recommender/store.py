"""Chapter 54's feature store: the users' and movies' running state in SQLite, kept fresh as ratings
arrive, and a log of what the service answered.

The batch pipeline fills it once, by replaying history (features.replay); after that, each new
rating updates it through record_rating, which calls the same features.apply_rating. That's the
derived data of DDIA's chapters 10 and 11: a batch job builds it, and a stream of events keeps it
current.
"""

import json
import math
import pathlib
import sqlite3
from contextlib import closing

from features import ItemState, UserState, apply_rating

SCHEMA = """
CREATE TABLE users (user_id INTEGER PRIMARY KEY, age INTEGER, female INTEGER, count INTEGER, rating_sum INTEGER,
                    last_time INTEGER, genre_counts TEXT);
CREATE TABLE items (item_id INTEGER PRIMARY KEY, title TEXT, year INTEGER, genres TEXT, count INTEGER,
                    rating_sum INTEGER);
CREATE TABLE ratings (user_id INTEGER, item_id INTEGER, rating INTEGER, time INTEGER,
                      PRIMARY KEY (user_id, item_id));
CREATE TABLE requests (id INTEGER PRIMARY KEY, time INTEGER, user_id INTEGER, features TEXT, items TEXT);
"""


def connect(path):
    """A connection in autocommit mode: transactions are explicit, with BEGIN. It may be used from
    another thread than the one that opened it, as FastAPI does with its dependencies. Write-ahead
    logging lets readers go on while a rating is written, and synchronous NORMAL syncs the log at
    checkpoints, not at every commit: a crash can lose the last commits, never corrupt the file.
    Complete."""
    conn = sqlite3.connect(path, isolation_level=None, timeout=10, check_same_thread=False)
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


def create(path, data, user_states, item_states, until):
    """A new store at path holding the states and every rating before until. Complete."""
    conn = connect(path)
    conn.executescript(SCHEMA)
    conn.execute("BEGIN")
    _fill(conn, data, user_states, item_states, until)
    conn.execute("COMMIT")
    return conn


def _fill(conn, data, user_states, item_states, until):
    conn.executemany("INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)",
                     [(u, s.age, s.female, s.count, s.rating_sum, s.last_time, json.dumps(s.genre_counts))
                      for u, s in enumerate(user_states) if u])
    conn.executemany("INSERT INTO items VALUES (?, ?, ?, ?, ?, ?)",
                     [(i, data.titles[i], s.year, json.dumps(s.genres), s.count, s.rating_sum)
                      for i, s in enumerate(item_states) if i])
    before = data.time < until
    conn.executemany("INSERT INTO ratings VALUES (?, ?, ?, ?)",
                     zip(data.user[before].tolist(), data.item[before].tolist(), data.rating[before].tolist(),
                         data.time[before].tolist()))


def rebuild(path, data, user_states, item_states, until):
    """Brings the store at path up to a new batch, whole, losing nothing the batch never saw.
    Complete.

    The batch's states cover the ratings before until. The live store may hold more: ratings
    recorded since until, which the batch never read, and the request log, the next training set.
    So, in one BEGIN IMMEDIATE transaction on the live file: keep every rating at or after until;
    replace the users, movies and ratings with the batch's; apply the kept ratings again, in time
    order, with features.apply_rating (one the batch already holds, for the same user and movie,
counts once); leave the request log alone; COMMIT. A running service reads
    the old store or the new one, never half of one: write-ahead logging keeps each reader on its
    snapshot. Never build a new file and rename it over path: a connection still open on the old
    file keeps its write-ahead log at path's name, and SQLite would apply that log to the new file.
    """
    path = pathlib.Path(path)
    if not path.exists():
        create(path, data, user_states, item_states, until).close()
        return
    with closing(connect(path)) as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            later = conn.execute("SELECT user_id, item_id, rating, time FROM ratings WHERE time >= ? "
                                 "ORDER BY time, rowid", (until,)).fetchall()
            for table in ("users", "items", "ratings"):
                conn.execute(f"DELETE FROM {table}")
            _fill(conn, data, user_states, item_states, until)
            for user_id, item_id, rating, time in later:
                added = conn.execute("INSERT INTO ratings VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
                                     (user_id, item_id, rating, time)).rowcount
                user, item = read_user(conn, user_id), read_item(conn, item_id)
                if added and user is not None and item is not None:
                    apply_rating(user, item, rating, time)
                    _write_states(conn, user_id, user, item_id, item)
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise


def _write_states(conn, user_id, user, item_id, item):
    conn.execute("UPDATE users SET count = ?, rating_sum = ?, last_time = ?, genre_counts = ? WHERE user_id = ?",
                 (user.count, user.rating_sum, user.last_time, json.dumps(user.genre_counts), user_id))
    conn.execute("UPDATE items SET count = ?, rating_sum = ? WHERE item_id = ?", (item.count, item.rating_sum, item_id))


def _user(row):
    return UserState(row[0], row[1], row[2], row[3], row[4], json.loads(row[5]))


def _item(row):
    return ItemState(row[0], json.loads(row[1]), row[2], row[3])


def read_user(conn, user_id):
    """The user's UserState, or None for a user the store doesn't know. Complete."""
    row = conn.execute("SELECT age, female, count, rating_sum, last_time, genre_counts FROM users WHERE user_id = ?",
                       (user_id,)).fetchone()
    return _user(row) if row else None


def read_item(conn, item_id):
    """The movie's ItemState, or None. Complete."""
    row = conn.execute("SELECT year, genres, count, rating_sum FROM items WHERE item_id = ?", (item_id,)).fetchone()
    return _item(row) if row else None


def read_items(conn):
    """Every movie's ItemState, as a list indexed by id (index 0 a placeholder). Complete."""
    rows = conn.execute("SELECT item_id, year, genres, count, rating_sum FROM items ORDER BY item_id").fetchall()
    out = [ItemState(0, [0] * 19)] * (rows[-1][0] + 1 if rows else 1)
    for row in rows:
        out[row[0]] = _item(row[1:])
    return out


def seen_items(conn, user_id):
    """The set of movies the user has rated. Complete."""
    return {r[0] for r in conn.execute("SELECT item_id FROM ratings WHERE user_id = ?", (user_id,))}


def record_rating(conn, user_id, item_id, rating, time):
    """Stores one new rating and updates both states, all in one transaction; returns the new
    (UserState, ItemState).

    Start with BEGIN IMMEDIATE, which takes SQLite's write lock at once, so two ratings for one user
    can't both read the old state. Then, inside the transaction: read both states (KeyError for a
    user or a movie the store doesn't know); refuse a movie the user already rated with ValueError;
    call apply_rating; write both rows back and insert the rating, with its stars and time; COMMIT.
    On any error, ROLLBACK and raise it, leaving nothing half-written. If the ROLLBACK fails too (a
    trigger's RAISE(ROLLBACK) has rolled back already), raise the first error, not the ROLLBACK's.
    """
    conn.execute("BEGIN IMMEDIATE")
    try:
        user, item = read_user(conn, user_id), read_item(conn, item_id)
        if user is None or item is None:
            raise KeyError(f"unknown {'user' if user is None else 'movie'}")
        if conn.execute("SELECT 1 FROM ratings WHERE user_id = ? AND item_id = ?", (user_id, item_id)).fetchone():
            raise ValueError(f"user {user_id} already rated movie {item_id}")
        apply_rating(user, item, rating, time)
        conn.execute("UPDATE users SET count = ?, rating_sum = ?, last_time = ?, genre_counts = ? WHERE user_id = ?",
                     (user.count, user.rating_sum, user.last_time, json.dumps(user.genre_counts), user_id))
        conn.execute("UPDATE items SET count = ?, rating_sum = ? WHERE item_id = ?",
                     (item.count, item.rating_sum, item_id))
        conn.execute("INSERT INTO ratings VALUES (?, ?, ?, ?)", (user_id, item_id, rating, time))
        conn.execute("COMMIT")
        return user, item
    except BaseException:
        try:
            conn.execute("ROLLBACK")
        except sqlite3.Error:
            pass  # nothing to roll back, or it can't: the first error is the one to report
        raise


def log_request(conn, time, user_id, features, items):
    """Appends one answer to the request log; nan becomes null. Complete."""
    clean = {k: (None if isinstance(v, float) and math.isnan(v) else v) for k, v in features.items()}
    conn.execute("INSERT INTO requests (time, user_id, features, items) VALUES (?, ?, ?, ?)",
                 (time, user_id, json.dumps(clean), json.dumps(items)))


def served_values(conn, names, since=None):
    """{feature: list of logged values} over the request log, null back to nan. Complete."""
    rows = conn.execute("SELECT features FROM requests WHERE time >= ?", (since or 0,)).fetchall()
    out = {name: [] for name in names}
    for (text,) in rows:
        values = json.loads(text)
        for name in names:
            v = values.get(name)
            out[name].append(math.nan if v is None else v)
    return out
