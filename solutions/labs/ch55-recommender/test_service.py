import dataclasses
import json
import math
import socket
import sqlite3
import threading
import time
import urllib.request

import numpy as np
import pytest
import torch
import uvicorn
from fastapi.testclient import TestClient

import pipeline
import serve
import store
from conftest import SMALL
from data import DAY
from features import FEATURES, replay
from ranker import build_rows, candidate_lists
from serve import WATCHED, load_artifacts, recommend_for
from service import create_app


@pytest.fixture
def served(trained, saved, tmp_path):
    data, _, t_test, stage, ranker, rows = trained
    path = saved
    users, items = replay(data, t_test)
    store.rebuild(tmp_path / "store.db", data, users, items, t_test)
    return data, t_test, stage, ranker, load_artifacts(path), tmp_path / "store.db"


class Spy:
    """The ranker, keeping each X it was given and the probabilities it gave back."""

    def __init__(self, model):
        self.model, self.calls = model, []

    def predict_proba(self, X):
        out = self.model.predict_proba(X)
        self.calls.append((np.array(X, dtype=np.float64), out[:, 1].copy()))
        return out


def watched(state, now):
    """The WATCHED features of a user's state, as the request log holds them (nan as None)."""
    values = {"user_count": state.count, "user_mean_rating": state.rating_sum / state.count if state.count else None,
              "days_since_last": (now - state.last_time) / DAY if state.count else None, "user_age": state.age}
    return {name: values[name] for name in WATCHED}


