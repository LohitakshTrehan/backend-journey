import math

import numpy as np
import torch

from model import TinyGPT
from train import Config, estimate_loss, get_batch, train


def test_get_batch():
    ids = np.arange(100, 140)
    x, y = get_batch(ids, 8, 500, np.random.default_rng(0))
    assert x.shape == y.shape == (500, 8) and x.dtype == torch.long
    assert torch.equal(y[:, :-1], x[:, 1:]), "y is x shifted one token to the left"
    assert torch.equal(y[:, -1], x[:, -1] + 1), "the last target is the token after the window"
    starts = set((x[:, 0] - 100).tolist())
    assert starts == set(range(32)), f"every start from 0 to 31 fits a window and its shift; got {sorted(starts)}"
    again, _ = get_batch(ids, 8, 500, np.random.default_rng(0))
    assert torch.equal(x, again), "draw only from the rng you're given"


def test_estimate_loss():
    torch.manual_seed(0)
    model = TinyGPT(vocab_size=20, block_size=8, n_layer=1, n_head=2, n_embd=16, dropout=0.5)
    ids = np.random.default_rng(1).integers(0, 20, 300)
    model.train()
    a = estimate_loss(model, ids, 4, 5)
    b = estimate_loss(model, ids, 4, 5)
    assert a == b, "evaluation mode (no dropout) and fixed draws: the same model, the same estimate"
    assert model.training, "back in training mode afterward"
    rng = np.random.default_rng(0)
    model.eval()
    with torch.no_grad():
        manual = np.mean([model(*get_batch(ids, 8, 4, rng))[1].item() for _ in range(5)])
    assert math.isclose(a, manual, rel_tol=1e-6), "the mean over batches from np.random.default_rng(seed)"
    assert all(p.grad is None for p in model.parameters())


def test_training_learns_a_short_text():
    text = "the cat sat on the mat. " * 40
    chars = sorted(set(text))
    ids = np.array([chars.index(c) for c in text])
    torch.manual_seed(0)
    model = TinyGPT(vocab_size=len(chars), block_size=16, n_layer=2, n_head=2, n_embd=32)
    config = Config(steps=300, batch_size=16, peak_lr=3e-3, final_lr=3e-4, warmup_steps=20, eval_every=100,
                    eval_batches=4)
    lines = []
    history = train(model, ids, ids, config, log=lines.append)
    assert [h["step"] for h in history] == [100, 200, 300]
    assert len(lines) == 3
    assert history[0]["lr"] < config.peak_lr and math.isclose(history[-1]["lr"], 3e-4, rel_tol=0.01), (
        "the rate follows warmup_cosine, ending near final_lr")
    assert history[-1]["val_loss"] < 0.2, f"a repeated sentence should be easy to learn: got {history[-1]['val_loss']:.3f}"
