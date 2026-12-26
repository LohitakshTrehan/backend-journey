import numpy as np

from data import make_messages
from features import Tfidf
from logreg import fit_logreg, predict_proba
from metrics import threshold_for_precision
from pipeline import evaluate, run
from split import normalize, split_by_text

TEXTS, LABELS = make_messages(1500, seed=7)
# The made-up messages separate perfectly, so every threshold scores 100%. A tenth of the labels
# flipped makes the second run's threshold and metrics depend on which rows they come from.
NOISY = LABELS.copy()
NOISY[np.random.default_rng(0).random(len(LABELS)) < 0.1] ^= 1


def report():
    if not hasattr(report, "cached"):
        report.cached = run(TEXTS, LABELS, seed=1, epochs=300)
    return report.cached


def other():
    """A second run with every setting changed, to check that run passes each one on."""
    if not hasattr(other, "cached"):
        other.cached = run(TEXTS, NOISY, seed=2, lam=1e-3, target_precision=0.6, min_df=3, epochs=100)
    return other.cached


def test_no_message_is_on_two_sides():
    r = report()
    seen = {}
    for name, part in (("train", r.train), ("valid", r.valid), ("test", r.test)):
        for i in part:
            seen.setdefault(normalize(TEXTS[i]), set()).add(name)
    both = [k for k, s in seen.items() if "train" in s and len(s) > 1]
    assert not both, (
        f"{len(both)} messages are in training and also in validation or test, such as {both[0]!r}: "
        "the model is tested on what it memorized"
    )
    for r, seed in ((r, 1), (other(), 2)):
        for name, got, want in zip(("train", "valid", "test"), (r.train, r.valid, r.test), split_by_text(TEXTS, seed)):
            assert np.array_equal(got, want), (
                f"the {name} rows must be split_by_text(texts, seed)'s, with seed {seed}: no copy may span "
                "validation and test either, or the threshold sees test messages"
            )


def test_features_are_learned_from_training_rows_only():
    r = report()
    own = Tfidf(min_df=2).fit([TEXTS[i] for i in r.train])
    assert r.vectorizer.vocabulary_ == own.vocabulary_ and np.allclose(r.vectorizer.idf_, own.idf_), (
        "the vectorizer's vocabulary and weights must come from the training messages alone: "
        "fitting it on every message lets the test set shape the features"
    )
    o = other()
    own = Tfidf(min_df=3).fit([TEXTS[i] for i in o.train])
    assert o.vectorizer.vocabulary_ == own.vocabulary_, "run passes min_df on to the vectorizer"


def test_threshold_is_chosen_without_the_test_set():
    r = report()
    flipped = LABELS.copy()
    flipped[r.test] = 1 - flipped[r.test]
    again = run(TEXTS, flipped, seed=1, epochs=300)
    assert again.threshold == r.threshold, (
        f"flipping every test label moved the threshold from {r.threshold} to {again.threshold}: "
        "it was tuned on the test set, so the test score is a promise it can't keep"
    )
    X = r.vectorizer.transform(TEXTS)
    found = threshold_for_precision(LABELS[r.valid], predict_proba(X[r.valid], r.model), 0.98)
    assert found is not None and np.isclose(r.threshold, found[0]), (
        f"threshold {r.threshold} should be the one the validation rows pick, {found and found[0]}"
    )
    o = other()
    X = o.vectorizer.transform(TEXTS)
    found = threshold_for_precision(NOISY[o.valid], predict_proba(X[o.valid], o.model), 0.6)
    assert found is not None and np.isclose(o.threshold, found[0]), "run passes target_precision on"


def test_the_report_holds_together():
    r = report()
    assert len(r.train) + len(r.valid) + len(r.test) == len(TEXTS)
    assert set(r.test_metrics) == {"precision", "recall", "f1", "auc"}
    assert r.test_metrics["f1"] > 0.85 and r.test_metrics["auc"] > 0.95, f"test metrics {r.test_metrics}"
    assert run(TEXTS, LABELS, target_precision=1.01, epochs=1).threshold == 0.5, (
        "when no threshold reaches the target, run falls back to 0.5"
    )
    X = r.vectorizer.transform(TEXTS)
    own = fit_logreg(X[r.train], LABELS[r.train], epochs=300)
    assert np.allclose(r.model.w, own.w) and np.isclose(r.model.b, own.b), (
        "the model trains on the training rows alone: validation picks the threshold, so it must stay unseen"
    )
    o = other()
    Xo = o.vectorizer.transform(TEXTS)
    own = fit_logreg(Xo[o.train], NOISY[o.train], lam=1e-3, epochs=100)
    assert np.allclose(o.model.w, own.w), "run passes lam and epochs on to fit_logreg"
    for part, metrics, name in ((o.valid, o.valid_metrics, "valid"), (o.test, o.test_metrics, "test")):
        expected = evaluate(NOISY[part], predict_proba(Xo[part], o.model), o.threshold)
        assert metrics == expected, f"{name}_metrics must be measured on the {name} rows, at the chosen threshold"
