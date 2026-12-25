import math

import numpy as np
import torch
import torch.nn.functional as F

import towers
from conftest import made_up
from metrics import score
from split import recommend_popular, seen, top_k, truth, window
from towers import TwoTower, fit_towers, in_batch_loss, item_features, tower_scores, user_features


def test_in_batch_loss():
    torch.manual_seed(0)
    u, v = F.normalize(torch.randn(4, 8), dim=1), F.normalize(torch.randn(4, 8), dim=1)
    ids = torch.tensor([10, 11, 12, 13])
    logits = u @ v.T / 0.1
    assert torch.isclose(in_batch_loss(u, v, ids, 0.1), F.cross_entropy(logits, torch.arange(4)))
    dup = torch.tensor([10, 11, 10, 13])
    masked = logits.clone()
    masked[0, 2] = masked[2, 0] = -math.inf
    assert torch.isclose(in_batch_loss(u, v, dup, 0.1), F.cross_entropy(masked, torch.arange(4))), (
        "rows 0 and 2 hold the same movie: neither may count the other's column as a wrong answer")
    assert torch.isclose(in_batch_loss(u, v, ids, 0.5), F.cross_entropy(u @ v.T / 0.5, torch.arange(4)))
    assert torch.isclose(in_batch_loss(u[:2], v[:2], ids[:2], 0.1), F.cross_entropy(u[:2] @ v[:2].T / 0.1, torch.arange(2))), (
        "the mean over the rows, whatever the batch size")
    log_q = torch.log(torch.tensor([0.1] * 10 + [0.5, 0.2, 0.05, 0.15]))
    corrected = logits - log_q[ids][None, :]
    assert torch.isclose(in_batch_loss(u, v, ids, 0.1, log_q), F.cross_entropy(corrected, torch.arange(4))), (
        "logQ: subtract each column's movie's log share from that whole column")
    both = logits - log_q[dup][None, :]
    both[0, 2] = both[2, 0] = -math.inf
    assert torch.isclose(in_batch_loss(u, v, dup, 0.1, log_q), F.cross_entropy(both, torch.arange(4)))


def test_tower_vectors():
    data, _, _ = made_up()
    uf, itf = user_features(data), item_features(data)
    assert uf.shape == (data.n_users + 1, 29) and itf.shape == (data.n_items + 1, 29)
    assert np.all(uf[1:, :7].sum(1) == 1) and np.all(uf[1:, 8:].sum(1) == 1), "one age band, one occupation"
    assert np.all(itf[1:, 19:].sum(1) == 1), "one year band"
    assert np.array_equal(uf[:, 7], data.female.astype(np.float32)) and uf[1:, 7].any()
    torch.manual_seed(0)
    model = TwoTower(5, 6, user_dim=3, item_dim=2, dim=8)
    feats = torch.tensor([[1.0, 0, 0], [0, 1.0, 0]])
    uv = model.user_vectors(torch.tensor([0, 0]), feats)
    assert uv.shape == (2, 8) and torch.allclose(uv.norm(dim=1), torch.ones(2))
    assert not torch.allclose(uv[0], uv[1]), "two unknown users with different features get different vectors"
    same = torch.tensor([[1.0, 0, 0], [1.0, 0, 0]])
    uv = model.user_vectors(torch.tensor([1, 2]), same)
    assert not torch.allclose(uv[0], uv[1]), (
        "two users with the same features and different ids get different vectors: the user tower reads user_emb(ids)")
    iv = model.item_vectors(torch.tensor([0, 0]), torch.tensor([[0.5, 0.5], [1.0, 0.0]]))
    assert iv.shape == (2, 8) and torch.allclose(iv.norm(dim=1), torch.ones(2))
    assert not torch.allclose(iv[0], iv[1]), (
        "two unknown movies (id 0) with different features get different vectors: the movie tower reads its features")
    iv = model.item_vectors(torch.tensor([3, 4]), torch.tensor([[0.5, 0.5], [0.5, 0.5]]))
    assert not torch.allclose(iv[0], iv[1]), (
        "two movies with the same features and different ids get different vectors: the movie tower reads item_emb(ids)")
    ids, uf3, if2 = torch.tensor([0, 3, 5]), torch.randn(3, 3), torch.randn(3, 2)
    want = F.normalize(model.user_mlp(torch.cat([model.user_emb(ids), uf3], dim=1)), dim=-1)
    assert torch.allclose(model.user_vectors(ids, uf3), want, atol=1e-6), (
        "user_vectors: user_mlp of user_emb(ids) and feats joined in that order, then F.normalize along the last axis")
    want = F.normalize(model.item_mlp(torch.cat([model.item_emb(ids), if2], dim=1)), dim=-1)
    assert torch.allclose(model.item_vectors(ids, if2), want, atol=1e-6), (
        "item_vectors: item_mlp of item_emb(ids) (the movies' embedding, not the users') and feats joined in that "
        "order, then F.normalize along the last axis")


