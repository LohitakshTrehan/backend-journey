"""Chapter 53's experiments on CIFAR-10. Complete: run them once your tests pass and fetch.py has run.

    uv run python experiments.py look       # the data: classes, sizes and channel statistics
    uv run python experiments.py conv       # one convolution three ways: loops, im2col and PyTorch
    uv run python experiments.py train      # the CNN with augmentation and the warmup-cosine schedule
    uv run python experiments.py augment    # the same without augmentation
    uv run python experiments.py schedules  # a constant rate, step decay, and cosine without warmup
    uv run python experiments.py batchnorm  # the CNN without batch norm
    uv run python experiments.py mlp        # Chapter 52's kind of network, on the same pixels
    uv run python experiments.py classes    # the trained CNN's accuracy per class, and its confusions
    uv run python experiments.py evalmode   # the trained CNN scored in training mode, by mistake
    uv run python experiments.py devices    # training steps on each device here: CPU, MPS, CUDA
    uv run python experiments.py all

Each run trains for EPOCHS epochs (default 15) on DEVICE (default: the fastest here) and keeps its
checkpoints in checkpoints/<name>/, so a run that's stopped resumes where it was, and a finished one
is read back, not trained again: delete its folder after you change the code or EPOCHS. train, classes
and evalmode share checkpoints/train/. Each experiment prints Markdown tables: copy them into notes/ch53.md.
"""

import json
import os
import pathlib
import statistics
import sys
import time

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

import train as trainer
from conv import conv2d, conv2d_backward, conv2d_loops
from data import CLASSES, channel_stats, load_cifar10, make_loader, normalize, split_validation
from model import SmallCNN, count_parameters
from train import Config, evaluate, fit, pick_device

EPOCHS = int(os.environ.get("EPOCHS", "15"))
DEVICE = os.environ.get("DEVICE") or pick_device()
CHECKPOINTS = pathlib.Path(__file__).resolve().parent / "checkpoints"


def table(header, rows):
    print("| " + " | ".join(header) + " |")
    print("| " + " | ".join("---" for _ in header) + " |")
    for row in rows:
        print("| " + " | ".join(str(c) for c in row) + " |")
    print()


def datasets():
    (images, labels), test = load_cifar10()
    train, val = split_validation(images, labels)
    return train, val, test


def base_config(train, **kw):
    mean, std = channel_stats(train[0])
    kw.setdefault("warmup_epochs", min(1.0, EPOCHS / 2))  # EPOCHS=1 still leaves steps after the warmup
    return Config(mean=mean, std=std, epochs=EPOCHS, **kw)


def run(name, model, cfg, train, val, test):
    """Trains (or resumes) one run, prints its epochs, and scores its best epoch on the test set."""
    print(f"## {name}: {count_parameters(model):,} weights, {cfg.epochs} epochs on {DEVICE}\n")
    history = fit(model, train, val, cfg, CHECKPOINTS / name, device=DEVICE, resume=True,
                  log=lambda line: print(line, file=sys.stderr))
    table(["Epoch", "Rate at the end", "Train loss", "Train accuracy", "Validation loss", "Validation accuracy", "Seconds"],
          [[r["epoch"], f"{r['lr']:.4f}", f"{r['train_loss']:.3f}", f"{r['train_acc']:.3f}", f"{r['val_loss']:.3f}",
            f"{r['val_acc']:.3f}", f"{r['seconds']:.0f}"] for r in history])
    best = min(history, key=lambda r: r["val_loss"])
    _, test_acc = evaluate(model, make_loader(*test, 512), DEVICE, cfg)
    result = {"name": name, "best_epoch": best["epoch"], "val_acc": best["val_acc"], "test_acc": test_acc,
              "train_acc": history[-1]["train_acc"], "last_val_acc": history[-1]["val_acc"],
              "seconds": sum(r["seconds"] for r in history)}
    (CHECKPOINTS / name / "result.json").write_text(json.dumps(result))
    print(f"Best validation loss at epoch {best['epoch']} (accuracy {best['val_acc']:.3f}); "
          f"test accuracy of those weights: {test_acc:.3f}\n")
    return result


def look():
    train, val, test = datasets()
    rows = []
    for name, (images, labels) in [("train", train), ("validation", val), ("test", test)]:
        counts = torch.bincount(labels, minlength=10).tolist()
        rows.append([name, f"{len(labels):,}", f"{min(counts):,} to {max(counts):,}", f"{images.numel() / 1e6:.0f} MB"])
    table(["Split", "Images", "Per class", "Size as uint8"], rows)
    mean, std = channel_stats(train[0])
    table(["Channel", "Mean", "Standard deviation"],
          [[c, f"{m:.4f}", f"{s:.4f}"] for c, m, s in zip(["red", "green", "blue"], mean, std)])


