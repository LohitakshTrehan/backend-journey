import copy
import math
import time

import numpy as np
import torch

import data
import train as train_module
from model import TinyGPT
from train import Config, estimate_loss, get_batch, make_optimizer, train, warmup_cosine


def test_get_batch(tmp_path, monkeypatch):
    names = ["01-a.md", "04-b.md", "12-c.md", "21-d.md", "33-e.md", "44-f.md", "51-g.md", "54-h.md", "ERRATA.md"]
    for name in names:
        (tmp_path / name).write_text(f"text of {name}\n", encoding="utf-8")
    docs = data.read_book(tmp_path)
    assert [p for p, _ in docs] == names[:-1], "every chapter but ERRATA, sorted by path"
    train_text, val_text = data.split_documents(docs)
    for name in names[1:7]:
        assert f"text of {name}" in val_text and f"text of {name}" not in train_text, f"{name} is held out"
    for name in ("01-a.md", "54-h.md"):
        assert f"text of {name}" in train_text and f"text of {name}" not in val_text, f"{name} trains"
    tok = data.CharTokenizer(train_text)
    assert tok.encode("é") == [0] and tok.decode(tok.encode("text")) == "text", "id 0 for a character never seen"
    monkeypatch.setattr(data, "DATA", tmp_path / "cache")
    first = data.BPETokenizer("abababab cdcdcdcd " * 3, vocab_size=260)
    assert first.merges and first.vocab_size == 256 + len(first.merges), "256 bytes plus one token per merge"
    assert first.decode(first.encode("abab cdcd")) == "abab cdcd"
    other = data.BPETokenizer("xyxyxyxy zwzwzwzw " * 3, vocab_size=260)
    assert other.merges != first.merges, "the merges are cached per text: another text trains its own"
    assert data.BPETokenizer("abababab cdcdcdcd " * 3, vocab_size=260).merges == first.merges
    ids = np.arange(100, 140)
    x, y = get_batch(ids, 8, 500, np.random.default_rng(0))
    assert x.shape == y.shape == (500, 8)
    small_x, small_y = get_batch(ids.astype(np.uint16), 8, 5, np.random.default_rng(0))
    assert x.dtype == y.dtype == small_x.dtype == small_y.dtype == torch.long, "int64, whatever type the ids have"
    assert torch.equal(y[:, :-1], x[:, 1:]), "y is x shifted one token to the left"
    assert torch.equal(y[:, -1], x[:, -1] + 1), "the last target is the token after the window"
    starts = set((x[:, 0] - 100).tolist())
    assert starts == set(range(32)), f"every start from 0 to 31 fits a window and its shift; got {sorted(starts)}"
    again, _ = get_batch(ids, 8, 500, np.random.default_rng(0))
    assert torch.equal(x, again), "draw only from the rng you're given"
    assert (x[:, 0] - 100).tolist() == np.random.default_rng(0).integers(0, 32, 500).tolist(), (
        "the starts are rng.integers(0, len(ids) - block_size, batch_size)")
    few, _ = get_batch(ids, 8, 10, np.random.default_rng(4))
    assert (few[:, 0] - 100).tolist() == np.random.default_rng(4).integers(0, 32, 10).tolist(), (
        "the starts are rng.integers(...), repeats allowed, for a small batch too")


def test_estimate_loss(on_gpu):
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
    assert estimate_loss(model, ids, 4, 5) == a and not model.training, "a model in evaluation mode stays in it"
    assert all(p.grad is None for p in model.parameters())
    wide = TinyGPT(vocab_size=20, block_size=16, n_layer=1, n_head=2, n_embd=16).eval()
    rng = np.random.default_rng(0)
    with torch.no_grad():
        manual = np.mean([wide(*get_batch(ids, 16, 4, rng))[1].item() for _ in range(5)])
    assert math.isclose(estimate_loss(wide, ids, 4, 5), manual, rel_tol=1e-6), "windows of model.block_size tokens"
    assert estimate_loss(wide, ids, 4, 5, seed=1) != estimate_loss(wide, ids, 4, 5), "another seed, other windows"
    grads = []
    wide.register_forward_hook(lambda *args: grads.append(torch.is_grad_enabled()))
    estimate_loss(wide, ids, 4, 2)
    assert grads == [False, False], "without gradients: run the model under torch.no_grad()"
    remote = on_gpu(vocab_size=20, block_size=8, n_layer=1, n_head=2, n_embd=16).to("meta")
    assert estimate_loss(remote, ids, 4, 2) == 1.0