def test_serving_matches_training(served, monkeypatch):
    data, t_test, stage, ranker, art, db = served
    art = dataclasses.replace(art, ranker=Spy(art.ranker))
    users = sorted({int(u) for u in data.user[data.time >= t_test]})[:25]
    offline = pipeline.rank_users(stage, ranker, users, 10, {**pipeline.SETTINGS, "candidates": SMALL["candidates"]})
    sources, mf_score, tower_score = pipeline.scorers(stage, users)
    cands = candidate_lists(users, sources, stage.seen, SMALL["candidates"])

    def rows(u, now):
        return build_rows({u: cands[u]}, stage.user_states, stage.item_states, now, mf_score, tower_score)[0]

    conn = store.connect(db)
    for u in users:
        got = recommend_for(conn, art, u, 10, t_test)
        online = [r["item"] for r in got]
        assert online == offline["ranker"][u], (
            f"user {u}: the service and the pipeline ranked differently (training-serving skew)")
        X = art.ranker.calls[-1][0]
        assert X.shape == rows(u, t_test).shape and np.allclose(X, rows(u, t_test), equal_nan=True, atol=1e-6), (
            f"user {u}: the ranker's rows differ from the pipeline's: the same candidates, from the sources in "
            "the same order (popularity, the factors, the towers), and the same features")
        assert all(type(r["item"]) is int and type(r["score"]) is float for r in got), (
            "each item a Python int and each score a Python float (.tolist()), not NumPy values: the service "
            "sends them as JSON, which has no NumPy integers")
        assert [r["score"] for r in got] == sorted(art.ranker.calls[-1][1], reverse=True)[:10], (
            "each score is the ranker's probability for its movie (predict_proba's second column)")
    logged = conn.execute("SELECT time, user_id, features, items FROM requests ORDER BY id").fetchall()
    assert len(logged) == len(users), "every answer is logged"
    for (when, user, features, items), u in zip(logged, users):
        assert (when, user) == (t_test, u), "each log entry has the request's time (now) and its user"
        assert json.loads(items) == offline["ranker"][u], "the log holds exactly the movies the answer returned"
        want, have = watched(store.read_user(conn, u), t_test), json.loads(features)
        assert set(have) == set(want) and all(
            have[k] == want[k] if want[k] is None else math.isclose(have[k], want[k]) for k in want), (
            f"the log holds the user's own WATCHED features at now: {have} should be {want}")
    three = recommend_for(conn, art, users[0], 3, t_test)
    assert [r["item"] for r in three] == offline["ranker"][users[0]][:3]
    assert json.loads(conn.execute("SELECT items FROM requests ORDER BY id DESC").fetchone()[0]) == [
        r["item"] for r in three], "with k = 3, the log holds the 3 movies returned"
    recommend_for(conn, dataclasses.replace(art, meta={**art.meta, "candidates": 4}), users[0], 10, t_test)
    assert len(art.ranker.calls[-1][0]) == 4 * (3 if users[0] in art.mf_users else 2), (
        "art.meta says how many candidates each source gives: the number the ranker was trained with")
    with pytest.raises(KeyError):
        recommend_for(conn, art, 99_999, 10, t_test)
    assert not conn.in_transaction, "an unknown user still ends the read transaction"
    week, warm = t_test + 7 * DAY, next(u for u in users if stage.user_states[u].count)
    recommend_for(conn, art, warm, 10, week)
    assert np.allclose(art.ranker.calls[-1][0], rows(warm, week), equal_nan=True, atol=1e-6), (
        "a week later, the features are a week older: build the rows at now, the time of the request")
    for name in ("read_user", "read_items", "seen_items"):
        assert getattr(serve, name) is getattr(store, name)  # the spy below patches both

    # A user the models never saw rates a movie live: still unknown to the factors and the towers.
    cold = next(u for u in range(1, data.n_users + 1) if u not in art.mf_users)
    movie = int(np.argmax(stage.counts))
    store.record_rating(conn, cold, movie, 5, t_test - 60)
    user, items, seen = store.read_user(conn, cold), store.read_items(conn), store.seen_items(conn, cold)
    live = dataclasses.replace(stage, counts=np.array([it.count for it in items], dtype=np.float64),
                               user_states={cold: user}, item_states=items, seen={cold: seen})
    sources, mf_score, tower_score = pipeline.scorers(live, [cold])
    cands = candidate_lists([cold], sources, live.seen, art.meta["candidates"])
    want = build_rows(cands, live.user_states, live.item_states, t_test, mf_score, tower_score)[0]
    recommend_for(conn, art, cold, 10, t_test)
    X = art.ranker.calls[-1][0]
    assert np.isnan(X[:, FEATURES.index("mf_score")]).all(), (
        f"user {cold} rated live, but the factorization never saw them: no factor score (nan). "
        "art.mf_users says who has factors, not the store's count")
    assert X.shape == want.shape and np.allclose(X, want, equal_nan=True, atol=1e-6), (
        f"user {cold}: the ranker's rows differ from the pipeline's for a user the models never saw. The towers "
        "score them as id 0, from their features, and the candidates come from popularity and the towers")

    # The user, the movies and the seen set come from one moment, even when a rating lands in between.
    u, reads = users[1], {}
    unseen = next(i for i in range(1, data.n_items + 1) if i not in store.seen_items(conn, u))
    real = {name: getattr(store, name) for name in ("read_user", "read_items", "seen_items")}
    user_before, item_before = store.read_user(conn, u).count, store.read_item(conn, unseen).count

    def spy(name):
        def read(c, *args):
            if reads and "written" not in reads:
                reads["written"] = True
                writer = sqlite3.connect(db, isolation_level=None, timeout=0.2)
                try:  # a rating from another connection, between the first read and the second
                    writer.execute("BEGIN IMMEDIATE")
                    writer.execute("UPDATE users SET count = count + 1 WHERE user_id = ?", (u,))
                    writer.execute("UPDATE items SET count = count + 1 WHERE item_id = ?", (unseen,))
                    writer.execute("INSERT INTO ratings VALUES (?, ?, 4, ?)", (u, unseen, t_test))
                    writer.execute("COMMIT")
                except sqlite3.OperationalError:
                    pass  # a reader that took the write lock: nothing can land between its reads
                finally:
                    writer.close()
            reads[name] = real[name](c, *args)
            return reads[name]
        return read

    for name in real:
        monkeypatch.setattr(serve, name, spy(name))
        monkeypatch.setattr(store, name, spy(name))
    recommend_for(conn, art, u, 10, t_test)
    assert set(reads) >= set(real), f"read with read_user, read_items and seen_items: only {sorted(reads)}"
    assert len(reads["seen_items"]) == reads["read_user"].count, (
        "the user and the movies they've rated were read at different moments: a rating written between the "
        "reads showed in one and not the other. Read all three inside one transaction (BEGIN ... COMMIT)")
    assert reads["read_items"][unseen].count - item_before == reads["read_user"].count - user_before, (
        "the movies were read at another moment than the user: read_items belongs inside the transaction too")
    assert not conn.in_transaction, "end the read transaction (COMMIT) before returning"
    conn.close()