def timed(fn, repeat):
    times = []
    for _ in range(repeat):
        began = time.perf_counter()
        fn()
        times.append(time.perf_counter() - began)
    return statistics.median(times)


def conv():
    rng = np.random.default_rng(0)
    x = rng.standard_normal((16, 3, 32, 32))
    w = rng.standard_normal((32, 3, 3, 3))
    b = rng.standard_normal(32)
    out, cache = conv2d(x, w, b, 1, 1)
    dout = rng.standard_normal(out.shape)
    loops = timed(lambda: conv2d_loops(x, w, b, 1, 1), 1)
    assert np.allclose(conv2d_loops(x[:2], w, b, 1, 1), out[:2])
    im2col_fwd = timed(lambda: conv2d(x, w, b, 1, 1), 20)
    im2col_bwd = timed(lambda: conv2d_backward(dout, cache), 20)
    rows = [["Loops, one number at a time", f"{loops * 1000:,.0f}", "", "float64"],
            ["im2col and one matrix product", f"{im2col_fwd * 1000:.1f}", f"{im2col_bwd * 1000:.1f}", "float64"]]
    for dtype in (torch.float64, torch.float32):
        xt, wt, bt = (torch.tensor(a, dtype=dtype, requires_grad=True) for a in (x, w, b))
        fwd = timed(lambda: F.conv2d(xt, wt, bt, padding=1), 20)

        def both():
            F.conv2d(xt, wt, bt, padding=1).backward(torch.tensor(dout, dtype=dtype))

        rows.append([f"PyTorch's conv2d", f"{fwd * 1000:.2f}", f"{(timed(both, 20) - fwd) * 1000:.2f}",
                     str(dtype).replace("torch.", "")])
    print(f"16 images of 3 by 32 by 32, 32 filters of 3 by 3, padding 1; {torch.get_num_threads()} threads\n")
    table(["Method", "Forward, ms", "Backward, ms", "Numbers"], rows)


def main_run():
    train, val, test = datasets()
    torch.manual_seed(0)
    return run("train", SmallCNN(), base_config(train), train, val, test)


def augment():
    train, val, test = datasets()
    torch.manual_seed(0)
    results = [run("no-augmentation", SmallCNN(), base_config(train, augment=False), train, val, test), main_run()]
    summary(results)


def summary(results):
    table(["Run", "Last train accuracy", "Last validation accuracy", "Best epoch", "Its validation accuracy", "Its test accuracy", "Minutes"],
          [[r["name"], f"{r['train_acc']:.3f}", f"{r['last_val_acc']:.3f}", r["best_epoch"], f"{r['val_acc']:.3f}",
            f"{r['test_acc']:.3f}", f"{r['seconds'] / 60:.0f}"] for r in results])


def with_schedule(factor):
    """Runs fit with another schedule: factor(step, total_steps) multiplies the peak rate."""
    def make(optimizer, total_steps, warmup_steps, peak_lr, final_lr=0.0):
        return torch.optim.lr_scheduler.LambdaLR(optimizer, lambda step: factor(step, total_steps))
    return make


