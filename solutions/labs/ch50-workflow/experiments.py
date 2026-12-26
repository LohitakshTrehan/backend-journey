"""Chapter 50's experiments on the SMS Spam Collection. Complete: run fetch.py first, then

    uv run python experiments.py look      # the data: classes, copies, lengths
    uv run python experiments.py compare   # from scratch against scikit-learn, and a baseline
    uv run python experiments.py leaks     # what each of the starter's three leaks does
    uv run python experiments.py lambda    # choosing the penalty by cross-validation, by text and by row
    uv run python experiments.py words     # the weights, and the mistakes
    uv run python experiments.py all

Each prints Markdown tables. Copy them into notes/ch50.md.
"""

import sys
import time
from collections import Counter

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score

from data import load_sms
from features import Tfidf, tokenize
from logreg import fit_logreg, log_loss, predict_proba, sigmoid, sklearn_alpha
from metrics import precision_recall_f1, threshold_for_precision
from pipeline import evaluate, run
from split import group_folds, normalize, split_by_text

LAM = 1e-4
TARGET = 0.98
LAMS = (1e-7, 1e-6, 3e-6, 1e-5, 3e-5, 1e-4, 1e-3)


def table(header, rows):
    print("| " + " | ".join(header) + " |")
    print("| " + " | ".join("---" for _ in header) + " |")
    for row in rows:
        print("| " + " | ".join(str(c) for c in row) + " |")
    print()


def pct(x):
    return f"{100 * x:.1f}%"


def look(texts, y):
    keys = Counter(normalize(t) for t in texts)
    copies = sum(c - 1 for c in keys.values() if c > 1)
    print(f"{len(texts):,} messages: {int(y.sum()):,} spam ({pct(y.mean())}), {int(len(y) - y.sum()):,} ham.")
    print(f"{len(keys):,} distinct after normalizing; {copies:,} rows are copies of an earlier one.\n")
    table(["Most repeated message", "Times"], [[repr(k)[:60], c] for k, c in keys.most_common(5)])
    rows = []
    for name, label in (("ham", 0), ("spam", 1)):
        chosen = [t for t, l in zip(texts, y) if l == label]
        rows.append([
            name, int(np.median([len(t) for t in chosen])),
            pct(np.mean([any(ch.isdigit() for ch in t) for t in chosen])),
            pct(np.mean(["£" in t for t in chosen])),
            pct(np.mean(["free" in tokenize(t) for t in chosen])),
        ])
    table(["Class", "Median characters", "Has a digit", "Has £", "Says free"], rows)


def compare(texts, y):
    train, valid, test = split_by_text(texts)
    print(f"Split by text: {len(train):,} training, {len(valid):,} validation, {len(test):,} test rows.\n")
    rows = []
    majority = np.zeros(len(test))
    p, r, f1 = precision_recall_f1(y[test], majority)
    rows.append(["Always ham", "-", pct(np.mean(majority == y[test])), pct(p), pct(r), pct(f1), "-", "-"])
    ours = Tfidf(min_df=2).fit([texts[i] for i in train])
    X = ours.transform(texts)
    fit_scratch = {}
    for epochs in (4000, 8000):
        t0 = time.perf_counter()
        fit_scratch[epochs] = (fit_logreg(X[train], y[train], lam=LAM, epochs=epochs), time.perf_counter() - t0)
    theirs = TfidfVectorizer(min_df=2).fit([texts[i] for i in train])
    Z = theirs.transform(texts)
    t0 = time.perf_counter()
    sk = LogisticRegression(alpha=sklearn_alpha(LAM, len(train))).fit(Z[train], y[train])
    sk_seconds = time.perf_counter() - t0
    entries = [(f"From scratch, {e:,} epochs", predict_proba(X[valid], m), predict_proba(X[test], m), s)
               for e, (m, s) in fit_scratch.items()]
    entries.append(("scikit-learn (its own tokenizer)", sk.predict_proba(Z[valid])[:, 1], sk.predict_proba(Z[test])[:, 1], sk_seconds))
    for name, v, s, seconds in entries:
        threshold = threshold_for_precision(y[valid], v, TARGET)[0]
        at_half = precision_recall_f1(y[test], s >= 0.5)
        m = evaluate(y[test], s, threshold)
        rows.append([
            name, f"{seconds:.3f}", pct(np.mean((s >= threshold) == y[test])), pct(m["precision"]), pct(m["recall"]),
            pct(m["f1"]), f"{threshold:.3f}", f"{at_half[0]:.3f} / {at_half[1]:.3f}",
        ])
    print(f"Threshold chosen on validation for precision {TARGET}; test rows measured once.\n")
    table(["Model", "Fit seconds", "Accuracy", "Precision", "Recall", "F1", "Threshold", "Precision / recall at 0.5"], rows)
    m8 = fit_scratch[8000][0]
    sk_ours = LogisticRegression(alpha=sklearn_alpha(LAM, len(train)), tol=1e-10, max_iter=10_000).fit(X[train], y[train])
    print(f"On the same features, 8,000 epochs land within {np.max(np.abs(m8.w - sk_ours.coef_[0])):.1e} of "
          f"scikit-learn's weights, and {np.max(np.abs(predict_proba(X[test], m8) - sk_ours.predict_proba(X[test])[:, 1])):.1e} of its probabilities.\n")
    print(f"Average precision (area under the precision-recall curve) on test: "
          f"{average_precision_score(y[test], predict_proba(X[test], m8)):.3f}\n")


