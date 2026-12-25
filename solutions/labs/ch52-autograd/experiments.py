"""Chapter 52's experiments on scikit-learn's handwritten digits. Complete: run them once your tests pass.

    uv run python experiments.py train    # your network against the same one in PyTorch, epoch by epoch
    uv run python experiments.py scalars  # one example through the network as Values, against Tensors
    uv run python experiments.py init     # starting weights: zeros, tiny, and He's
    uv run python experiments.py rates    # learning rates from too small to too large
    uv run python experiments.py depth    # how big each layer's gradient is, in deep networks
    uv run python experiments.py all

The digits ship with scikit-learn: 1,797 images of 8 by 8 pixels, nothing to download.
Each experiment prints a Markdown table. Copy them into notes/ch52.md.
"""

import math
import sys
import time
import warnings

import numpy as np
import torch
from sklearn.datasets import load_digits

from nn import MLP, accuracy, train
from scalar import Value
from tensor import Tensor, cross_entropy


def table(header, rows):
    print("| " + " | ".join(header) + " |")
    print("| " + " | ".join("---" for _ in header) + " |")
    for row in rows:
        print("| " + " | ".join(str(c) for c in row) + " |")
    print()


def digits():
    d = load_digits()
    X, y = d.data / 16.0, d.target
    order = np.random.default_rng(8).permutation(len(y))
    return X[order[:1400]], y[order[:1400]], X[order[1400:]], y[order[1400:]]


def torch_copy(model):
    layers = []
    for i, layer in enumerate(model.layers):
        lin = torch.nn.Linear(*layer.W.shape, dtype=torch.float64)
        with torch.no_grad():
            lin.weight.copy_(torch.tensor(layer.W.data.T))
            lin.bias.copy_(torch.tensor(layer.b.data))
        layers.append(lin)
        if i < len(model.layers) - 1:
            layers.append(torch.nn.ReLU())
    return torch.nn.Sequential(*layers)


def train_torch(net, X, y, epochs, lr, batch_size, seed, opt=None):
    rng = np.random.default_rng(seed)
    opt = opt or torch.optim.SGD(net.parameters(), lr=lr)
    Xt, yt = torch.tensor(X), torch.tensor(y)
    history = []
    for _ in range(epochs):
        order = rng.permutation(len(X))
        losses = []
        for start in range(0, len(X), batch_size):
            rows = torch.tensor(order[start:start + batch_size])
            opt.zero_grad()
            loss = torch.nn.functional.cross_entropy(net(Xt[rows]), yt[rows])
            loss.backward()
            opt.step()
            losses.append(loss.item())
        history.append(float(np.mean(losses)))
    return history


def train_run():
    Xtr, ytr, Xte, yte = digits()
    rows = []
    model = MLP([64, 64, 10], seed=0)
    net = torch_copy(model)
    # Built once, before timing: PyTorch's first optimizer takes about 1.1 s to import its compiler.
    opt = torch.optim.SGD(net.parameters(), lr=0.1)
    ours_s = theirs_s = 0.0
    for epoch in range(1, 21):
        t0 = time.perf_counter()
        ours = train(model, Xtr, ytr, epochs=1, lr=0.1, batch_size=32, seed=epoch)
        ours_s += time.perf_counter() - t0
        t0 = time.perf_counter()
        theirs = train_torch(net, Xtr, ytr, epochs=1, lr=0.1, batch_size=32, seed=epoch, opt=opt)
        theirs_s += time.perf_counter() - t0
        if epoch in (1, 2, 5, 10, 20):
            with torch.no_grad():
                torch_acc = float((net(torch.tensor(Xte)).argmax(1).numpy() == yte).mean())
            rows.append([epoch, f"{ours[0]:.4f}", f"{theirs[0]:.4f}", f"{accuracy(model, Xtr, ytr):.3f}",
                         f"{accuracy(model, Xte, yte):.3f}", f"{torch_acc:.3f}"])
    print("A 64-64-10 network, learning rate 0.1, batches of 32; the PyTorch copy starts from the same weights "
          "and sees the same batches.\n")
    table(["Epoch", "Our loss", "PyTorch's loss", "Our training accuracy", "Our test accuracy", "PyTorch's test accuracy"], rows)
    print(f"20 epochs took {ours_s:.2f} s with our engine and {theirs_s:.2f} s with PyTorch, on the CPU.\n")


def scalar_mlp(sizes, rng):
    layers = []
    for a, b in zip(sizes, sizes[1:]):
        W = [[Value(rng.normal(0, np.sqrt(2 / a))) for _ in range(b)] for _ in range(a)]
        layers.append((W, [Value(0.0) for _ in range(b)]))
    return layers


def scalar_forward(layers, x):
    out = [Value(v) for v in x]
    for i, (W, b) in enumerate(layers):
        out = [sum((out[j] * W[j][k] for j in range(len(out))), b[k]) for k in range(len(b))]
        if i < len(layers) - 1:
            out = [v.relu() for v in out]
    return out


def count_values(root):
    seen, stack = set(), [root]
    while stack:
        v = stack.pop()
        if id(v) not in seen:
            seen.add(id(v))
            stack.extend(v._prev)
    return len(seen)