def schedules():
    train, val, test = datasets()
    real = trainer.make_scheduler
    results = []
    variants = [
        ("constant", with_schedule(lambda s, n: 1.0)),
        ("step-decay", with_schedule(lambda s, n: 1.0 if s < n // 2 else 0.1 if s < 3 * n // 4 else 0.01)),
        ("cosine-no-warmup", None),
    ]
    for name, make in variants:
        trainer.make_scheduler = make or real
        torch.manual_seed(0)
        cfg = base_config(train, warmup_epochs=0 if name == "cosine-no-warmup" else 1.0)
        results.append(run(name, SmallCNN(), cfg, train, val, test))
    trainer.make_scheduler = real
    results.append(main_run())
    summary(results)


def without_batchnorm(model):
    """The same network with each batch norm replaced by nothing, and a bias on each convolution."""
    for block in model.features:
        if isinstance(block, nn.Sequential):
            old = block[0]
            block[0] = nn.Conv2d(old.in_channels, old.out_channels, 3, padding=1, bias=True)
            block[1] = nn.Identity()
    return model


def train_or_diverge(name, make_model, rates, train, val, test, **kw):
    for lr in rates:
        torch.manual_seed(0)
        try:
            return run(f"{name}-lr{lr}", make_model(), base_config(train, peak_lr=lr, **kw), train, val, test)
        except FloatingPointError as e:
            print(f"At peak rate {lr}: {e}\n")


def batchnorm():
    train, val, test = datasets()
    results = [train_or_diverge("no-batchnorm", lambda: without_batchnorm(SmallCNN()), [0.1, 0.02], train, val, test),
               main_run()]
    summary([r for r in results if r])


def mlp():
    train, val, test = datasets()
    make = lambda: nn.Sequential(nn.Flatten(), nn.Linear(3 * 32 * 32, 512), nn.ReLU(), nn.Linear(512, 256), nn.ReLU(),
                                 nn.Dropout(0.2), nn.Linear(256, 10))
    results = [train_or_diverge("mlp", make, [lr], train, val, test) for lr in (0.1, 0.02)] + [main_run()]
    summary([r for r in results if r])


def trained():
    train, val, test = datasets()
    model = SmallCNN().to(DEVICE)
    best = CHECKPOINTS / "train" / "best.pt"
    if not (CHECKPOINTS / "train" / "result.json").exists():  # written when the run finishes, not partway
        main_run()
    model.load_state_dict(torch.load(best, map_location=DEVICE, weights_only=True))
    return model, base_config(train), test


def classes():
    model, cfg, (images, labels) = trained()
    model.eval()
    with torch.no_grad():
        preds = torch.cat([model(normalize(x.to(DEVICE), cfg.mean, cfg.std)).argmax(1).cpu()
                           for x, _ in make_loader(images, labels, 512)])
    confusion = torch.zeros(10, 10, dtype=torch.int64)
    for t, p in zip(labels, preds):
        confusion[t, p] += 1
    table(["Class", "Test accuracy"], [[CLASSES[c], f"{confusion[c, c].item() / confusion[c].sum().item():.3f}"]
                                       for c in range(10)])
    pairs = sorted(((confusion[a, b].item(), CLASSES[a], CLASSES[b]) for a in range(10) for b in range(10) if a != b),
                   reverse=True)[:5]
    table(["True class", "Predicted as", "Test images"], [[a, b, n] for n, a, b in pairs])


def evalmode():
    model, cfg, test = trained()
    rows = []
    _, right = evaluate(model, make_loader(*test, 512), DEVICE, cfg)
    rows.append(["Evaluation mode (model.eval())", 512, f"{right:.3f}"])
    saved = {k: v.clone() for k, v in model.state_dict().items()}
    for batch in (512, 16):
        model.load_state_dict(saved)
        model.train()
        correct = 0
        with torch.no_grad():
            for x, y in make_loader(*test, batch):
                correct += (model(normalize(x.to(DEVICE), cfg.mean, cfg.std)).argmax(1).cpu() == y).sum().item()
        rows.append([f"Training mode, by mistake", batch, f"{correct / len(test[1]):.3f}"])
    _, after = evaluate(model, make_loader(*test, 512), DEVICE, cfg)
    rows.append(["Evaluation mode again, after that pass", 512, f"{after:.3f}"])
    table(["How the model was run", "Batch size", "Test accuracy"], rows)


def devices():
    train, _, _ = datasets()
    cfg = base_config(train)
    names = ["cpu"] + [d for d, ok in [("mps", torch.backends.mps.is_available()),
                                       ("cuda", torch.cuda.is_available())] if ok]
    rows = []
    for device in names:
        torch.manual_seed(0)
        model = SmallCNN().to(device)
        opt = trainer.make_optimizer(model, cfg.peak_lr)
        images, labels = train[0][:128 * 60], train[1][:128 * 60]
        batches = [(x.to(device), y.to(device)) for x, y in make_loader(images, labels, 128)]
        sync = {"mps": torch.mps.synchronize, "cuda": torch.cuda.synchronize}.get(device, lambda: None)

        def step(x, y):
            loss = F.cross_entropy(model(normalize(x, cfg.mean, cfg.std)), y)
            opt.zero_grad()
            loss.backward()
            opt.step()

        for x, y in batches[:10]:
            step(x, y)
        sync()
        began = time.perf_counter()
        for x, y in batches[10:]:
            step(x, y)
        sync()
        per = (time.perf_counter() - began) / 50
        rows.append([device, f"{per * 1000:.0f}", f"{per * (45000 // 128):.0f}"])
    print(f"{torch.get_num_threads()} CPU threads; batches of 128 already on the device\n")
    table(["Device", "ms per training step", "Seconds per epoch of 351 steps"], rows)


EXPERIMENTS = {"look": look, "conv": conv, "train": main_run, "augment": augment, "schedules": schedules,
               "batchnorm": batchnorm, "mlp": mlp, "classes": classes, "evalmode": evalmode, "devices": devices}

if __name__ == "__main__":
    names = sys.argv[1:] or ["all"]
    if names == ["all"]:
        names = list(EXPERIMENTS)
    for name in names:
        if name not in EXPERIMENTS:
            sys.exit(f"unknown experiment {name}: choose from {', '.join(EXPERIMENTS)} or all")
        print(f"# {name}\n")
        EXPERIMENTS[name]()
