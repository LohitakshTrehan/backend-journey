"""Chapter 54's experiments on MovieLens 100K. Complete: run them once your tests pass and fetch.py has run.

    uv run python experiments.py look        # the data, its sessions, and the three time windows
    uv run python experiments.py leak        # a random split against a split by time
    uv run python experiments.py towers      # two towers with and without the logQ correction
    uv run python experiments.py candidates  # how many of the test movies each source's candidates hold
    uv run python experiments.py rank        # every method, for users with and without history
    uv run python experiments.py importance  # which features the ranker leans on
    uv run python experiments.py serve       # the service on a real port, replaying the test window
    uv run python experiments.py drift       # the drift check on normal and on shifted traffic
    uv run python experiments.py all

Each experiment prints Markdown tables: copy them into notes/ch54.md.
"""

import functools
import math
import pathlib
import socket
import statistics
import sys
import threading
import time

import httpx2
import numpy as np
import uvicorn
from sklearn.inspection import permutation_importance

import pipeline
import store
from data import DAY, load_movielens
from features import FEATURES, replay
from metrics import score
from ranker import build_rows, candidate_lists
from serve import load_artifacts
from service import create_app
from split import cutoff, random_split, recommend_popular, seen, top_k, truth, window
from towers import fit_towers, item_features, tower_scores, user_features

LAB = pathlib.Path(__file__).resolve().parent


def table(header, rows):
    print("| " + " | ".join(header) + " |")
    print("| " + " | ".join("---" for _ in header) + " |")
    for row in rows:
        print("| " + " | ".join(str(c) for c in row) + " |")
    print()


def day(t):
    return time.strftime("%Y-%m-%d", time.gmtime(t))


@functools.cache
def windows():
    data = load_movielens()
    return data, cutoff(data.time, 0.6), cutoff(data.time, 0.8)


@functools.cache
def trained():
    data, t_label, t_test = windows()
    began = time.perf_counter()
    ranker, rows = pipeline.train_ranker(data, t_label, t_test)
    stage = pipeline.fit_stage(data, t_test)
    print(f"(trained in {time.perf_counter() - began:.0f} s)\n", file=sys.stderr)
    return ranker, rows, stage


def look():
    data, t_label, t_test = windows()
    spans = np.array([(data.time[data.user == u].max() - data.time[data.user == u].min()) / DAY
                      for u in range(1, data.n_users + 1)])
    print(f"{len(data.time):,} ratings from {data.n_users:,} users on {data.n_items:,} movies, "
          f"{day(data.time.min())} to {day(data.time.max())}; each user rated {int(np.bincount(data.user)[1:].min())} "
          f"to {int(np.bincount(data.user)[1:].max())} movies. {np.mean(spans < 1):.0%} of users rated everything "
          f"within one day; the median user's ratings span {np.median(spans) * 24 * 60:.0f} minutes.\n")
    rows = []
    for name, lo, hi in [("Candidates train", None, t_label), ("Ranker labels", t_label, t_test), ("Test", t_test, None)]:
        w = window(data, lo, hi)
        before = set(window(data, end=lo).user.tolist()) if lo else set()
        users = set(w.user.tolist())
        rows.append([name, day(w.time.min()), day(w.time.max()), f"{len(w.time):,}", f"{len(users):,}",
                     f"{len(users & before):,}" if lo else ""])
    table(["Window", "From", "To", "Ratings", "Users", "Users with earlier ratings"], rows)
    counts = np.bincount(data.item, minlength=data.n_items + 1)[1:]
    top = np.sort(counts)[::-1]
    print(f"The 100 most-rated movies hold {top[:100].sum() / counts.sum():.0%} of all ratings; "
          f"{np.mean(counts < 5):.0%} of movies have fewer than 5.\n")


def leak():
    data, _, t_test = windows()
    rows = []
    splits = [("Random 20%", *random_split(data, 0.2, seed=0)),
              ("Last 20% by time", window(data, end=t_test), window(data, start=t_test))]
    for name, train, test in splits:
        want = truth(train, test)
        mf, _ = pipeline.fit_bpr(train, data.n_users, data.n_items, dim=32, epochs=40, seed=0)
        known = set(train.user.tolist())
        before = seen(train)
        popular = recommend_popular(train, want, 10)
        mf_recs = {u: top_k(mf.scores(u), before.get(u, set()), 10) if u in known else popular[u] for u in want}
        rows.append([name, f"{len(want):,}", f"{sum(u in known for u in want):,}",
                     f"{score(popular, want)['recall@10']:.3f}", f"{score(mf_recs, want)['recall@10']:.3f}"])
    table(["Split", "Test users", "With history", "Popularity recall@10", "Factorization recall@10"], rows)


