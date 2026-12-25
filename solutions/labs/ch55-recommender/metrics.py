"""Chapter 44's ranking metrics, ported from metrics.mjs to Python. Complete.

ranked is a list of ids, best first; relevant is a set of the ids that count. test_metrics.py
checks the port against Chapter 44's own test values. score() averages them over users.
"""

import math


def recall_at_k(ranked, relevant, k):
    """The share of the relevant ids among the first k ranked; None when nothing is relevant."""
    if not relevant:
        return None
    top = set(ranked[:k])
    return sum(1 for r in relevant if r in top) / len(relevant)


def reciprocal_rank(ranked, relevant):
    """1 / the rank of the first relevant id (ranks from 1), 0 when none is ranked, None when
    nothing is relevant. Its mean over users is MRR."""
    if not relevant:
        return None
    for i, r in enumerate(ranked):
        if r in relevant:
            return 1 / (i + 1)
    return 0.0


def ndcg_at_k(ranked, gains, k):
    """Normalized discounted cumulative gain at k. gains maps an id to its gain (0 when absent); an
    id repeated in ranked counts at its first rank only. None when every gain is 0."""
    seen, dcg = set(), 0.0
    for i, r in enumerate(ranked[:k]):
        if r in seen:
            continue
        seen.add(r)
        dcg += gains.get(r, 0) / math.log2(i + 2)
    ideal = sorted((g for g in gains.values() if g > 0), reverse=True)[:k]
    idcg = sum(g / math.log2(i + 2) for i, g in enumerate(ideal))
    return None if idcg == 0 else dcg / idcg


def mean(values):
    """The mean of the values that aren't None, or None when there are none."""
    present = [v for v in values if v is not None]
    return sum(present) / len(present) if present else None


def percentile(values, p):
    """The p-th percentile by nearest rank, or None for no values."""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(1, math.ceil(p / 100 * len(ordered))) - 1]


def score(recommendations, truth, k=10):
    """Mean recall@k, nDCG@k (every relevant movie a gain of 1) and MRR over the users in truth.

    recommendations maps a user to a ranked list of movies; truth maps a user to the set of movies
    they rated in the test window. A user in truth with no recommendations scores 0.
    """
    recalls, ndcgs, rrs = [], [], []
    for user, relevant in truth.items():
        ranked = list(recommendations.get(user, []))
        recalls.append(recall_at_k(ranked, relevant, k))
        ndcgs.append(ndcg_at_k(ranked, {r: 1 for r in relevant}, k))
        rrs.append(reciprocal_rank(ranked, relevant))
    return {"users": len(truth), f"recall@{k}": mean(recalls), f"ndcg@{k}": mean(ndcgs), "mrr": mean(rrs)}