def sk_fit(X, y, lam):
    """scikit-learn's fit, run until it converges. Its default, tol=1e-4, stops early at small penalties,
    which is a penalty of its own, and where it stops depends on the machine's rounding."""
    return LogisticRegression(alpha=sklearn_alpha(lam, X.shape[0]), tol=1e-8, max_iter=100_000).fit(X, y)


def leaks(texts, y):
    print("Leak 1, copies on both sides. The starter's row split, seed 0, scored by scikit-learn's solver:\n")
    order = np.random.default_rng(0).permutation(len(texts))
    cut1, cut2 = int(0.6 * len(texts)), int(0.8 * len(texts))
    train, test = np.sort(order[:cut1]), np.sort(order[cut2:])
    vec = Tfidf(min_df=2).fit([texts[i] for i in train])
    X = vec.transform(texts)
    seen = {normalize(texts[i]) for i in train}
    copied = np.array([normalize(texts[i]) in seen for i in test])
    rows = []
    for lam in (1e-6, 1e-4):
        z = sk_fit(X[train], y[train], lam).decision_function(X[test])
        for name, mask in (("copied in training", copied), ("new", ~copied)):
            rows.append([lam, name, int(mask.sum()), pct(np.mean((z[mask] >= 0) == y[test][mask])), f"{log_loss(y[test][mask], z[mask]):.4f}"])
    table(["lam", "Test rows", "Rows", "Accuracy", "Log loss"], rows)

    print("Leak 2, features fitted on every message. Split by text, our model at lam 1e-4, threshold from validation:\n")
    rows = []
    for seed in range(3):
        train, valid, test = split_by_text(texts, seed)
        for name, fit_on in (("training rows", train), ("every row", np.arange(len(texts)))):
            vec = Tfidf(min_df=2).fit([texts[i] for i in fit_on])
            X = vec.transform(texts)
            m = fit_logreg(X[train], y[train], lam=LAM)
            threshold = threshold_for_precision(y[valid], predict_proba(X[valid], m), TARGET)[0]
            e = evaluate(y[test], predict_proba(X[test], m), threshold)
            rows.append([seed, name, len(vec.vocabulary_), pct(e["precision"]), pct(e["recall"]), f"{e['auc']:.4f}"])
    table(["Seed", "Vectorizer fitted on", "Vocabulary", "Test precision", "Test recall", "Test AUC"], rows)

    print(f"Leak 3, the threshold. The fixed pipeline's model; target precision {TARGET}:\n")
    rows = []
    for seed in range(3):
        r = run(texts, y, seed=seed)
        X = r.vectorizer.transform(texts)
        scores = predict_proba(X[r.test], r.model)
        tuned = threshold_for_precision(y[r.test], scores, TARGET)[0]
        honest = r.test_metrics
        cheat = evaluate(y[r.test], scores, tuned)
        rows.append([seed, f"{r.threshold:.3f}", pct(honest["precision"]), pct(honest["recall"]),
                     f"{tuned:.3f}", pct(cheat["precision"]), pct(cheat["recall"])])
    table(["Seed", "Validation's threshold", "Its test precision", "Its test recall",
           "Test's own threshold", "Precision", "Recall"], rows)