def recording_steps(monkeypatch, given=None):
    """Wraps make_optimizer, so every optimizer.step records each group's lr, the gradients' total norm and
    the optimizer, and, in the list given, a copy of the gradients themselves."""
    seen = []
    real_make = train_module.make_optimizer

    def make(model, config):
        optimizer = real_make(model, config)
        real_step = optimizer.step

        def step(*args, **kwargs):
            assert all(p.grad is not None for p in model.parameters()), (
                "optimizer.step has no gradients to use: zero them before loss.backward(), not after it")
            grads = [p.grad.norm() for p in model.parameters()]
            norm = float(torch.norm(torch.stack(grads)))
            seen.append(([group["lr"] for group in optimizer.param_groups], norm, optimizer))
            if given is not None:
                given.append([p.grad.clone() for p in model.parameters()])
            return real_step(*args, **kwargs)

        optimizer.step = step
        return optimizer

    monkeypatch.setattr(train_module, "make_optimizer", make)
    return seen


def test_training_learns_a_short_text(monkeypatch):
    text = "the cat sat on the mat. " * 40
    chars = sorted(set(text))
    ids = np.array([chars.index(c) for c in text])
    val_ids = np.roll(ids, 7)
    torch.manual_seed(0)
    model = TinyGPT(vocab_size=len(chars), block_size=16, n_layer=2, n_head=2, n_embd=32)
    config = Config(steps=300, batch_size=16, peak_lr=3e-3, final_lr=3e-4, warmup_steps=20, eval_every=120,
                    eval_batches=4)
    lines = []
    steps = recording_steps(monkeypatch)
    began = time.perf_counter()
    history = train(model, ids, val_ids, config, log=lines.append)
    elapsed = time.perf_counter() - began
    monkeypatch.undo()
    groups = make_optimizer(TinyGPT(30, block_size=16, n_layer=1, n_head=2, n_embd=16), Config()).param_groups
    decayed = [p for g in groups if g["weight_decay"] == 0.1 for p in g["params"]]
    kept = [p for g in groups if g["weight_decay"] == 0.0 for p in g["params"]]
    assert decayed and kept and all(p.ndim >= 2 for p in decayed) and all(p.ndim < 2 for p in kept), (
        "weight decay on the matrices only")
    assert warmup_cosine(0, 5000, 100, 1e-3, 1e-4) == 1e-5 and warmup_cosine(99, 5000, 100, 1e-3, 1e-4) == 1e-3
    assert math.isclose(warmup_cosine(2550, 5000, 100, 1e-3, 1e-4), 5.5e-4) and warmup_cosine(5000, 5000, 100, 1e-3, 1e-4) == 1e-4
    expected = [warmup_cosine(s, 300, 20, 3e-3, 3e-4) for s in range(300)]
    assert len(steps) == 300 and all(math.isclose(lr, want, rel_tol=1e-9, abs_tol=1e-12)
                                     for (rates, _, _), want in zip(steps, expected) for lr in rates), (
        "build the optimizer with make_optimizer, and before each step set every group's lr to "
        "warmup_cosine(step, ...)")
    assert len({id(optimizer) for _, _, optimizer in steps}) == 1, (
        "make the optimizer once, before the loop: AdamW keeps a running average of the gradients")
    assert all(norm <= config.clip * (1 + 1e-5) for _, norm, _ in steps), (
        "clip the gradients' total norm before each step (the test watches the optimizer make_optimizer builds)")
    assert [h["step"] for h in history] == [120, 240, 300], "a row every eval_every steps, and one after the last"
    assert len(lines) == 3
    assert 0 < history[0]["seconds"] < history[1]["seconds"] < history[2]["seconds"] <= elapsed, (
        "seconds since training began")
    assert history[0]["lr"] < config.peak_lr and math.isclose(history[-1]["lr"], 3e-4, rel_tol=0.01), (
        "the rate follows warmup_cosine, ending near final_lr")
    assert history[-1]["train_loss"] == estimate_loss(model, ids, 16, 4), "train_loss: estimate_loss on the training ids"
    assert history[-1]["val_loss"] == estimate_loss(model, val_ids, 16, 4), (
        "val_loss: estimate_loss on the validation ids, with batch_size and eval_batches")
    assert history[-1]["val_loss"] < 0.2, f"a repeated sentence should be easy to learn: got {history[-1]['val_loss']:.3f}"