def towers():
    data, _, t_test = windows()
    train, test = window(data, end=t_test), window(data, start=t_test)
    want = truth(train, test)
    known, before = set(train.user.tolist()), seen(train)
    uf, itf = user_features(data), item_features(data)
    top100 = set(np.argsort(-np.bincount(train.item, minlength=data.n_items + 1), kind="stable")[:100].tolist())
    rows = []
    for correct in (False, True):
        model, _ = fit_towers(train, uf, itf, data.n_users, data.n_items, epochs=pipeline.SETTINGS["tower_epochs"],
                              correct=correct)
        users = sorted(want)
        scores = tower_scores(model, users, known, uf, itf, set(train.item.tolist()))
        recs = {u: top_k(scores[k], before.get(u, set()), 10) for k, u in enumerate(users)}
        popular_share = np.mean([np.mean([i in top100 for i in recs[u]]) for u in users])
        out = [score(recs, {u: want[u] for u in users if (u in known) == warm})["recall@10"] for warm in (True, False)]
        rows.append(["With logQ" if correct else "Without", f"{out[0]:.3f}", f"{out[1]:.3f}", f"{popular_share:.0%}"])
    table(["Two towers", "Recall@10, warm users", "Recall@10, cold users", "Recommendations among the 100 most-rated"], rows)


def candidates():
    _, _, stage = trained()
    data, _, t_test = windows()
    want = truth(window(data, end=t_test), window(data, start=t_test))
    users = sorted(want)
    sources, _, _ = pipeline.scorers(stage, users)
    rows = []
    for name, picked in [("Popularity", [sources[0]]), ("Factorization", [sources[1]]), ("Towers", [sources[2]]),
                         ("All three", sources)]:
        for group, members in [("warm", [u for u in users if u in stage.mf_users]),
                               ("cold", [u for u in users if u not in stage.mf_users])]:
            cands = candidate_lists(members, picked, stage.seen, 50)
            found = [len(set(cands[u]) & want[u]) / len(want[u]) for u in members]
            rows.append([name, group, f"{statistics.mean(len(cands[u]) for u in members):.0f}", f"{statistics.mean(found):.3f}"])
    table(["Source", "Users", "Candidates each", "Share of test movies among them"], rows)


def rank():
    ranker, _, stage = trained()
    data, _, t_test = windows()
    result = pipeline.evaluate(stage, ranker, window(data, start=t_test))
    rows = []
    for method, groups in result.items():
        for group in ("all", "warm", "cold"):
            r = groups[group]
            rows.append([method, group, r["users"], f"{r['recall@10']:.3f}", f"{r['ndcg@10']:.3f}", f"{r['mrr']:.3f}"])
    table(["Method", "Users", "Count", "Recall@10", "nDCG@10", "MRR"], rows)


def importance():
    ranker, _, stage = trained()
    data, _, t_test = windows()
    want = truth(window(data, end=t_test), window(data, start=t_test))
    users = sorted(want)
    sources, mf_score, tower_score = pipeline.scorers(stage, users)
    cands = candidate_lists(users, sources, stage.seen, pipeline.SETTINGS["candidates"])
    X, y, _, _ = build_rows(cands, stage.user_states, stage.item_states, t_test, mf_score, tower_score, want)
    result = permutation_importance(ranker, X, y, scoring="roc_auc", n_repeats=5, random_state=0)
    order = np.argsort(-result.importances_mean)
    base = ranker.predict_proba(X)[:, 1]
    from sklearn.metrics import roc_auc_score
    print(f"Test candidates: {len(y):,} rows, {y.mean():.1%} rated; the ranker's AUC on them is {roc_auc_score(y, base):.3f}.\n")
    table(["Feature", "AUC lost when shuffled"],
          [[FEATURES[i], f"{result.importances_mean[i]:.4f}"] for i in order])


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def serving(stage_now, path):
    """Saves the artifacts and a fresh store, and starts the service on a free port, its clock under
    our control (a replay must run at the events' times, not today's)."""
    ranker, rows, stage = trained()
    data, _, t_test = windows()
    pipeline.save(stage, ranker, rows, path / "artifacts", "experiment")
    users, items = replay(data, t_test)
    db = path / "store.db"
    for stale in (db, db.with_name("store.db-wal"), db.with_name("store.db-shm")):
        stale.unlink(missing_ok=True)
    store.create(db, data, users, items, t_test).close()
    clock = {"now": t_test}
    app = create_app(load_artifacts(path / "artifacts"), db, clock=lambda: clock["now"])
    port = free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.05)
    return server, thread, f"http://127.0.0.1:{port}", clock, db


