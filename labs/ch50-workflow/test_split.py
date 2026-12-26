import hashlib

import numpy as np

from data import make_messages
from split import bucket, group_folds, normalize, split_by_text


def test_normalize_and_bucket():
    assert normalize("  Ok   LAR...\tJoking\n") == "ok lar... joking", "lowercase, one space per run, none at the ends"
    assert normalize("ok!\u00a0\u2003Bye.") == "ok! bye.", "any whitespace counts, a non-breaking space too; punctuation stays"
    expected = int(hashlib.sha256("0:hello".encode()).hexdigest()[:8], 16) / 16**8
    assert bucket("hello") == expected, f"the first 8 hex digits of sha256('0:hello') over 16**8 is {expected}"
    pound = int(hashlib.sha256("3:win £100".encode("utf-8")).hexdigest()[:8], 16) / 16**8
    assert bucket("win £100", seed=3) == pound, "the seed goes first, and the text is UTF-8"
    values = [bucket(f"message {i}") for i in range(2000)]
    assert all(0 <= v < 1 for v in values) and 0.45 < np.mean(values) < 0.55, "spread evenly over [0, 1)"


def test_split_keeps_every_copy_on_one_side():
    texts, _ = make_messages(2000, seed=3)
    train, valid, test = split_by_text(texts, seed=1)
    together = np.sort(np.concatenate([train, valid, test]))
    assert np.array_equal(together, np.arange(len(texts))), "every row exactly once"
    for part in (train, valid, test):
        assert np.array_equal(part, np.sort(part)), "row numbers in ascending order"
    sides = {}
    for name, part in (("train", train), ("valid", valid), ("test", test)):
        for i in part:
            sides.setdefault(normalize(texts[i]), set()).add(name)
    split_up = [k for k, s in sides.items() if len(s) > 1]
    assert not split_up, f"{len(split_up)} messages have copies on two sides, such as {split_up[0]!r}"
    keys = [{normalize(texts[i]) for i in p} for p in (train, valid, test)]
    shares = [len(k) / len(sides) for k in keys]
    assert abs(shares[0] - 0.6) < 0.05 and abs(shares[1] - 0.2) < 0.05, f"distinct messages near 0.6, 0.2, 0.2: {shares}"
    for i in valid:
        b = bucket(normalize(texts[i]), 1)
        assert 0.6 <= b < 0.8, "validation is the bucket range [0.6, 0.8)"
    variants = [v for i in range(40) for v in (f"Call me {i} NOW", f"call me {i}  now", f" CALL ME {i}\tnow ")]
    sides = split_by_text(variants, seed=1)
    for i in range(40):
        where = [next(n for n, part in enumerate(sides) if 3 * i + j in part) for j in range(3)]
        assert len(set(where)) == 1, f"{variants[3 * i]!r} and its copies in other case and spacing split up: {where}"
    train, valid, test = split_by_text(texts, seed=1, shares=(0.5, 0.3, 0.2))
    for part, low, high in ((train, 0.0, 0.5), (valid, 0.5, 0.8), (test, 0.8, 1.0)):
        assert all(low <= bucket(normalize(texts[i]), 1) < high for i in part), "shares sets the bucket ranges"


def test_split_is_stable_as_data_grows():
    texts, _ = make_messages(1000, seed=4)
    more, _ = make_messages(500, seed=5)
    before = split_by_text(texts, seed=2)
    after = split_by_text(more + texts, seed=2)
    for name, a, b in zip(("train", "valid", "test"), before, after):
        assert np.array_equal(a + len(more), b[b >= len(more)]), (
            f"a message must keep its side ({name}) when new messages arrive: hash it, don't shuffle"
        )


def test_group_folds():
    texts, _ = make_messages(1200, seed=6)
    folds = group_folds(texts, k=5, seed=9)
    assert len(folds) == 5
    seen = np.concatenate([valid for _, valid in folds])
    assert np.array_equal(np.sort(seen), np.arange(len(texts))), "every row is validation exactly once"
    for train, valid in folds:
        assert np.array_equal(np.sort(np.concatenate([train, valid])), np.arange(len(texts))), "train is the rest"
        overlap = {normalize(texts[i]) for i in train} & {normalize(texts[i]) for i in valid}
        assert not overlap, f"{len(overlap)} messages are in a fold's training and validation rows"
    keys = list(dict.fromkeys(normalize(t) for t in texts))
    order = np.random.default_rng(9).permutation(len(keys))
    fold_of = {keys[j]: i % 5 for i, j in enumerate(order)}
    for f, (_, valid) in enumerate(folds):
        assert all(fold_of[normalize(texts[i])] == f for i in valid), (
            "distinct keys in order of first appearance, one permutation, key at shuffled position i in fold i % k"
        )
    variants = [v for i in range(30) for v in (f"Call me {i} NOW", f"call me {i}  now", f" CALL ME {i}\tnow ")]
    three = group_folds(variants, k=3, seed=1)
    assert len(three) == 3, "k sets the number of folds"
    seen = np.sort(np.concatenate([valid for _, valid in three]))
    assert np.array_equal(seen, np.arange(len(variants))), "with k=3 too, every row is validation exactly once: fold i % k"
    for _, valid in three:
        assert len(valid) % 3 == 0 and all(set(range(3 * (i // 3), 3 * (i // 3) + 3)) <= set(valid) for i in valid), (
            "copies in other case and spacing share a fold"
        )
