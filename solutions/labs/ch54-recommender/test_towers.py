import math

import numpy as np
import torch
import torch.nn.functional as F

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
    torch.manual_seed(0)
    model = TwoTower(5, 6, user_dim=3, item_dim=2, dim=8)
    feats = torch.tensor([[1.0, 0, 0], [0, 1.0, 0]])
    uv = model.user_vectors(torch.tensor([0, 0]), feats)
    assert uv.shape == (2, 8) and torch.allclose(uv.norm(dim=1), torch.ones(2))
    assert not torch.allclose(uv[0], uv[1]), "two unknown users with different features get different vectors"
    iv = model.item_vectors(torch.tensor([3]), torch.tensor([[0.5, 0.5]]))
    assert torch.allclose(iv.norm(dim=1), torch.ones(1))


def test_towers_score_users_they_never_saw():
    data, _, t_test = made_up()
    train, test = window(data, end=t_test), window(data, start=t_test)
    uf, itf = user_features(data), item_features(data)
    model, history = fit_towers(train, uf, itf, data.n_users, data.n_items, epochs=8, seed=0)
    assert history[-1] < history[0]
    known = set(train.user.tolist())
    cold = {u: v for u, v in truth(train, test).items() if u not in known}
    users = sorted(cold)
    scores = tower_scores(model, users, known, uf, itf, set(train.item.tolist()))
    before = seen(train)
    recs = {u: top_k(scores[k], before.get(u, set()), 10) for k, u in enumerate(users)}
    ours = score(recs, cold)["recall@10"]
    popular = score(recommend_popular(train, cold, 10), cold)["recall@10"]
    assert len(cold) > 20
    assert ours > popular, f"users with no history: the towers use their features ({ours:.3f}); popularity can't ({popular:.3f})"
