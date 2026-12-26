"""Judging a classifier (Chapter 50). 86.6% of the messages are ham, so a model that says "ham" to
everything is 86.6% accurate and catches no spam at all. Precision and recall say what accuracy hides.

y holds 0 and 1 labels; pred 0 and 1 (or False and True) predictions; scores floats, higher meaning
more likely spam. Each is an array or a list: np.asarray turns a list into an array. Spam (1) is the
positive class.
"""

import numpy as np


def confusion(y, pred):
    """(tn, fp, fn, tp) as ints: true negatives, false positives (ham called spam), false negatives
    (spam let through) and true positives."""
    y = np.asarray(y).astype(bool)
    pred = np.asarray(pred).astype(bool)
    return (int(np.sum(~y & ~pred)), int(np.sum(~y & pred)), int(np.sum(y & ~pred)), int(np.sum(y & pred)))


def precision_recall_f1(y, pred):
    """(precision, recall, f1) as floats.

    Precision: of the messages called spam, the share that is spam, tp / (tp + fp). Recall: of the
    spam, the share caught, tp / (tp + fn). F1: their harmonic mean, 2 p r / (p + r). A ratio whose
    denominator is 0 is 0.0, as scikit-learn's zero_division=0 gives.
    """
    _, fp, fn, tp = confusion(y, pred)
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * p * r / (p + r) if p + r else 0.0
    return float(p), float(r), float(f1)


def threshold_for_precision(y, scores, target):
    """The threshold with the most recall whose precision is at least target, on these rows.

    A message is called spam when its score is >= the threshold. Try every distinct score as the
    threshold. Recall never rises with it, so the lowest one whose precision reaches target has the
    most recall. When several thresholds share that recall, the answer is the highest of them, because
    all it drops is ham. Returns (threshold, precision, recall), or None when none reaches target.
    """
    y = np.asarray(y)
    scores = np.asarray(scores)
    best = None
    for t in np.unique(scores):
        p, r, _ = precision_recall_f1(y, scores >= t)
        if best and r < best[2]:
            break
        if p >= target:
            best = float(t), p, r
    return best


def roc_curve(y, scores):
    """The ROC curve: (fpr, tpr), two arrays, one point per threshold.

    Start at (0, 0), with no message called spam. Then lower the threshold through each distinct
    score, from the highest, and add the point (false positives / all ham, true positives / all
    spam) for calling spam every message scored at least that high. The last point is (1, 1).
    Matches scikit-learn's roc_curve with drop_intermediate=False.
    """
    y = np.asarray(y)
    scores = np.asarray(scores)
    order = np.argsort(-scores, kind="stable")
    s, t = scores[order], y[order]
    last = np.r_[np.flatnonzero(np.diff(s)), len(s) - 1]
    tp = np.cumsum(t)[last]
    fp = (last + 1) - tp
    return np.r_[0.0, fp / (len(y) - y.sum())], np.r_[0.0, tp / y.sum()]


def auc(x, y):
    """The area under a curve given by points, with the trapezoid rule: the sum, over neighboring
    points, of their x distance times their average y. Complete."""
    return float(np.trapezoid(y, x))
