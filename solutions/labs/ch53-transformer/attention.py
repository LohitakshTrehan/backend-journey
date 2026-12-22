"""Attention from scratch in NumPy (Chapter 53).

Shapes put the sequence second to last and the features last: q, k and v are (..., T, d), so the same
code works for one sequence (T, d), a batch (B, T, d), or a batch of heads (B, H, T, d).
"""

import math

import numpy as np


def softmax(x, axis=-1):
    """Chapter 48's stable softmax along an axis. Complete. A row of all -inf would be nan; a causal
    mask never makes one, since every position may look at itself."""
    shifted = x - x.max(axis=axis, keepdims=True)
    e = np.exp(shifted)
    return e / e.sum(axis=axis, keepdims=True)


def causal_mask(T):
    """A (T, T) array of booleans: True where position i may look at position j, which is j <= i.
    Each position sees itself and everything before it, never what comes after."""
    return np.tril(np.ones((T, T), dtype=bool))


def attention(q, k, v, mask=None):
    """Scaled dot-product attention: returns (out, weights).

    scores = q @ k's last two axes swapped, divided by sqrt(d), the size of q's last axis: one score
    per pair of positions, (..., T, T). Keep q's dtype: divide by math.sqrt(d), a Python float.
    np.sqrt(d) is a float64 NumPy number, and NumPy 2 makes a float32 array divided by it float64.
    Where mask is False, set the score to -inf, so that position gets weight 0. weights = softmax of
    the scores along the last axis: each row sums to 1. out = weights @ v, (..., T, d). mask, when
    given, is (T, T) and broadcasts over the leading axes.
    """
    d = q.shape[-1]
    scores = q @ np.swapaxes(k, -1, -2) / math.sqrt(d)
    if mask is not None:
        scores = np.where(mask, scores, -np.inf)
    weights = softmax(scores, axis=-1)
    return weights @ v, weights


def split_heads(x, n_heads):
    """(..., T, C) to (..., n_heads, T, C // n_heads): head h gets features h * D to (h + 1) * D - 1,
    with D = C // n_heads. Raises ValueError unless n_heads divides C."""
    *lead, T, C = x.shape
    if C % n_heads:
        raise ValueError(f"{n_heads} heads don't divide {C} features")
    D = C // n_heads
    return np.swapaxes(x.reshape(*lead, T, n_heads, D), -3, -2)


def merge_heads(x):
    """The reverse of split_heads: (..., n_heads, T, D) to (..., T, n_heads * D)."""
    *lead, H, T, D = x.shape
    return np.swapaxes(x, -3, -2).reshape(*lead, T, H * D)


def multi_head_attention(x, w_qkv, w_out, n_heads, causal=True):
    """Multi-head self-attention over x, (..., T, C), with no biases.

    qkv = x @ w_qkv, (..., T, 3C); q, k and v are its first, second and third C columns. Split each
    into n_heads heads with split_heads, run attention on every head at once (with causal_mask(T)
    when causal), merge the heads back with merge_heads, and return that @ w_out, (..., T, C).
    """
    C = x.shape[-1]
    qkv = x @ w_qkv
    q, k, v = (split_heads(qkv[..., i * C:(i + 1) * C], n_heads) for i in range(3))
    out, _ = attention(q, k, v, causal_mask(x.shape[-2]) if causal else None)
    return merge_heads(out) @ w_out


def sinusoidal_positions(T, C):
    """The original transformer's fixed position vectors: a (T, C) array.

    Row pos, column 2i is sin(pos / 10000 ** (2i / C)), and column 2i + 1 is cos of the same angle,
    so each pair of columns turns at its own speed, from one radian per position to far slower. Raises
    ValueError for an odd C.
    """
    if C % 2:
        raise ValueError("C must be even: the columns come in sin and cos pairs")
    pos = np.arange(T)[:, None]
    rate = 1.0 / 10000 ** (np.arange(0, C, 2) / C)
    pe = np.empty((T, C))
    pe[:, 0::2] = np.sin(pos * rate)
    pe[:, 1::2] = np.cos(pos * rate)
    return pe
