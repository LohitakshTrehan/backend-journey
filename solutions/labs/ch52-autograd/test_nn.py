import numpy as np
import torch
from sklearn.datasets import load_digits

from nn import MLP, Linear, accuracy, sgd_step, train, zero_grad
from tensor import Tensor, cross_entropy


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


def test_layers_and_the_network():
    layer = Linear(3, 2, np.random.default_rng(0))
    x = Tensor(np.ones((4, 3)))
    assert layer(x).shape == (4, 2)
    assert np.allclose(layer(x).data, np.ones((4, 3)) @ layer.W.data + layer.b.data)
    model = MLP([4, 5, 3], seed=1)
    out = model(np.random.default_rng(2).standard_normal((10, 4)))
    assert out.shape == (10, 3) and (out.data < 0).any(), "no relu after the last layer: logits can be negative"
    assert len(model.parameters()) == 4
    wide = Linear(400, 300, np.random.default_rng(3))
    assert abs(wide.W.data.std() / np.sqrt(2 / 400) - 1) < 0.03 and not wide.b.data.any(), (
        "He initialization: W's spread is sqrt(2 / n_in), and b starts at 0"
    )
    rows = np.random.default_rng(2).standard_normal((10, 4))
    assert np.array_equal(model(Tensor(rows)).data, model(rows).data), "x may be a Tensor or an array"


def test_gradients_match_a_pytorch_copy():
    model = MLP([6, 8, 8, 3], seed=3)
    rng = np.random.default_rng(4)
    X, y = rng.standard_normal((16, 6)), rng.integers(0, 3, 16)
    params = model.parameters()
    zero_grad(params)
    loss = cross_entropy(model(X), y)
    loss.backward()
    copy = torch_copy(model)
    ref = torch.nn.functional.cross_entropy(copy(torch.tensor(X)), torch.tensor(y))
    ref.backward()
    assert np.isclose(loss.data, ref.item()), "the same weights give the same loss"
    linears = [m for m in copy if isinstance(m, torch.nn.Linear)]
    for i, (layer, lin) in enumerate(zip(model.layers, linears)):
        assert np.allclose(layer.W.grad, lin.weight.grad.numpy().T, atol=1e-12), f"layer {i}'s weight gradient"
        assert np.allclose(layer.b.grad, lin.bias.grad.numpy(), atol=1e-12), f"layer {i}'s bias gradient"
    before = [p.data.copy() for p in params]
    sgd_step(params, 0.1)
    assert all(np.allclose(p.data, b - 0.1 * p.grad) for p, b in zip(params, before)), "data minus lr times grad"


def test_train_takes_exactly_the_specified_steps():
    rng = np.random.default_rng(5)
    X, y = rng.standard_normal((50, 4)), rng.integers(0, 3, 50)
    model = MLP([4, 6, 3], seed=6)
    copy = torch_copy(model)
    cross_entropy(model(X[:16]), y[:16]).backward()  # old gradients, which train must zero before its first step
    history = train(model, X, y, epochs=2, lr=0.2, batch_size=16, seed=7)
    order_rng = np.random.default_rng(7)
    opt = torch.optim.SGD(copy.parameters(), lr=0.2)
    means = []
    for _ in range(2):
        order = order_rng.permutation(50)
        losses = []
        for start in range(0, 50, 16):
            rows = order[start:start + 16]
            opt.zero_grad()
            loss = torch.nn.functional.cross_entropy(copy(torch.tensor(X[rows])), torch.tensor(y[rows]))
            loss.backward()
            opt.step()
            losses.append(loss.item())
        means.append(np.mean(losses))
    assert len(history) == 2 and np.allclose(history, means), f"epoch losses {history} vs {means}"
    linears = [m for m in copy if isinstance(m, torch.nn.Linear)]
    for layer, lin in zip(model.layers, linears):
        assert np.allclose(layer.W.data, lin.weight.detach().numpy().T, atol=1e-10), (
            "one rng, a permutation each epoch, consecutive batches, zero_grad before each backward"
        )


def test_it_learns_digits():
    digits = load_digits()
    X, y = digits.data / 16.0, digits.target
    order = np.random.default_rng(8).permutation(len(y))
    train_rows, test_rows = order[:1400], order[1400:]
    model = MLP([64, 32, 10], seed=0)
    history = train(model, X[train_rows], y[train_rows], epochs=15, lr=0.1, batch_size=32, seed=0)
    assert history[-1] < history[0] / 5, f"the loss should fall a lot: {history[0]:.3f} to {history[-1]:.3f}"
    assert accuracy(model, X[test_rows], y[test_rows]) >= 0.93, f"test accuracy {accuracy(model, X[test_rows], y[test_rows]):.3f}"