def row_folds(n, k=5, seed=0):
    """The leaky way: folds of rows, so copies of a message can sit in a fold's training and validation."""
    fold = np.empty(n, dtype=int)
    fold[np.random.default_rng(seed).permutation(n)] = np.arange(n) % k
    return [(np.flatnonzero(fold != f), np.flatnonzero(fold == f)) for f in range(k)]


def choose_lambda(texts, y):
    train, valid, test = split_by_text(texts)
    train_texts = [texts[i] for i in train]
    yt = y[train]
    results = {}
    for kind, folds in (("text", group_folds(train_texts, k=5)), ("row", row_folds(len(train_texts)))):
        for lam in LAMS:
            losses, f1s = [], []
            for fold_train, fold_valid in folds:
                vec = Tfidf(min_df=2).fit([train_texts[i] for i in fold_train])
                X = vec.transform(train_texts)
                z = sk_fit(X[fold_train], yt[fold_train], lam).decision_function(X[fold_valid])
                losses.append(log_loss(yt[fold_valid], z))
                f1s.append(precision_recall_f1(yt[fold_valid], z >= 0)[2])
            results[kind, lam] = (float(np.mean(losses)), float(np.std(losses)), float(np.mean(f1s)))
    rows = [[lam, *(f"{results[k, lam][0]:.4f}" for k in ("text", "row")), f"{results['text', lam][1]:.4f}",
             f"{results['text', lam][2]:.3f}"] for lam in LAMS]
    print("Five folds of the training rows, scikit-learn's solver; each fold refits the vectorizer on its own training part.\n")
    table(["lam", "Log loss, folds by text", "Log loss, folds by row", "Spread by text (std)", "F1 at 0.5, by text"], rows)
    best = min(LAMS, key=lambda lam: results["text", lam][0])
    print(f"Lowest log loss with folds by text: lam = {best}.\n")
    vec = Tfidf(min_df=2).fit(train_texts)
    X = vec.transform(texts)
    rows = []
    for name, lam in (("lam 1e-4, the pipeline's", LAM), (f"lam {best}, cross-validation's", best)):
        m = sk_fit(X[train], y[train], lam)
        threshold = threshold_for_precision(y[valid], m.predict_proba(X[valid])[:, 1], TARGET)[0]
        e = evaluate(y[test], m.predict_proba(X[test])[:, 1], threshold)
        rows.append([name, f"{threshold:.3f}", pct(e["precision"]), pct(e["recall"]), pct(e["f1"]), f"{e['auc']:.4f}"])
    print("Each refitted on all the training rows, its threshold chosen on validation, then measured once on test:\n")
    table(["Model", "Threshold", "Precision", "Recall", "F1", "AUC"], rows)


def words(texts, y):
    train, valid, test = split_by_text(texts)
    vec = Tfidf(min_df=2).fit([texts[i] for i in train])
    X = vec.transform(texts)
    m = fit_logreg(X[train], y[train], lam=LAM, epochs=8000)
    terms = np.array(sorted(vec.vocabulary_, key=vec.vocabulary_.get))
    order = np.argsort(m.w)
    table(["Most spam-like terms", "Weight"], [[terms[i], f"{m.w[i]:.2f}"] for i in order[::-1][:12]])
    table(["Most ham-like terms", "Weight"], [[terms[i], f"{m.w[i]:.2f}"] for i in order[:8]])
    threshold = threshold_for_precision(y[valid], predict_proba(X[valid], m), TARGET)[0]
    s = predict_proba(X[test], m)
    wrong = [(i, s[k]) for k, i in enumerate(test) if (s[k] >= threshold) != bool(y[i])]
    rows = [["spam let through" if y[i] else "ham called spam", f"{p:.3f}", texts[i][:90].replace("|", "/")] for i, p in wrong[:10]]
    print(f"Test mistakes at threshold {threshold:.3f}: {len(wrong)} of {len(test)}. The first ten:\n")
    table(["Mistake", "Score", "Message"], rows)


EXPERIMENTS = {"look": look, "compare": compare, "leaks": leaks, "lambda": choose_lambda, "words": words}

if __name__ == "__main__":
    texts, y = load_sms()
    names = sys.argv[1:] or ["all"]
    for name in names:
        if name != "all" and name not in EXPERIMENTS:
            sys.exit(f"unknown experiment {name}: choose from {', '.join(EXPERIMENTS)} or all")
        for key, experiment in EXPERIMENTS.items():
            if name in (key, "all"):
                print(f"## {key}\n")
                experiment(texts, y)
