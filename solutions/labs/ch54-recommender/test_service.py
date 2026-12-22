import socket
import threading
import time
import urllib.request

import pytest
import uvicorn
from fastapi.testclient import TestClient

import pipeline
import store
from features import replay
from serve import load_artifacts, recommend_for
from service import create_app


@pytest.fixture
def served(trained, saved, tmp_path):
    data, _, t_test, stage, ranker, rows = trained
    path = saved
    users, items = replay(data, t_test)
    store.create(tmp_path / "store.db", data, users, items, t_test).close()
    return data, t_test, stage, ranker, load_artifacts(path), tmp_path / "store.db"


def test_serving_matches_training(served):
    data, t_test, stage, ranker, art, db = served
    users = sorted({int(u) for u in data.user[data.time >= t_test]})[:25]
    offline = pipeline.rank_users(stage, ranker, users, 10, {**pipeline.SETTINGS, "candidates": 30})["ranker"]
    conn = store.connect(db)
    for u in users:
        online = [r["item"] for r in recommend_for(conn, art, u, 10, t_test)]
        assert online == offline[u], f"user {u}: the service and the pipeline ranked differently (training-serving skew)"
    logged = conn.execute("SELECT COUNT(*) FROM requests").fetchone()[0]
    assert logged == len(users), "every answer is logged"


def test_the_service(served):
    data, t_test, _, _, art, db = served
    client = TestClient(create_app(art, db, clock=lambda: t_test))
    assert client.get("/health").json()["status"] == "ok"
    u = int(data.user[data.time < t_test][0])
    first = client.get(f"/recommendations/{u}?k=5").json()
    items = [r["item"] for r in first["items"]]
    scores = [r["score"] for r in first["items"]]
    assert len(items) == 5 and scores == sorted(scores, reverse=True)
    conn = store.connect(db)
    assert not set(items) & store.seen_items(conn, u), "never recommend what the user has rated"
    count = store.read_user(conn, u).count
    created = client.post("/ratings", json={"user": u, "item": items[0], "rating": 5})
    assert created.status_code == 201 and created.json()["user_count"] == count + 1
    again = [r["item"] for r in client.get(f"/recommendations/{u}?k=5").json()["items"]]
    assert items[0] not in again, "the rating is seen at once: online features"
    assert client.post("/ratings", json={"user": u, "item": items[0], "rating": 4}).status_code == 409
    assert client.post("/ratings", json={"user": u, "item": items[1], "rating": 6}).status_code == 422
    assert client.get("/recommendations/99999").status_code == 404
    drift = client.get("/drift").json()
    assert set(drift) == {"user_count", "user_mean_rating", "days_since_last", "user_age"}
    assert drift["user_age"]["n"] == 2


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_it_answers_on_a_real_port(served):
    _, t_test, _, _, art, db = served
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
