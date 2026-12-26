"""Derivatives you can check (Chapter 49).

A gradient worked out by hand is easy to get subtly wrong: a missing factor of 2, a sign, a transpose.
The fix is the same as for any code you can't eyeball: test it against a slow, obviously correct
version. Here the slow version is a numeric derivative, computed by nudging each input a little.
"""

import numpy as np


def numeric_grad(f, x, h=1e-5):
    """The gradient of f at x by central differences.

    f takes a float array shaped like x and returns one number. For each element x[i], the slope is
    (f(x with x[i] + h) - f(x with x[i] - h)) / (2 * h). Returns a float array of x's shape.

    Work on a float copy of x: an integer array would round x[i] + h back to x[i], and the caller's
    array must come back unchanged. Put each element back before nudging the next one.
    """
    x = np.array(x, dtype=float)
    grad = np.zeros_like(x)
    for i in np.ndindex(x.shape):
        old = x[i]
        x[i] = old + h
        up = float(f(x))  # a number, not a view: an f that returns part of x returns what x holds later
        x[i] = old - h
        down = float(f(x))
        x[i] = old
        grad[i] = (up - down) / (2 * h)
    return grad


def relative_error(a, b):
    """The largest |a - b| over all elements, relative to the largest |a| or |b| (at least 1e-8).

    About 1e-7 or less means two gradients agree; 1e-2 or more means one of them is wrong. Measuring
    against the largest value, not each element's own, keeps a tiny element's rounding noise from
    looking like a wrong gradient.
    """
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    scale = max(float(np.max(np.abs(a))), float(np.max(np.abs(b))), 1e-8)
    return float(np.max(np.abs(a - b)) / scale)
