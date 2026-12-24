"""Chapter 54's serving path: load what the batch pipeline saved, and answer one user at a time."""

import dataclasses
import json
import math
import pathlib
import pickle

import numpy as np
import torch

from features import FEATURES
from ranker import build_rows, candidate_lists, rerank
from store import log_request, read_items, read_user, seen_items
from towers import TwoTower

WATCHED = ["user_count", "user_mean_rating", "days_since_last", "user_age"]


@dataclasses.dataclass
class Artifacts:
    """What the pipeline saved, loaded once when the service starts. Complete."""

    name: str  # the set's folder, which switch_to takes
    P: np.ndarray
    Q: np.ndarray
    b: np.ndarray
    mf_users: set
    towers: TwoTower
    known_items: set
    ufeat: np.ndarray
    item_vectors: torch.Tensor
    ranker: object
    reference: dict
    meta: dict


def load_artifacts(path):
    """Loads the set of artifacts path/current names (pipeline.save wrote it); a ValueError for one
    trained on other features than FEATURES, whose columns would mean something else. Complete. The ranker
    is a pickle: load only files your own pipeline wrote, since unpickling a file from elsewhere can
    run any code in it (as Chapter 52's weights_only guards against); Hard problem 1 exports the
    user tower and the ranker to ONNX instead."""
    path = pathlib.Path(path)
    path = path / (path / "current").read_text().strip()
    meta = json.loads((path / "meta.json").read_text())
    if meta["features"] != FEATURES:
        raise ValueError(f"{path.name} was trained on the features {meta['features']}, and this code builds {FEATURES}")
    mf = np.load(path / "mf.npz")
    saved = torch.load(path / "towers.pt", weights_only=True)
    feats = np.load(path / "features.npz")
    towers = TwoTower(saved["n_users"], saved["n_items"], feats["ufeat"].shape[1], feats["ifeat"].shape[1])
    towers.load_state_dict(saved["state"])
    towers.eval()
    known_items = set(saved["known_items"])
    ids = torch.tensor([i if i in known_items else 0 for i in range(feats["ifeat"].shape[0])])
    with torch.no_grad():
        item_vectors = towers.item_vectors(ids, torch.from_numpy(feats["ifeat"]))
    with open(path / "ranker.pkl", "rb") as f:
        ranker = pickle.load(f)
    return Artifacts(path.name, mf["P"], mf["Q"], mf["b"], set(mf["users"].tolist()), towers, known_items, feats["ufeat"],
                     item_vectors, ranker, json.loads((path / "reference.json").read_text()), meta)


def recommend_for(conn, art, user_id, k, now):
    """The k best movies for one user now, as a list of {"item", "score"}, best first; logs the answer.

    Exactly the training pipeline's steps, on the store's current state: read the user with
    read_user (KeyError if unknown), every movie with read_items and the movies the user has rated
    with seen_items, all three inside one transaction (BEGIN, then COMMIT), so a rating written
    meanwhile shows in all of them or in none. Three candidate sources, in this order: popularity
    (each movie's count, movie 0 at -inf), the factors (Q @ P[u] + b, only for a user in
    art.mf_users) and the towers (art.towers.user_vectors of the user's id, or 0 for a user not in
    art.mf_users, with its row of art.ufeat, times art.item_vectors). Then candidate_lists with
    art.meta["candidates"], build_rows (mf_score nan for a user without factors), the ranker's
    predict_proba, and rerank. Finally log_request with now, the user, the WATCHED features from
    the first row, and the chosen movies. Each "item" is a Python int and each "score" the ranker's
    probability, a Python float. A user with no candidate left, who has rated every movie, gets [],
    and nothing is logged.
    """
    conn.execute("BEGIN")
    try:
        user = read_user(conn, user_id)
        if user is None:
            raise KeyError(f"unknown user {user_id}")
        items = read_items(conn)
        seen = seen_items(conn, user_id)
    finally:
        conn.execute("COMMIT")
    known = user_id in art.mf_users
    counts = np.array([it.count for it in items], dtype=np.float64)
    counts[0] = -math.inf
    with torch.no_grad():
        uv = art.towers.user_vectors(torch.tensor([user_id if known else 0]),
                                     torch.from_numpy(art.ufeat[user_id:user_id + 1]))
        towers = (uv @ art.item_vectors.T)[0].numpy()
    mf_scores = art.Q @ art.P[user_id] + art.b if known else None
    sources = [lambda u: counts, lambda u: mf_scores, lambda u: towers]
    cands = candidate_lists([user_id], sources, {user_id: seen}, art.meta["candidates"])
    X, _, row_users, row_items = build_rows(
        cands, {user_id: user}, items, now,
        lambda u, i: float(mf_scores[i]) if known else math.nan, lambda u, i: float(towers[i]))
    if len(X) == 0:
        return []
    scores = art.ranker.predict_proba(X)[:, 1]
    chosen = rerank(scores, row_users, row_items, k)[user_id]
    by_item = dict(zip(row_items.tolist(), scores.tolist()))
    log_request(conn, now, user_id, {name: float(X[0, FEATURES.index(name)]) for name in WATCHED}, chosen)
    return [{"item": i, "score": by_item[i]} for i in chosen]