def test_each_step_starts_from_fresh_gradients(monkeypatch, on_gpu):
    mixed = np.random.default_rng(3).integers(0, 7, 64)
    quick = dict(steps=3, batch_size=4, warmup_steps=1, eval_every=3, eval_batches=1)
    torch.manual_seed(6)
    base = TinyGPT(vocab_size=7, block_size=8, n_layer=1, n_head=2, n_embd=16)
    runs = []
    for seed, held_out in ((0, mixed), (0, mixed[::-1].copy()), (1, mixed)):
        copy_ = copy.deepcopy(base)
        torch.manual_seed(100 + len(runs))
        history = train(copy_, mixed, held_out, Config(peak_lr=1e-2, final_lr=1e-3, seed=seed, **quick), log=lambda line: None)
        assert [h["step"] for h in history] == [3], "one row for the last step, also when it's a multiple of eval_every"
        runs.append(copy_)
    same = lambda a, b: all(torch.equal(x, y) for x, y in zip(a.parameters(), b.parameters()))
    assert same(runs[0], runs[1]), (
        "one config.seed, the same batches, whatever the validation text: draw them from train_ids with "
        "np.random.default_rng(config.seed)")
    assert not same(runs[0], runs[2]), "another config.seed, other batches"
    steps = recording_steps(monkeypatch)
    torch.manual_seed(6)
    tight = copy.deepcopy(base).eval()
    train(tight, mixed, mixed, Config(peak_lr=1e-3, final_lr=1e-4, clip=1e-3, **quick), log=lambda line: None)
    assert len(steps) == 3 and all(norm <= 1e-3 * (1 + 1e-5) for _, norm, _ in steps), (
        "build the optimizer with make_optimizer, and clip before optimizer.step, so every step sees a total norm "
        "of at most config.clip")
    assert tight.training, "train puts the model in training mode, whatever mode it came in"
    monkeypatch.undo()
    ids = np.arange(64) % 7
    batch = get_batch(ids, 8, 4, np.random.default_rng(5))
    monkeypatch.setattr(train_module, "get_batch", lambda *args: batch)
    # a rate of 0 keeps the weights still; a clip too large to act keeps summed gradients visible
    still = Config(steps=3, batch_size=4, peak_lr=0.0, final_lr=0.0, warmup_steps=1, eval_every=3, eval_batches=1,
                   clip=1e9)
    torch.manual_seed(4)
    model = TinyGPT(vocab_size=7, block_size=8, n_layer=1, n_head=2, n_embd=16)
    given = []
    recording_steps(monkeypatch, given)
    train(model, ids, ids, still, log=lambda line: None)
    model.zero_grad()
    model.train()
    model(*batch)[1].backward()
    torch.nn.utils.clip_grad_norm_(model.parameters(), still.clip)
    assert all(torch.allclose(a, p.grad) for a, p in zip(given[-1], model.parameters())), (
        "at a rate of 0 on one batch, the gradients the last step gets are that batch's: zero them before each backward")
    torch.manual_seed(4)
    noisy = TinyGPT(vocab_size=7, block_size=8, n_layer=1, n_head=2, n_embd=16, dropout=0.5)
    twin = copy.deepcopy(noisy)
    given.clear()
    torch.manual_seed(11)
    train(noisy, ids, ids, still, log=lambda line: None)
    torch.manual_seed(12)
    train(twin, ids, ids, still, log=lambda line: None)
    assert all(torch.equal(a, b) for a, b in zip(given[2], given[5])), (  # each run's last step
        "train seeds torch with config.seed, so dropout draws the same masks whatever ran before")
    monkeypatch.undo()
    remote = on_gpu(vocab_size=7, block_size=8, n_layer=1, n_head=2, n_embd=16)
    train(remote, ids, ids, still, device="meta", log=lambda line: None)
