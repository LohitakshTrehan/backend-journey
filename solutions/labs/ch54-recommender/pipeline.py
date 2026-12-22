"""Chapter 54's batch pipeline: train every model as of a moment, then rank, evaluate and save. Complete.

    uv run python pipeline.py   # trains on MovieLens before the test window; writes artifacts/ and store.db

Time runs in three windows. Models that make candidates train on ratings before t_label; the ranker
learns which candidates users went on to rate in [t_label, t_test); then everything but the ranker
retrains on the ratings before t_test, and the test is what users rated from t_test on. No model
ever sees a rating from the window it's judged on (Chapter 49's leaks, in time).
"""

import dataclasses
import json
import math
import os
import pathlib
import pickle

import numpy as np
import torch

from features import FEATURES, replay
from mf import fit_bpr
from ranker import build_rows, candidate_lists, fit_ranker, rerank
from metrics import score
from split import popularity, seen, top_k, truth, window
from towers import fit_towers, item_features, tower_scores, user_features

LAB = pathlib.Path(__file__).resolve().parent


@dataclasses.dataclass
class Stage:
    """Everything trained on the ratings before `now`."""

    now: int
    data: object
    counts: np.ndarray
    mf: object
    mf_users: set
    towers: object
    known_items: set
    ufeat: np.ndarray
    ifeat: np.ndarray
    user_states: list
    item_states: list
    seen: dict


SETTINGS = dict(dim=32, mf_epochs=40, lr=0.05, lam=0.01, tower_epochs=10, candidates=50)


def fit_stage(data, now, settings=SETTINGS, seed=0):
    train = window(data, end=now)
    mf, _ = fit_bpr(train, data.n_users, data.n_items, dim=settings["dim"], epochs=settings["mf_epochs"],
                    lr=settings["lr"], lam=settings["lam"], seed=seed)
    ufeat, ifeat = user_features(data), item_features(data)
    towers, _ = fit_towers(train, ufeat, ifeat, data.n_users, data.n_items, epochs=settings["tower_epochs"], seed=seed)
    user_states, item_states = replay(data, now)
    return Stage(now, data, popularity(train, data.n_items), mf, set(train.user.tolist()), towers,
                 set(train.item.tolist()), ufeat, ifeat, user_states, item_states, seen(train))


def scorers(stage, users):
    """The three candidate sources and the two score lookups, for these users."""
    users = sorted(users)
    towers = tower_scores(stage.towers, users, stage.mf_users, stage.ufeat, stage.ifeat, stage.known_items)
    tower_row = {u: towers[k] for k, u in enumerate(users)}
    counts = stage.counts.copy()
    counts[0] = -math.inf
    sources = [lambda u: counts,
               lambda u: stage.mf.scores(u) if u in stage.mf_users else None,
               lambda u: tower_row[u]]

    def mf_score(u, i):
        return float(stage.mf.P[u] @ stage.mf.Q[i] + stage.mf.b[i]) if u in stage.mf_users else math.nan

    def tower_score(u, i):
        return float(tower_row[u][i])

    return sources, mf_score, tower_score


def rank_users(stage, ranker, users, k=10, settings=SETTINGS):
    """{user: top k movies}, from every method: popularity, mf (popularity for a user it can't
    score), towers, and the ranker over all candidates."""
    sources, mf_score, tower_score = scorers(stage, users)
    out = {name: {} for name in ("popularity", "mf", "towers", "ranker")}
    for u in users:
        exclude = stage.seen.get(u, set())
        out["popularity"][u] = top_k(sources[0](u), exclude, k)
        out["mf"][u] = top_k(sources[1](u), exclude, k) if u in stage.mf_users else out["popularity"][u]
        out["towers"][u] = top_k(sources[2](u), exclude, k)
    if ranker is not None:
        cands = candidate_lists(users, sources, stage.seen, settings["candidates"])
        X, _, row_users, row_items = build_rows(cands, stage.user_states, stage.item_states, stage.now, mf_score,
                                                tower_score)
        out["ranker"] = rerank(ranker.predict_proba(X)[:, 1], row_users, row_items, k)
    return out


