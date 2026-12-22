import numpy as np

from data import make_messages
from features import Tfidf
from logreg import fit_logreg, predict_proba
from metrics import threshold_for_precision
from pipeline import run
from split import normalize

TEXTS, LABELS = make_messages(1500, seed=7)


def report():
    if not hasattr(report, "cached"):
        report.cached = run(TEXTS, LABELS, seed=1, epochs=300)
    return report.cached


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


def test_features_are_learned_from_training_rows_only():
    r = report()
    own = Tfidf(min_df=2).fit([TEXTS[i] for i in r.train])
    assert r.vectorizer.vocabulary_ == own.vocabulary_ and np.allclose(r.vectorizer.idf_, own.idf_), (
        "the vectorizer's vocabulary and weights must come from the training messages alone: "
        "fitting it on every message lets the test set shape the features"
    )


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


def test_the_report_holds_together():
    r = report()
    assert len(r.train) + len(r.valid) + len(r.test) == len(TEXTS)
    assert set(r.test_metrics) == {"precision", "recall", "f1", "auc"}
    assert r.test_metrics["f1"] > 0.85 and r.test_metrics["auc"] > 0.95, f"test metrics {r.test_metrics}"
    X = r.vectorizer.transform(TEXTS)
    own = fit_logreg(X[r.train], LABELS[r.train], epochs=300)
    assert np.allclose(r.model.w, own.w) and np.isclose(r.model.b, own.b), (
        "the model trains on the training rows alone: validation picks the threshold, so it must stay unseen"
    )
