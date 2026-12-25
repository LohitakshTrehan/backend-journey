"""Two towers in PyTorch (Chapter 55): one network turns a user into a vector, another a movie, and
a movie's score for a user is the two vectors' dot product.

Each tower reads an id embedding and features. Id 0 is "unknown": training swaps a tenth of the ids
for 0 at random, so the 0 rows learn what an average user or movie looks like, and a user or movie
the model never saw is still scored, from its features alone.
"""

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

AGE_EDGES = [18, 25, 35, 45, 50, 56]
YEAR_EDGES = [1960, 1970, 1980, 1990, 1995, 1996, 1997, 1998]


def one_hot(index, size):
    out = np.zeros((len(index), size), dtype=np.float32)
    out[np.arange(len(index)), index] = 1
    return out


def user_features(data):
    """(n_users + 1, 29) float32: an age band (7), female (1) and the occupation (21). Complete."""
    age = one_hot(np.searchsorted(AGE_EDGES, data.age, side="right"), len(AGE_EDGES) + 1)
    female = data.female[:, None].astype(np.float32)
    occupation = one_hot(data.occupation, 21)
    return np.concatenate([age, female, occupation], axis=1)


def item_features(data):
    """(n_items + 1, 29) float32: the 19 genres and a release-year band (9, plus 1 for unknown). Complete."""
    band = np.where(data.year > 0, np.searchsorted(YEAR_EDGES, data.year, side="right"), len(YEAR_EDGES) + 1)
    return np.concatenate([data.genres.astype(np.float32), one_hot(band, len(YEAR_EDGES) + 2)], axis=1)


class TwoTower(nn.Module):
    """The user tower and the movie tower. Each: an embedding of the id, joined to the features, then
    a Linear to hidden, ReLU and a Linear to dim; its output is scaled to length 1."""

    def __init__(self, n_users, n_items, user_dim, item_dim, dim=32, hidden=64):
        super().__init__()
        self.user_emb = nn.Embedding(n_users + 1, dim)
        self.item_emb = nn.Embedding(n_items + 1, dim)
        self.user_mlp = nn.Sequential(nn.Linear(dim + user_dim, hidden), nn.ReLU(), nn.Linear(hidden, dim))
        self.item_mlp = nn.Sequential(nn.Linear(dim + item_dim, hidden), nn.ReLU(), nn.Linear(hidden, dim))

    def user_vectors(self, ids, feats):
        """ids (B,) int64 and feats (B, user_dim) float32 to (B, dim) vectors of length 1:
        concatenate user_emb(ids) and feats, run user_mlp, then F.normalize along the last axis."""
        return F.normalize(self.user_mlp(torch.cat([self.user_emb(ids), feats], dim=1)), dim=-1)

    def item_vectors(self, ids, feats):
        """The same for movies: concatenate item_emb(ids) and feats (B, item_dim), run item_mlp, then
        F.normalize along the last axis."""
        return F.normalize(self.item_mlp(torch.cat([self.item_emb(ids), feats], dim=1)), dim=-1)


def in_batch_loss(user_vecs, item_vecs, item_ids, temperature=0.1, log_q=None):
    """The in-batch softmax loss: each row's own movie against every other movie in the batch.

    user_vecs and item_vecs are (B, dim), row r a user and the movie they rated. logits =
    user_vecs @ item_vecs.T / temperature, (B, B): row r's correct column is r. The other columns
    are the batch's other movies, so a popular movie turns up as a wrong answer far more often than
    a rare one, and the model learns to rank popular movies too low. log_q, when given, holds each
    movie's log share of the training ratings (indexed by id): subtract log_q[item_ids[c]] from every
    logit in column c (the logQ correction). A popular movie can also appear twice in a batch, and
    must not count as a wrong answer for a row whose own movie it is: set logits[r, c] to -inf
    wherever c != r but item_ids[c] == item_ids[r]. Return the mean cross-entropy of the rows
    against labels 0 to B - 1.
    """
    logits = user_vecs @ item_vecs.T / temperature
    if log_q is not None:
        logits = logits - log_q[item_ids][None, :]
    same = item_ids[None, :] == item_ids[:, None]
    same.fill_diagonal_(False)
    logits = logits.masked_fill(same, float("-inf"))
    return F.cross_entropy(logits, torch.arange(len(item_ids)))


def fit_towers(train, ufeat, ifeat, n_users, n_items, epochs=10, batch_size=256, lr=3e-3, temperature=0.1,
               id_dropout=0.1, seed=0, correct=True):
    """Trains a TwoTower on train's ratings with Adam; returns (model, history). Complete.

    Each batch swaps each user and movie id for 0 with probability id_dropout (so the unknown rows
    learn), then minimizes in_batch_loss, with the logQ correction from each movie's share of the
    training ratings (unless correct is False, for the experiment that compares). history holds each
    epoch's mean loss.
    """
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    model = TwoTower(n_users, n_items, ufeat.shape[1], ifeat.shape[1])
    opt = torch.optim.Adam(model.parameters(), lr=lr)
    uf, itf = torch.from_numpy(ufeat), torch.from_numpy(ifeat)
    users, items = torch.from_numpy(train.user), torch.from_numpy(train.item)
    share = np.bincount(train.item, minlength=n_items + 1) / len(train.item)
    log_q = torch.tensor(np.log(np.maximum(share, 1e-12)), dtype=torch.float32)
    history = []
    for _ in range(epochs):
        order = torch.from_numpy(rng.permutation(len(users)))
        losses = []
        for start in range(0, len(order), batch_size):
            rows = order[start:start + batch_size]
            u, i = users[rows], items[rows]
            keep_u = torch.from_numpy(rng.random(len(rows)) >= id_dropout)
            keep_i = torch.from_numpy(rng.random(len(rows)) >= id_dropout)
            uv = model.user_vectors(torch.where(keep_u, u, 0), uf[u])
            iv = model.item_vectors(torch.where(keep_i, i, 0), itf[i])
            loss = in_batch_loss(uv, iv, i, temperature, log_q if correct else None)
            opt.zero_grad()
            loss.backward()
            opt.step()
            losses.append(loss.item())
        history.append(float(np.mean(losses)))
    return model, history


@torch.no_grad()
def tower_scores(model, user_ids, known_users, ufeat, ifeat, known_items):
    """Scores of every movie for each user: (len(user_ids), n_items + 1). Complete.

    A user not in known_users (no ratings in the training data) is scored as id 0, from features
    alone; so is a movie not in known_items.
    """
    model.eval()
    ids = np.array([u if u in known_users else 0 for u in user_ids], dtype=np.int64)
    uv = model.user_vectors(torch.from_numpy(ids), torch.from_numpy(ufeat[user_ids]))
    all_items = np.arange(ifeat.shape[0])
    item_ids = np.array([i if i in known_items else 0 for i in all_items], dtype=np.int64)
    iv = model.item_vectors(torch.from_numpy(item_ids), torch.from_numpy(ifeat))
    return (uv @ iv.T).numpy()
