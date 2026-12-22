import copy
import math

import numpy as np
import torch

import train as train_module
from model import TinyGPT
from train import Config, estimate_loss, get_batch, train, warmup_cosine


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


def test_training_learns_a_short_text(monkeypatch):
    text = "the cat sat on the mat. " * 40
    chars = sorted(set(text))
    ids = np.array([chars.index(c) for c in text])
    torch.manual_seed(0)
    model = TinyGPT(vocab_size=len(chars), block_size=16, n_layer=2, n_head=2, n_embd=32)
    config = Config(steps=300, batch_size=16, peak_lr=3e-3, final_lr=3e-4, warmup_steps=20, eval_every=100,
                    eval_batches=4)
    lines = []
    clipped = []
    real_clip = torch.nn.utils.clip_grad_norm_

    def spy(parameters, max_norm, *args, **kwargs):
        clipped.append(max_norm)
        return real_clip(parameters, max_norm, *args, **kwargs)

    rates = []
    real_make = train_module.make_optimizer

    def recording_optimizer(model, config):
        optimizer = real_make(model, config)
        real_step = optimizer.step

        def step(*args, **kwargs):
            rates.append([group["lr"] for group in optimizer.param_groups])
            return real_step(*args, **kwargs)

        optimizer.step = step
        return optimizer

    monkeypatch.setattr(train_module, "make_optimizer", recording_optimizer)
    monkeypatch.setattr(torch.nn.utils, "clip_grad_norm_", spy)
    history = train(model, ids, ids, config, log=lines.append)
    monkeypatch.undo()
    assert clipped == [config.clip] * 300, "clip the gradients' norm to config.clip at every step"
    expected = [warmup_cosine(s, 300, 20, 3e-3, 3e-4) for s in range(300)]
    assert len(rates) == 300 and all(math.isclose(lr, want, rel_tol=1e-9, abs_tol=1e-12)
                                     for r, want in zip(rates, expected) for lr in r), (
        "before each step, set every group's lr to warmup_cosine(step, ...)")
    assert [h["step"] for h in history] == [100, 200, 300]
    assert len(lines) == 3
    assert history[0]["lr"] < config.peak_lr and math.isclose(history[-1]["lr"], 3e-4, rel_tol=0.01), (
        "the rate follows warmup_cosine, ending near final_lr")
    assert history[-1]["val_loss"] < 0.2, f"a repeated sentence should be easy to learn: got {history[-1]['val_loss']:.3f}"


def test_each_step_starts_from_fresh_gradients(monkeypatch):
    ids = np.arange(64) % 7
    batch = get_batch(ids, 8, 4, np.random.default_rng(5))
    monkeypatch.setattr(train_module, "get_batch", lambda *args: batch)
    # a rate of 0 keeps the weights still; a clip too large to act keeps summed gradients visible
    still = Config(steps=3, batch_size=4, peak_lr=0.0, final_lr=0.0, warmup_steps=1, eval_every=3, eval_batches=1,
                   clip=1e9)
    torch.manual_seed(4)
    model = TinyGPT(vocab_size=7, block_size=8, n_layer=1, n_head=2, n_embd=16)
    train(model, ids, ids, still, log=lambda line: None)
    left = [p.grad.clone() for p in model.parameters()]
    model.zero_grad()
    model.train()
    model(*batch)[1].backward()
    torch.nn.utils.clip_grad_norm_(model.parameters(), still.clip)
    assert all(torch.allclose(a, p.grad) for a, p in zip(left, model.parameters())), (
        "at a rate of 0 on one batch, the last step's gradients are that batch's: zero them before each backward")
    torch.manual_seed(4)
    noisy = TinyGPT(vocab_size=7, block_size=8, n_layer=1, n_head=2, n_embd=16, dropout=0.5)
    twin = copy.deepcopy(noisy)
    torch.manual_seed(11)
    train(noisy, ids, ids, still, log=lambda line: None)
    torch.manual_seed(12)
    train(twin, ids, ids, still, log=lambda line: None)
    assert all(torch.equal(a.grad, b.grad) for a, b in zip(noisy.parameters(), twin.parameters())), (
        "train seeds torch with config.seed, so dropout draws the same masks whatever ran before")
