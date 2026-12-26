import numpy as np
from sklearn.metrics import confusion_matrix, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.metrics import roc_curve as sk_roc_curve

from metrics import auc, confusion, precision_recall_f1, roc_curve, threshold_for_precision


def test_confusion_and_rates_match_scikit_learn():
    rng = np.random.default_rng(1)
    for _ in range(20):
        y = (rng.random(50) < 0.2).astype(int)
        pred = (rng.random(50) < 0.25).astype(int)
        assert confusion(y, pred) == tuple(int(v) for v in confusion_matrix(y, pred, labels=[0, 1]).ravel())
        expected = (
            precision_score(y, pred, zero_division=0), recall_score(y, pred, zero_division=0), f1_score(y, pred, zero_division=0)
        )
        assert np.allclose(precision_recall_f1(y, pred), expected), f"{precision_recall_f1(y, pred)} vs {expected}"
    assert precision_recall_f1(np.array([1, 0, 1]), np.array([0, 0, 0])) == (0.0, 0.0, 0.0), (
        "no message called spam: precision has no denominator, and is 0.0"
    )
    assert precision_recall_f1(np.array([0, 0]), np.array([0, 1])) == (0.0, 0.0, 0.0), (
        "no spam at all: recall has no denominator, and is 0.0 too"
    )
    assert confusion([1, 0, 1, 0], [True, True, False, False]) == (1, 1, 1, 1), "lists and booleans work too"


def test_threshold_for_precision():
    y = np.array([1, 1, 0, 1, 0, 0, 1, 0])
    scores = np.array([0.95, 0.9, 0.85, 0.7, 0.6, 0.4, 0.3, 0.1])
    assert threshold_for_precision(y, scores, 1.0) == (0.9, 1.0, 0.5), "only the top two are all spam"
    t, p, r = threshold_for_precision(y, scores, 0.75)
    assert (t, p, r) == (0.7, 0.75, 0.75), f"0.7 calls 4 spam, 3 of them right; got {(t, p, r)}"
    assert threshold_for_precision(np.array([0, 1]), np.array([0.9, 0.1]), 0.9) is None, "nothing reaches 0.9"
    assert threshold_for_precision([1, 1], [0.5, 0.5], 0.9) == (0.5, 1.0, 1.0), "lists work, and the lowest score is a candidate too"
    y, scores = np.array([1] * 44 + [0, 1]), np.arange(46, 0, -1) / 46
    assert threshold_for_precision(y, scores, 0.98)[0] == scores[43], "44 of 45 is 97.8%, which isn't 98%: don't round"
    assert threshold_for_precision(np.array([1, 1, 1, 1, 0, 0]), np.array([0.9, 0.8, 0.7, 0.6, 0.5, 0.1]), 0.8) == (0.6, 1.0, 1.0), (
        "0.5 reaches 80% too, but 0.6 catches the same spam and hides no ham"
    )
    rng = np.random.default_rng(2)
    for _ in range(10):
        y = (rng.random(200) < 0.3).astype(int)
        scores = np.round(rng.random(200) + 0.5 * y, 2)
        got = threshold_for_precision(y, scores, 0.9)
        candidates = [t for t in np.unique(scores) if precision_recall_f1(y, scores >= t)[0] >= 0.9]
        recall = {t: precision_recall_f1(y, scores >= t)[1] for t in candidates}
        assert got[2] == max(recall.values()), "the most recall that the target precision allows"
        assert got[0] == max(t for t in candidates if recall[t] == got[2]), "and of thresholds with that recall, the highest"


def test_roc_curve_and_auc_match_scikit_learn():
    rng = np.random.default_rng(3)
    fpr, tpr = roc_curve([0, 1], [0.2, 0.7])
    assert fpr.tolist() == [0, 0, 1] and tpr.tolist() == [0, 1, 1], "lists work too"
    for digits in (1, 1, 1, 1, 1, 12, 12, 12, 12, 12):  # many ties, then none
        y = (rng.random(300) < 0.25).astype(int)
        scores = np.round(rng.random(300) + 0.6 * y, digits)
        fpr, tpr = roc_curve(y, scores)
        sk_fpr, sk_tpr, _ = sk_roc_curve(y, scores, drop_intermediate=False)
        assert np.allclose(fpr, sk_fpr) and np.allclose(tpr, sk_tpr), "one point per distinct score, ties together"
        assert np.isclose(auc(fpr, tpr), roc_auc_score(y, scores))