def test_towers_score_users_they_never_saw(monkeypatch):
    data, _, t_test = made_up()
    train, test = window(data, end=t_test), window(data, start=t_test)
    uf, itf = user_features(data), item_features(data)
    calls, ids, features = [], {"user": [], "item": []}, {"user": [], "item": []}
    real = {"loss": towers.in_batch_loss, "user": TwoTower.user_vectors, "item": TwoTower.item_vectors}

    def loss(u, v, item_ids, temperature, log_q=None):
        calls.append((temperature, log_q))
        return real["loss"](u, v, item_ids, temperature, log_q)

    def spy(kind):
        def vectors(self, i, feats):
            ids[kind].append(i.clone())
            features[kind].append(feats.clone())
            return real[kind](self, i, feats)
        return vectors

    monkeypatch.setattr(towers, "in_batch_loss", loss)
    monkeypatch.setattr(TwoTower, "user_vectors", spy("user"))
    monkeypatch.setattr(TwoTower, "item_vectors", spy("item"))
    model, history = fit_towers(train, uf, itf, data.n_users, data.n_items, epochs=8, seed=0)
    monkeypatch.undo()
    assert history[-1] < history[0]
    share = np.bincount(train.item, minlength=data.n_items + 1) / len(train.item)
    assert all(t == 0.1 for t, _ in calls) and all(q is not None for _, q in calls)
    rated = torch.from_numpy(share > 0)
    assert rated.sum() > 100 and torch.allclose(
        calls[0][1][rated], torch.log(torch.tensor(share[share > 0], dtype=torch.float32)), atol=1e-5), (
        "the logQ correction is each movie's log share of the training ratings")
    for kind in ("user", "item"):
        dropped = float((torch.cat(ids[kind]) == 0).float().mean())
        assert 0.08 < dropped < 0.12, f"about a tenth of the {kind} ids become 0 in training, not {dropped:.3f}"
        unknown = torch.cat(features[kind])[torch.cat(ids[kind]) == 0]
        assert len(unknown.unique(dim=0)) > 5, f"a {kind} whose id became 0 keeps their own features: that's what id 0 learns from"
    known = set(train.user.tolist())
    cold = {u: v for u, v in truth(train, test).items() if u not in known}
    users = sorted(cold)
    scores = tower_scores(model, users, known, uf, itf, set(train.item.tolist()))
    some = int(train.item[0])
    fewer = tower_scores(model, users[:3], known, uf, itf, set(train.item.tolist()) - {some})
    with torch.no_grad():
        uv = model.user_vectors(torch.zeros(3, dtype=torch.long), torch.from_numpy(uf[users[:3]]))
        unknown = (uv @ model.item_vectors(torch.tensor([0]), torch.from_numpy(itf[some:some + 1])).T)[:, 0]
    assert np.allclose(fewer[:, some], unknown.numpy(), atol=1e-6), "a movie not in known_items is scored as id 0"
    before = seen(train)
    recs = {u: top_k(scores[k], before.get(u, set()), 10) for k, u in enumerate(users)}
    ours = score(recs, cold)["recall@10"]
    popular = score(recommend_popular(train, cold, 10), cold)["recall@10"]
    assert len(cold) > 20
    assert ours > popular, f"users with no history: the towers use their features ({ours:.3f}); popularity can't ({popular:.3f})"
