"""The whole workflow in one function (Chapter 49): split, features, train, pick a threshold, test.

The starter's version runs and reports good numbers. It also leaks the test set into training three
ways. Step 5 finds and fixes them.
"""

from typing import NamedTuple

import numpy as np

from features import Tfidf
from logreg import fit_logreg, predict_proba
from metrics import auc, precision_recall_f1, roc_curve, threshold_for_precision


class Report(NamedTuple):
    train: np.ndarray
    valid: np.ndarray
    test: np.ndarray
    vectorizer: Tfidf
    model: object
    threshold: float
    valid_metrics: dict
    test_metrics: dict


def evaluate(y, scores, threshold):
    """Precision, recall and F1 at the threshold, and the area under the ROC curve. Complete."""
    p, r, f1 = precision_recall_f1(y, scores >= threshold)
    return {"precision": p, "recall": r, "f1": f1, "auc": auc(*roc_curve(y, scores))}


def run(texts, labels, seed=0, lam=1e-4, target_precision=0.98, min_df=2, epochs=4000):
    """Splits 60/20/20, trains on the training rows, picks the threshold that reaches
    target_precision, and measures the test rows. Returns a Report."""
    labels = np.asarray(labels)
    vectorizer = Tfidf(min_df=min_df).fit(texts)
    X = vectorizer.transform(texts)
    order = np.random.default_rng(seed).permutation(len(texts))
    cut1, cut2 = int(0.6 * len(texts)), int(0.8 * len(texts))
    train, valid, test = np.sort(order[:cut1]), np.sort(order[cut1:cut2]), np.sort(order[cut2:])
    model = fit_logreg(X[train], labels[train], lam=lam, epochs=epochs)
    valid_scores = predict_proba(X[valid], model)
    test_scores = predict_proba(X[test], model)
    found = threshold_for_precision(labels[test], test_scores, target_precision)
    threshold = found[0] if found else 0.5
    return Report(
        train, valid, test, vectorizer, model, threshold,
        evaluate(labels[valid], valid_scores, threshold),
        evaluate(labels[test], test_scores, threshold),
    )
