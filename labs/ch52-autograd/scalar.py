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
        raise NotImplementedError("__add__: not written yet (Step 1)")

    def __mul__(self, other):
        """self * other. Each input gets the output's gradient times the other input's value."""
        raise NotImplementedError("__mul__: not written yet (Step 1)")

    def __pow__(self, k):
        """self ** k, for a plain number k. d(x ** k)/dx = k * x ** (k - 1)."""
        raise NotImplementedError("__pow__: not written yet (Step 1)")

    def tanh(self):
        """tanh(self), from math.tanh: written out with exp, it overflows for x above 355.
        d(tanh x)/dx = 1 - tanh(x) ** 2, which reuses the output."""
        raise NotImplementedError("tanh: not written yet (Step 1)")

    def exp(self):
        """e ** self. Its derivative is itself."""
        raise NotImplementedError("exp: not written yet (Step 1)")

    def relu(self):
        """max(0, self). The gradient passes through where self > 0, and is 0 elsewhere (at 0 too).
        nan must stay nan, and Python's max(0.0, nan) is 0.0: write max(nan, 0.0), which is nan."""
        raise NotImplementedError("relu: not written yet (Step 1)")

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
        raise NotImplementedError("backward: not written yet (Step 1)")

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
