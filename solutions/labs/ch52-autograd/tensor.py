"""Automatic differentiation on arrays (Chapter 52): scalar.py's idea, one NumPy array at a time.

A network's layer multiplies a batch of rows by a matrix of weights in one operation. Doing that
with one Value per number would mean millions of Python objects; doing it with one Tensor per array
lets NumPy do the arithmetic, and the graph has a handful of nodes per layer.
"""

import numpy as np


def as_tensor(x):
    """x if it's already a Tensor, else a new Tensor holding it. Complete."""
    return x if isinstance(x, Tensor) else Tensor(x)


def unbroadcast(grad, shape):
    """Sums grad down to shape, undoing NumPy's broadcasting.

    Adding a bias of shape (k,) to a batch of shape (n, k) uses the bias once per row, so its
    gradient is the sum over the rows. In general: sum over the leading axes grad has and shape
    doesn't, then, keeping dimensions, over every axis where shape has length 1 and grad doesn't.
    Returns an array of exactly shape.
    """
    grad = np.asarray(grad, dtype=float)
    while grad.ndim > len(shape):
        grad = grad.sum(axis=0)
    for axis, size in enumerate(shape):
        if size == 1 and grad.shape[axis] != 1:
            grad = grad.sum(axis=axis, keepdims=True)
    return grad.reshape(shape)


class Tensor:
    """An array that remembers where it came from. data is a float64 array; grad is an array of the
    same shape, d(output)/d(data), filled in by backward(). An operation's other input may be a
    Tensor, an array or a plain number: as_tensor wraps the last two."""

    # Without this, NumPy answers array + Tensor itself, with an array of Tensors, and never asks __radd__.
    __array_ufunc__ = None

    def __init__(self, data, parents=(), op=""):
        self.data = np.array(data, dtype=float)
        self.grad = np.zeros_like(self.data)
        self._backward = lambda: None
        self._parents = tuple(parents)
        self.op = op

    @property
    def shape(self):
        return self.data.shape

    def __add__(self, other):
        """self + other, with NumPy's broadcasting. Each input gets the output's gradient, summed
        down to its own shape with unbroadcast."""
        other = as_tensor(other)
        out = Tensor(self.data + other.data, (self, other), "+")

        def _backward():
            self.grad += unbroadcast(out.grad, self.shape)
            other.grad += unbroadcast(out.grad, other.shape)

        out._backward = _backward
        return out

    def __mul__(self, other):
        """self * other, element by element, with broadcasting. Each input gets the output's
        gradient times the other input, summed down to its own shape."""
        other = as_tensor(other)
        out = Tensor(self.data * other.data, (self, other), "*")

        def _backward():
            self.grad += unbroadcast(out.grad * other.data, self.shape)
            other.grad += unbroadcast(out.grad * self.data, other.shape)

        out._backward = _backward
        return out

    def __matmul__(self, other):
        """self @ other, for two 2-D arrays: (n, d) @ (d, k) gives (n, k). For out = A @ B, the
        gradients are dA = dout @ B.T and dB = A.T @ dout: each has its input's shape. Raise
        ValueError for any other number of axes: NumPy multiplies those too, but these gradients
        would be wrong for them, sometimes without an error."""
        other = as_tensor(other)
        if self.data.ndim != 2 or other.data.ndim != 2:
            raise ValueError(
                f"@ needs two 2-D arrays, not {self.shape} and {other.shape}: pass one row as X[:1], not X[0]"
            )
        out = Tensor(self.data @ other.data, (self, other), "@")

        def _backward():
            self.grad += out.grad @ other.data.T
            other.grad += self.data.T @ out.grad

        out._backward = _backward
        return out

    def relu(self):
        """max(0, x) element by element. The gradient passes where x > 0, and is 0 elsewhere."""
        out = Tensor(np.maximum(self.data, 0.0), (self,), "relu")

        def _backward():
            self.grad += (self.data > 0) * out.grad

        out._backward = _backward
        return out

    def tanh(self):
        """tanh element by element; the gradient is 1 - tanh(x) ** 2. Complete."""
        t = np.tanh(self.data)
        out = Tensor(t, (self,), "tanh")

        def _backward():
            self.grad += (1 - t * t) * out.grad

        out._backward = _backward
        return out

    def sum(self):
        """The sum of every element, as a Tensor of shape (). Every element gets the output's
        gradient: d(sum)/dx_i = 1."""
        out = Tensor(self.data.sum(), (self,), "sum")

        def _backward():
            self.grad += np.ones_like(self.data) * out.grad

        out._backward = _backward
        return out

    def backward(self):
        """Fills in grad for every Tensor this one depends on, as Value.backward does: a
        topological order without recursion, zeros in the grad of every Tensor an operation made
        (one with inputs in _parents), this Tensor's grad set to 1, then each _backward in reverse
        order. Only a Tensor with one element (a loss) can start it: raise ValueError for any other,
        since a gradient is the slope of one number."""
        if self.data.size != 1:
            raise ValueError(f"backward() needs a single number, such as a loss; this has shape {self.shape}")
        topo, seen = [], set()
        stack = [(self, False)]
        while stack:
            t, done = stack.pop()
            if done:
                topo.append(t)
                continue
            if id(t) in seen:
                continue
            seen.add(id(t))
            stack.append((t, True))
            for parent in t._parents:
                if id(parent) not in seen:
                    stack.append((parent, False))
        for t in topo:
            if t._parents:
                t.grad = np.zeros_like(t.data)
        self.grad = np.ones_like(self.data)
        for t in reversed(topo):
            t._backward()

    # Built from the operations above. Complete.
    def __neg__(self):
        return self * -1.0

    def __sub__(self, other):
        return self + (-as_tensor(other))

    def __radd__(self, other):
        return self + other

    def __rmul__(self, other):
        return self * other

    def mean(self):
        return self.sum() * (1.0 / self.data.size)

    def __repr__(self):
        return f"Tensor(shape={self.shape}, op={self.op!r})"


def cross_entropy(logits, labels):
    """Chapter 49's cross-entropy as one Tensor operation: logits (n, k), labels n class numbers.

    Forward: the mean of -log_softmax(logits)[row, label], computed with the max subtracted so it
    never overflows, and never as the log of a softmax, which rounds to 0 for a logit far below the
    largest. Backward: the logits get (softmax(logits) - one_hot(labels)) / n, times the output's
    gradient. Doing it as one operation is faster and more stable than building it from exp, sum
    and log.
    """
    labels = np.asarray(labels)
    z = logits.data - logits.data.max(axis=1, keepdims=True)
    log_probs = z - np.log(np.exp(z).sum(axis=1, keepdims=True))
    n = len(labels)
    out = Tensor(-log_probs[np.arange(n), labels].mean(), (logits,), "cross_entropy")

    def _backward():
        g = np.exp(log_probs)
        g[np.arange(n), labels] -= 1.0
        logits.grad += g / n * out.grad

    out._backward = _backward
    return out
