"""Splitting data so the test set stays unseen (Chapter 49).

The SMS collection holds the same message more than once: "Sorry, I'll call later" appears 30 times.
Split by row, and copies land on both sides: the model is tested on messages it trained on, and its
score measures memory. So split by the message's text, and every copy goes to the same side.
"""

import hashlib
import re

import numpy as np

SHARES = (0.6, 0.2, 0.2)  # train, validation, test


def normalize(text):
    """The key that decides a message's side: lowercase, with every run of whitespace made one space
    and none at either end. "Ok  lar..." and "ok lar..." are the same message."""
    raise NotImplementedError("normalize: not written yet (Step 1)")


def bucket(key, seed=0):
    """A number in [0, 1) that depends only on the key and the seed: the first 8 hex digits of the
    SHA-256 of f"{seed}:{key}" (UTF-8), as an integer, divided by 16**8.

    A hash, not a shuffle: a message keeps its side when new data arrives, so last month's test
    messages never leak into this month's training set.
    """
    raise NotImplementedError("bucket: not written yet (Step 1)")


def split_by_text(texts, seed=0, shares=SHARES):
    """Row numbers for training, validation and test: (train, valid, test), three integer arrays in
    ascending order.

    A row goes to training when bucket(normalize(text), seed) < shares[0], to validation when it's
    below shares[0] + shares[1], and to test otherwise. Every copy of a message lands together.
    """
    raise NotImplementedError("split_by_text: not written yet (Step 1)")


def group_folds(texts, k=5, seed=0):
    """k folds for cross-validation, with every copy of a message in the same fold.

    Take the distinct keys (normalize) in order of first appearance, shuffle them once with
    np.random.default_rng(seed).permutation, and give the key at shuffled position i fold i % k.
    Returns a list of k pairs (train, valid) of ascending integer arrays: fold f's rows are valid,
    the rest train.
    """
    raise NotImplementedError("group_folds: not written yet (Step 1)")