def count_tensors(root):
    seen, stack = set(), [root]
    while stack:
        t = stack.pop()
        if id(t) not in seen:
            seen.add(id(t))
            stack.extend(t._parents)
    return len(seen)


def scalars():
    Xtr, ytr, _, _ = digits()
    rng = np.random.default_rng(0)
    layers = scalar_mlp([64, 32, 10], rng)
    t0 = time.perf_counter()
    logits = scalar_forward(layers, Xtr[0])
    m = max(v.data for v in logits)
    total = sum(((v - m).exp() for v in logits), Value(0.0))
    loss = _log(total) - (logits[ytr[0]] - m)
    loss.backward()
    one = time.perf_counter() - t0
    nodes = count_values(loss)
    model = MLP([64, 32, 10], seed=0)
    t0 = time.perf_counter()
    for _ in range(10):
        out = cross_entropy(model(Xtr[:32]), ytr[:32])
        out.backward()
    batch = (time.perf_counter() - t0) / 10
    tensors = count_tensors(out)
    table(["Engine", "Work", "Graph nodes", "Seconds"], [
        ["Value (one number each)", "1 image, forward and backward", f"{nodes:,}", f"{one:.4f}"],
        ["Tensor (one array each)", "32 images, forward and backward", f"{tensors}", f"{batch:.5f}"],
    ])
    print(f"Per image: {one:.4f} s as Values, {batch / 32:.6f} s as Tensors, about {one / (batch / 32):,.0f} times slower.\n")


def _log(v):
    """log as a Value operation, for the cross-entropy above."""
    out = Value(math.log(v.data), (v,), "log")

    def _backward():
        v.grad += out.grad / v.data

    out._backward = _backward
    return out


def init():
    Xtr, ytr, Xte, yte = digits()
    rows = []
    for name, scale in (("All zeros", 0.0), ("Tiny: spread 0.01", 0.01), ("He: spread sqrt(2 / inputs)", None)):
        model = MLP([64, 64, 64, 10], seed=0)
        for layer in model.layers:
            if scale is not None:
                layer.W.data = layer.W.data / np.sqrt(2.0 / layer.W.shape[0]) * scale
        history = train(model, Xtr, ytr, epochs=15, lr=0.1, batch_size=32, seed=0)
        rows.append([name, f"{history[0]:.3f}", f"{history[-1]:.3f}", f"{accuracy(model, Xte, yte):.3f}"])
    print("A 64-64-64-10 network, 15 epochs at learning rate 0.1; only the starting weights differ.\n")
    table(["Starting weights", "Loss, epoch 1", "Loss, epoch 15", "Test accuracy"], rows)


def rates():
    Xtr, ytr, Xte, yte = digits()
    rows = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for lr in (0.001, 0.01, 0.1, 0.5, 2.0, 5.0):
            model = MLP([64, 64, 10], seed=0)
            history = train(model, Xtr, ytr, epochs=15, lr=lr, batch_size=32, seed=0)
            rows.append([lr, f"{history[0]:.3f}", f"{history[-1]:.3f}", f"{accuracy(model, Xte, yte):.3f}"])
    print("A 64-64-10 network, 15 epochs, batches of 32.\n")
    table(["Learning rate", "Loss, epoch 1", "Loss, epoch 15", "Test accuracy"], rows)


def depth():
    Xtr, ytr, _, _ = digits()
    rows = []
    settings = (
        ("tanh, spread 0.05", "tanh", lambda n: 0.05),
        ("tanh, spread sqrt(1 / inputs)", "tanh", lambda n: np.sqrt(1 / n)),
        ("relu, spread 0.05", "relu", lambda n: 0.05),
        ("relu, spread sqrt(2 / inputs)", "relu", lambda n: np.sqrt(2 / n)),
    )
    for name, act, spread in settings:
        rng = np.random.default_rng(0)
        sizes = [64] + [64] * 9 + [10]
        Ws = [Tensor(rng.normal(0, spread(a), (a, b))) for a, b in zip(sizes, sizes[1:])]
        h = Tensor(Xtr[:256])
        hidden = []
        for i, W in enumerate(Ws):
            h = h @ W
            if i < len(Ws) - 1:
                h = h.tanh() if act == "tanh" else h.relu()
                hidden.append(h)
        cross_entropy(h, ytr[:256]).backward()
        rows.append([name] + [f"{hidden[i].data.std():.1e}" for i in (0, 4, 8)]
                    + [f"{np.linalg.norm(hidden[i].grad):.1e}" for i in (0, 4, 8)])
    print("A 10-layer network before any training, on 256 images: the spread of the hidden layers' outputs going "
          "forward, and the size of the loss's gradient with respect to them coming back.\n")
    table(["Activation and starting spread", "Output spread, layer 1", "Layer 5", "Layer 9",
           "Gradient, layer 1", "Layer 5", "Layer 9"], rows)


EXPERIMENTS = {"train": train_run, "scalars": scalars, "init": init, "rates": rates, "depth": depth}

if __name__ == "__main__":
    names = sys.argv[1:] or ["all"]
    for name in names:
        if name != "all" and name not in EXPERIMENTS:
            sys.exit(f"unknown experiment {name}: choose from {', '.join(EXPERIMENTS)} or all")
        for key, experiment in EXPERIMENTS.items():
            if name in (key, "all"):
                print(f"## {key}\n")
                experiment()
