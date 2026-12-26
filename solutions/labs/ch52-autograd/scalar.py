"""Automatic differentiation on single numbers (Chapter 52).

Every Value remembers the Values it was computed from and how. backward() then walks that graph from
the output back to the inputs, applying the chain rule once per operation, so every input learns how
the output changes with it: its gradient. This is the whole idea behind PyTorch's autograd, on one
number at a time.
"""

import math


class Value:
    """A number that remembers where it came from.

    data is the number. grad is d(output)/d(this), filled in by backward(). Each operation makes a
    new Value whose _prev holds its inputs and whose _backward adds this Value's share of the
    gradient to each input's grad. Add with +=, never =: a Value used twice gets gradient from both.
    An operation's other input may be a Value or a plain number: wrap a number in a Value first.
    """

    def __init__(self, data, children=(), op=""):
        self.data = float(data)
        self.grad = 0.0
        self._backward = lambda: None
        self._prev = tuple(children)
        self.op = op

    def __add__(self, other):
        """self + other. Both inputs get the output's gradient unchanged: d(a + b)/da = 1."""
        other = other if isinstance(other, Value) else Value(other)
        out = Value(self.data + other.data, (self, other), "+")

        def _backward():
            self.grad += out.grad
            other.grad += out.grad

        out._backward = _backward
        return out

    def __mul__(self, other):
        """self * other. Each input gets the output's gradient times the other input's value."""
        other = other if isinstance(other, Value) else Value(other)
        out = Value(self.data * other.data, (self, other), "*")

        def _backward():
            self.grad += other.data * out.grad
            other.grad += self.data * out.grad

        out._backward = _backward
        return out

    def __pow__(self, k):
        """self ** k, for a plain number k. d(x ** k)/dx = k * x ** (k - 1)."""
        if not isinstance(k, (int, float)):
            raise TypeError("only a plain int or float exponent")
        out = Value(self.data**k, (self,), f"**{k}")

        def _backward():
            self.grad += k * self.data ** (k - 1) * out.grad

        out._backward = _backward
        return out

    def tanh(self):
        """tanh(self), from math.tanh: written out with exp, it overflows for x above 355.
        d(tanh x)/dx = 1 - tanh(x) ** 2, which reuses the output."""
        t = math.tanh(self.data)
        out = Value(t, (self,), "tanh")

        def _backward():
            self.grad += (1 - t * t) * out.grad

        out._backward = _backward
        return out

    def exp(self):
        """e ** self. Its derivative is itself."""
        e = math.exp(self.data)
        out = Value(e, (self,), "exp")

        def _backward():
            self.grad += e * out.grad

        out._backward = _backward
        return out

    def relu(self):
        """max(0, self). The gradient passes through where self > 0, and is 0 elsewhere (at 0 too).
        nan must stay nan, and Python's max(0.0, nan) is 0.0: write max(nan, 0.0), which is nan."""
        out = Value(max(self.data, 0.0), (self,), "relu")

        def _backward():
            self.grad += (1.0 if self.data > 0 else 0.0) * out.grad

        out._backward = _backward
        return out

    def backward(self):
        """Fills in grad for every Value this one depends on.

        Order the graph topologically, inputs before the Values made from them, with each Value
        once even when it's used many times. Set the grad of every Value an operation made (one
        with inputs in _prev) to 0: otherwise a second backward() through the same Values would pass
        the first one's gradients on again. A Value you made yourself keeps its grad, so that
        gradients add up across calls. Set this Value's grad to 1, then call _backward on each
        Value in reverse order, so a Value passes its gradient on only after every Value made from
        it has added to it. Don't recurse: a chain of thousands of operations would pass Python's
        recursion limit. Use your own stack.
        """
        topo, seen = [], set()
        stack = [(self, False)]
        while stack:
            v, done = stack.pop()
            if done:
                topo.append(v)
                continue
            if id(v) in seen:
                continue
            seen.add(id(v))
            stack.append((v, True))
            for child in v._prev:
                if id(child) not in seen:
                    stack.append((child, False))
        for v in topo:
            if v._prev:
                v.grad = 0.0
        self.grad = 1.0
        for v in reversed(topo):
            v._backward()

    # The rest is built from the operations above. Complete.
    def __neg__(self):
        return self * -1

    def __sub__(self, other):
        return self + (-other)

    def __rsub__(self, other):
        return other + (-self)

    def __radd__(self, other):
        return self + other

    def __rmul__(self, other):
        return self * other

    def __truediv__(self, other):
        return self * other**-1

    def __rtruediv__(self, other):
        return other * self**-1

    def __repr__(self):
        return f"Value(data={self.data:.6g}, grad={self.grad:.6g})"
