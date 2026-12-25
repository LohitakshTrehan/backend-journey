"""Chapter 40's sampler, ported from sampling.mjs to Python. Complete.

Same order as llama.cpp: top-k, then top-p, then temperature, then one draw. seeded_random is the
same mulberry32 generator, bit for bit, so a seed gives the same draws as in Chapter 40:
test_ports.py checks both against output saved from the JavaScript. Probabilities can differ from
JavaScript's in the last bit (Python's math.exp and V8's Math.exp round differently), so a draw that
lands within rounding of a boundary between two tokens could pick the other one; that's rare enough
that no seeded draw in the tests does.
"""

import math
import random as _stdlib_random


def softmax(logits, temperature=1.0):
    """Probabilities from logits at a temperature, with the largest logit subtracted first."""
    if not temperature > 0:
        raise ValueError("temperature must be above 0: use argmax for 0")
    top = max(logits)
    exps = [math.exp((x - top) / temperature) for x in logits]
    total = 0.0
    for e in exps:  # left to right, as JavaScript adds; Python's sum() compensates, and can differ
        total += e
    return [e / total for e in exps]


def argmax(logits):
    """The index of the largest logit; the first one if several tie."""
    best = 0
    for i, x in enumerate(logits):
        if x > logits[best]:
            best = i
    return best


def top_k(logits, k):
    """Keeps the k largest logits (ties to the lower index) and sets the rest to -inf."""
    if k <= 0 or k >= len(logits):
        return list(logits)
    keep = set(sorted(range(len(logits)), key=lambda i: (-logits[i], i))[:k])
    return [x if i in keep else -math.inf for i, x in enumerate(logits)]


def top_p(logits, p):
    """Keeps the smallest set of the likeliest tokens whose probabilities, at temperature 1, reach p."""
    if p >= 1:
        return list(logits)
    probs = softmax(logits)
    keep, total = set(), 0.0
    for i in sorted(range(len(probs)), key=lambda i: (-probs[i], i)):
        if probs[i] == 0:
            break
        keep.add(i)
        total += probs[i]
        if total >= p:
            break
    return [x if i in keep else -math.inf for i, x in enumerate(logits)]


def sample(logits, temperature=1.0, k=0, p=1.0, random=None):
    """One token index from logits. Temperature 0 is greedy (argmax, no draw). Otherwise top-k, then
    top-p, then softmax at the temperature, then one draw from random(), a number in [0, 1): the
    first token whose running total of probability passes it. random defaults to Python's
    random.random, as JavaScript's to Math.random."""
    if random is None:
        random = _stdlib_random.random
    logits = [float(x) for x in logits]
    if temperature == 0:
        return argmax(logits)
    probs = softmax(top_p(top_k(logits, k), p), temperature)
    r = random()
    total = 0.0
    for i, q in enumerate(probs):
        total += q
        if r < total:
            return i
    for i in range(len(probs) - 1, -1, -1):
        if probs[i] > 0:
            return i
    return argmax(logits)


def _imul(a, b):
    """JavaScript's Math.imul: the low 32 bits of a * b, as a signed number."""
    r = (a * b) & 0xFFFFFFFF
    return r - 0x100000000 if r & 0x80000000 else r


def seeded_random(seed):
    """mulberry32: a function returning the same numbers in [0, 1) as Chapter 40's seededRandom(seed)."""
    a = seed & 0xFFFFFFFF

    def next_number():
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = a
        t = _imul(t ^ (t >> 15), t | 1) & 0xFFFFFFFF
        t ^= (t + _imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF
        t &= 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return next_number