def test_the_service(served, monkeypatch):
    data, t_test, _, _, art, db = served
    now, opened, real_connect = {"t": t_test}, [], store.connect

    def connect(path):
        opened.append(real_connect(path))
        return opened[-1]

    monkeypatch.setattr(store, "connect", connect)
    client = TestClient(create_app(art, db, clock=lambda: now["t"]))
    assert client.get("/health").json() == {"status": "ok", "model": art.name}, (
        "the model is the saved set's folder, which switch_to takes")
    nothing = client.get("/drift")
    assert nothing.status_code == 200 and nothing.json()["user_age"] == {"psi": None, "status": "no data", "n": 0}, (
        nothing.text)
    u = int(data.user[data.time < t_test][0])
    first = client.get(f"/recommendations/{u}?k=5").json()
    assert first["model"] == art.name, "each answer names the model that made it"
    items = [r["item"] for r in first["items"]]
    scores = [r["score"] for r in first["items"]]
    assert len(items) == 5 and scores == sorted(scores, reverse=True)
    conn = real_connect(db)
    assert not set(items) & store.seen_items(conn, u), "never recommend what the user has rated"
    count = store.read_user(conn, u).count
    created = client.post("/ratings", json={"user": u, "item": items[0], "rating": 5})
    assert created.status_code == 201 and created.json()["user_count"] == count + 1
    again = [r["item"] for r in client.get(f"/recommendations/{u}?k=5").json()["items"]]
    assert items[0] not in again, "the rating is seen at once: online features"
    repeat = client.post("/ratings", json={"user": u, "item": items[0], "rating": 4})
    assert repeat.status_code == 409 and repeat.json()["detail"]["code"] == "already_rated"
    for stars in (0, 6):
        assert client.post("/ratings", json={"user": u, "item": items[1], "rating": stars}).status_code == 422
    for body, code in [({"user": 99_999, "item": items[1], "rating": 4}, "unknown_user"),
                       ({"user": u, "item": 99_999, "rating": 4}, "unknown_movie")]:
        answer = client.post("/ratings", json=body)
        assert (answer.status_code, answer.json()["detail"]["code"]) == (404, code), answer.text
    future = client.post("/ratings", json={"user": u, "item": items[1], "rating": 3, "time": t_test + 1})
    assert (future.status_code, future.json()["detail"]["code"]) == (422, "future_time")
    good = {"user": u, "item": items[1], "rating": 3}
    for field, value in [("time", "NaN"), ("user", "Infinity"), ("user", '"\\ud800"'), ("item", "1" + "0" * 30), ("time", "-5")]:
        body = json.dumps(good)[:-1] + f', "{field}": {value}}}'
        answer = client.post("/ratings", content=body, headers={"content-type": "application/json"})
        assert answer.status_code == 422 and answer.json()["detail"][0]["loc"][-1] == field, (field, value, answer.text)
    assert [client.get(path).status_code for path in (f"/recommendations/{10**30}", f"/drift?since={10**30}")] == [422, 422]
    timed = client.post("/ratings", json={"user": u, "item": items[1], "rating": 3, "time": t_test - 777})
    assert timed.status_code == 201
    assert conn.execute("SELECT rating, time FROM ratings WHERE user_id = ? AND item_id = ?", (u, items[1])).fetchone() == (
        3, t_test - 777), "a rating sent with a time is stored at that time"
    assert store.read_user(conn, u).last_time == t_test, "a late rating doesn't move last_time back"
    unseen = [i for i in range(1, data.n_items + 1) if i not in store.seen_items(conn, u)]
    for item, when in zip(unseen, (0, t_test)):
        assert client.post("/ratings", json={"user": u, "item": item, "rating": 3, "time": when}).status_code == 201
        assert conn.execute("SELECT time FROM ratings WHERE user_id = ? AND item_id = ?", (u, item)).fetchone() == (when,)
    assert client.get("/recommendations/99999").status_code == 404
    assert [client.get(f"/recommendations/{u}?k={k}").status_code for k in (0, 1, 100, 101)] == [422, 200, 200, 422]
    now["t"] = t_test + 3600
    assert len(client.get(f"/recommendations/{u}").json()["items"]) == 10, "ten movies unless k says otherwise"
    drift = client.get("/drift").json()
    assert set(drift) == {"user_count", "user_mean_rating", "days_since_last", "user_age"}
    assert (drift["user_age"]["n"], drift["user_age"]["status"]) == (5, "too few")
    assert client.get(f"/drift?since={t_test + 3600}").json()["user_age"]["n"] == 1, (
        "since: only requests from then on, one at since included")
    for i in range(1, data.n_items + 1):
        if i not in store.seen_items(conn, u):
            store.record_rating(conn, u, i, 3, t_test)
    n = conn.execute("SELECT count(*) FROM requests").fetchone()
    assert client.get(f"/recommendations/{u}").json()["items"] == [], "a user who has rated every movie: nothing left"
    assert conn.execute("SELECT count(*) FROM requests").fetchone() == n, "and nothing to log"
    monkeypatch.setattr("service.recommend_for", lambda *args: {}["a bug"])
    with pytest.raises(KeyError, match="a bug"):
        client.get(f"/recommendations/{u}")  # not a 404: the user exists
    conn.close()
    left_open = [c for c in opened if is_open(c)]
    assert opened and not left_open, f"{len(left_open)} of {len(opened)} requests left their connection open"


