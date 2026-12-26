"""A small neural network on tensor.py (Chapter 52): layers, a multilayer perceptron, and training.

A layer computes x @ W + b. Stack them with a ReLU between each pair, and the network can bend its
decision boundaries, which one layer can't. Training is Chapter 49's loop: mini-batches, a loss,
backward() for every gradient at once, and a step against each.
"""

import numpy as np

from tensor import Tensor, cross_entropy


class Linear:
    """x @ W + b, for a batch of rows x. W starts as random numbers with spread sqrt(2 / n_in) (He
    initialization, for ReLU networks); b starts at 0. Complete apart from __call__."""

    def __init__(self, n_in, n_out, rng):
        self.W = Tensor(rng.normal(0.0, np.sqrt(2.0 / n_in), size=(n_in, n_out)))
        self.b = Tensor(np.zeros(n_out))

    def __call__(self, x):
        """x @ W + b: x is a Tensor of shape (n, n_in); returns a Tensor of shape (n, n_out)."""
        return x @ self.W + self.b

    def parameters(self):
        return [self.W, self.b]


class MLP:
    """A multilayer perceptron: Linear layers of the given sizes, such as [64, 32, 10] for 64 inputs,
    32 hidden units and 10 outputs. Its weights come from np.random.default_rng(seed). Complete apart
    from __call__."""

    def __init__(self, sizes, seed=0):
        rng = np.random.default_rng(seed)
        self.layers = [Linear(a, b, rng) for a, b in zip(sizes, sizes[1:])]

    def __call__(self, x):
        """The logits for x: each layer in turn, with relu() after every layer but the last. x may be
        a Tensor or an array."""
        out = x if isinstance(x, Tensor) else Tensor(x)
        for i, layer in enumerate(self.layers):
            out = layer(out)
            if i < len(self.layers) - 1:
                out = out.relu()
        return out

    def parameters(self):
        return [p for layer in self.layers for p in layer.parameters()]


def zero_grad(params):
    """Sets every parameter's grad back to zeros: backward() adds to a parameter's grad, so each
    step starts clean. Complete."""
    for p in params:
        p.grad = np.zeros_like(p.data)


def sgd_step(params, lr):
    """One step of gradient descent: every parameter's data minus lr times its grad, in place."""
    for p in params:
        p.data -= lr * p.grad


def accuracy(model, X, y):
    """The share of rows whose largest logit is their label. Complete."""
    return float(np.mean(np.argmax(model(X).data, axis=1) == y))


def train(model, X, y, epochs=20, lr=0.1, batch_size=32, seed=0):
    """Trains with mini-batch gradient descent, as in Chapter 49.

    Make one rng = np.random.default_rng(seed). Each epoch, take order = rng.permutation(len(X)) and
    cut it into consecutive batches of batch_size (the last may be shorter). For each batch: zero
    the gradients, compute loss = cross_entropy(model(X[rows]), y[rows]), call loss.backward(), and
    take sgd_step. Returns a list with each epoch's mean batch loss.
    """
    rng = np.random.default_rng(seed)
    params = model.parameters()
    history = []
    for _ in range(epochs):
        order = rng.permutation(len(X))
        losses = []
        for start in range(0, len(X), batch_size):
            rows = order[start:start + batch_size]
            zero_grad(params)
            loss = cross_entropy(model(X[rows]), y[rows])
            loss.backward()
            sgd_step(params, lr)
            losses.append(float(loss.data))
        history.append(float(np.mean(losses)))
    return history