def serve():
    data, _, t_test = windows()
    test = window(data, start=t_test)
    path = LAB / "experiment-serve"
    path.mkdir(exist_ok=True)
    rows = []
    for live in (False, True):
        server, thread, url, clock, db = serving(t_test, path)
        get_ms, post_ms, hits = [], [], {"warm": [], "cold": []}
        known = trained()[2].mf_users
        with httpx2.Client(base_url=url, timeout=10) as client:
            for n, (u, i, r, t) in enumerate(zip(test.user.tolist(), test.item.tolist(), test.rating.tolist(),
                                                 test.time.tolist())):
                clock["now"] = t
                if n % 10 == 0:
                    began = time.perf_counter()
                    got = client.get(f"/recommendations/{u}", params={"k": 10}).json()
                    get_ms.append((time.perf_counter() - began) * 1000)
                    hits["warm" if u in known else "cold"].append(i in {x["item"] for x in got["items"]})
                if live:
                    began = time.perf_counter()
                    client.post("/ratings", json={"user": u, "item": i, "rating": r, "time": t}).raise_for_status()
                    post_ms.append((time.perf_counter() - began) * 1000)
        server.should_exit = True
        thread.join(10)
        rows.append(["Ratings recorded as they arrive" if live else "Store frozen at the cutoff",
                     len(get_ms), f"{statistics.mean(hits['warm']):.3f}", f"{statistics.mean(hits['cold']):.3f}",
                     f"{np.percentile(get_ms, 50):.1f} / {np.percentile(get_ms, 95):.1f}",
                     f"{np.percentile(post_ms, 50):.1f} / {np.percentile(post_ms, 95):.1f}" if post_ms else ""])
    print(f"Every 10th of the test window's {len(test.time):,} ratings asks for 10 movies first, at the rating's time; "
          "a hit is when the movie the user then rated is among them.\n")
    table(["Store", "Requests", "Hit rate, warm users", "Hit rate, cold users", "GET p50 / p95, ms", "POST p50 / p95, ms"], rows)


def drift():
    data, _, t_test = windows()
    path = LAB / "experiment-drift"
    path.mkdir(exist_ok=True)
    rows = []
    young = set(np.flatnonzero(data.age < 25).tolist())
    test = window(data, start=t_test)
    for name, users in [("Test-window users, in order", test.user.tolist()[::10]),
                        ("Only users under 25", [u for u in test.user.tolist()[::10] if u in young] * 2)]:
        server, thread, url, clock, db = serving(t_test, path)
        with httpx2.Client(base_url=url, timeout=10) as client:
            for u in users:
                client.get(f"/recommendations/{u}")
            report = client.get("/drift").json()
        server.should_exit = True
        thread.join(10)
        for feature, r in report.items():
            rows.append([name, feature, r["n"], f"{r['psi']:.3f}", r["status"]])
    table(["Traffic", "Feature", "Requests", "PSI", "Status"], rows)


EXPERIMENTS = {"look": look, "leak": leak, "towers": towers, "candidates": candidates, "rank": rank, "importance": importance,
               "serve": serve, "drift": drift}

if __name__ == "__main__":
    names = sys.argv[1:] or ["all"]
    if names == ["all"]:
        names = list(EXPERIMENTS)
    for name in names:
        if name not in EXPERIMENTS:
            sys.exit(f"unknown experiment {name}: choose from {', '.join(EXPERIMENTS)} or all")
        print(f"# {name}\n")
        EXPERIMENTS[name]()