def is_open(conn):
    try:
        conn.execute("SELECT 1")
        return True
    except sqlite3.ProgrammingError:
        return False


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_it_answers_on_a_real_port(served, saved, trained, monkeypatch):
    _, t_test, stage, ranker, art, db = served
    rows = trained[5]
    files = ["features.npz", "meta.json", "mf.npz", "ranker.pkl", "reference.json", "towers.pt"]
    first = (saved / "current").read_text()
    unknown = sorted(set(range(1, stage.data.n_items + 1)) - stage.known_items)
    assert unknown and torch.allclose(art.item_vectors[unknown], art.towers.item_vectors(
        torch.zeros(len(unknown), dtype=torch.long), torch.from_numpy(stage.ifeat[unknown])).detach(), atol=1e-6), (
        "a movie the towers never trained on is served as id 0, from its features")
    per_user = rows[0][np.unique(rows[2], return_index=True)[1]]
    assert art.reference == json.loads(json.dumps(pipeline.reference(per_user))), (
        "the drift reference counts each user once, from the user's first row")
    other = dataclasses.replace(stage, mf=dataclasses.replace(stage.mf, P=stage.mf.P + 1))
    synced, real_fsync = [], pipeline.os.fsync
    monkeypatch.setattr(pipeline.os, "fsync", lambda fd: (synced.append(pipeline.os.fstat(fd).st_ino), real_fsync(fd))[1])
    second = pipeline.save(other, ranker, rows, saved, "test", SMALL)
    monkeypatch.undo()
    assert len(synced) >= 10, "save syncs each of the six files, the new folder, and current, each with its folder"
    assert synced[-1] == saved.stat().st_ino, "the switch isn't on disk until the folder that holds current is synced"
    assert (saved / "current").read_text() == second != first
    interrupted, names = threading.Event(), []

    def overlapping(source, target, real=pipeline.os.replace):  # another switch runs in the middle of this one
        names.append(str(source))
        if not interrupted.is_set():
            interrupted.set()
            pipeline.switch_to(saved, first)
        return real(source, target)

    monkeypatch.setattr(pipeline.os, "replace", overlapping)
    pipeline.switch_to(saved, second)
    monkeypatch.undo()
    assert len(set(names)) == 2 and (saved / "current").read_text() == second, "two switches at once: the last one wins, whole"
    assert np.array_equal(load_artifacts(saved).P, stage.mf.P + 1), "load_artifacts loads the set current names"
    for name in (first, second):
        assert sorted(p.name for p in (saved / name).iterdir()) == files, "each set holds its six files and nothing else"

    def dies_halfway(obj, f):
        f.write(b"x" * 100)
        raise OSError("disk full")

    monkeypatch.setattr(pipeline.pickle, "dump", dies_halfway)
    with pytest.raises(OSError):
        pipeline.save(stage, ranker, rows, saved, "test", SMALL)
    monkeypatch.undo()
    assert sorted(p.name for p in saved.iterdir()) == sorted(["current", first, second]), (
        "a failed save leaves no file or folder behind")
    loaded = load_artifacts(saved)
    assert np.array_equal(loaded.P, stage.mf.P + 1) and loaded.meta["version"] == "test", (
        "after a failed save, everything loaded is the last whole set's")
    meta = json.loads((saved / second / "meta.json").read_text())
    (saved / second / "meta.json").write_text(json.dumps({**meta, "features": FEATURES[::-1]}))
    with pytest.raises(ValueError, match="features"):
        load_artifacts(saved)
    pipeline.switch_to(saved, first)  # a rollback
    assert np.array_equal(load_artifacts(saved).P, stage.mf.P)
    with pytest.raises(FileNotFoundError):
        pipeline.switch_to(saved, "nothing-here")
    assert (saved / "current").read_text() == first
    port = free_port()
    server = uvicorn.Server(uvicorn.Config(create_app(art, db), host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        deadline = time.monotonic() + 10
        while not server.started and time.monotonic() < deadline:
            time.sleep(0.05)
        assert server.started, "the server didn't start within 10 s"
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=5) as r:
            assert r.status == 200
    finally:
        server.should_exit = True
        thread.join(10)
    assert not thread.is_alive()