def train_ranker(data, t_label, t_test, settings=SETTINGS, seed=0):
    """(ranker, rows): the ranker trained on what label-window users rated among their candidates."""
    stage = fit_stage(data, t_label, settings, seed)
    labels = truth(window(data, end=t_label), window(data, t_label, t_test))
    users = sorted(labels)
    sources, mf_score, tower_score = scorers(stage, users)
    cands = candidate_lists(users, sources, stage.seen, settings["candidates"])
    X, y, row_users, row_items = build_rows(cands, stage.user_states, stage.item_states, t_label, mf_score,
                                            tower_score, labels)
    return fit_ranker(X, y, seed), (X, y, row_users, row_items)


def evaluate(stage, ranker, test, k=10, settings=SETTINGS):
    """{method: {"all", "warm", "cold": metrics.score}}: warm users rated something before the test."""
    want = truth(window(stage.data, end=stage.now), test)
    recs = rank_users(stage, ranker, sorted(want), k, settings)
    out = {}
    for method, lists in recs.items():
        if not lists:
            continue
        out[method] = {}
        for group, users in [("all", want), ("warm", [u for u in want if u in stage.mf_users]),
                             ("cold", [u for u in want if u not in stage.mf_users])]:
            out[method][group] = score(lists, {u: want[u] for u in users}, k)
    return out


def reference(X):
    """The training distribution the service's drift check compares with: user-level features of
    each ranker row's user, one value per user (from the first row of each)."""
    from drift import proportions, quantile_edges
    ref = {}
    for name in ("user_count", "user_mean_rating", "days_since_last", "user_age"):
        values = X[:, FEATURES.index(name)]
        edges = quantile_edges(values)
        ref[name] = {"edges": edges.tolist(), "expected": proportions(values, edges).tolist()}
    return ref


def replace_file(target, write):
    """Writes target's new content beside it (write gets the open file), syncs it to disk, then moves
    it into place with os.replace, so a reader finds the old file or the new one, never half of one."""
    target = pathlib.Path(target)
    building = target.with_name(f".{target.name}.building")
    try:
        with open(building, "wb") as f:
            write(f)
            f.flush()
            os.fsync(f.fileno())
        os.replace(building, target)
    finally:
        building.unlink(missing_ok=True)


def save(stage, ranker, ranker_rows, path, version, settings=SETTINGS):
    """Writes the serving artifacts to path: the factors, the towers, the features, the ranker and
    the drift reference, each through replace_file, and meta.json last."""
    path = pathlib.Path(path)
    path.mkdir(parents=True, exist_ok=True)
    user_first = np.unique(ranker_rows[2], return_index=True)[1]
    ref = reference(ranker_rows[0][user_first])
    meta = {"version": version, "trained_until": stage.now, "features": FEATURES, "candidates": settings["candidates"]}
    users = np.array(sorted(stage.mf_users))
    towers = {"state": stage.towers.state_dict(), "n_users": stage.data.n_users, "n_items": stage.data.n_items,
              "known_items": sorted(stage.known_items)}
    replace_file(path / "mf.npz", lambda f: np.savez(f, P=stage.mf.P, Q=stage.mf.Q, b=stage.mf.b, users=users))
    replace_file(path / "towers.pt", lambda f: torch.save(towers, f))
    replace_file(path / "features.npz", lambda f: np.savez(f, ufeat=stage.ufeat, ifeat=stage.ifeat))
    replace_file(path / "ranker.pkl", lambda f: pickle.dump(ranker, f))
    replace_file(path / "reference.json", lambda f: f.write(json.dumps(ref).encode()))
    replace_file(path / "meta.json", lambda f: f.write(json.dumps(meta).encode()))
    folder = os.open(path, os.O_RDONLY)
    try:
        os.fsync(folder)  # the renames themselves, on disk
    finally:
        os.close(folder)


if __name__ == "__main__":
    import store
    from data import load_movielens
    from split import cutoff

    data = load_movielens()
    t_label, t_test = cutoff(data.time, 0.6), cutoff(data.time, 0.8)
    ranker, rows = train_ranker(data, t_label, t_test)
    stage = fit_stage(data, t_test)
    save(stage, ranker, rows, LAB / "artifacts", "movielens-" + str(t_test))
    db = LAB / "store.db"
    store.rebuild(db, data, stage.user_states, stage.item_states, t_test)
    print(f"saved {LAB / 'artifacts'} and {db}: models and features as of {t_test}")
