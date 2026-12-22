"""Chapter 54's second stage: gather candidates from several sources, then rank them with a model of
many features (Chapter 50's gradient boosting)."""

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

from features import feature_matrix, pair_features
from split import top_k


def candidate_lists(users, sources, seen, n=50):
    """{user: candidate movies}: for each user, the n best of each source in turn, skipping movies
    the user has seen and movies an earlier source already gave, in that order.

    sources is a list of functions, each taking a user and returning an array of every movie's
    score (index 0 included), or None when it can't score that user (as the factorization can't
    score a user it never saw). seen maps a user to the set of movies they've rated; leave it
    unchanged (copy a user's set before adding to it).
    """
    raise NotImplementedError("candidate_lists: not written yet (Step 5)")


def build_rows(cands, user_states, item_states, now, mf_score, tower_score, labels=None):
    """The ranker's rows: (X, y, row_users, row_items).

    One row per (user, candidate movie), users in cands' order and movies in each list's order: X
    is feature_matrix of pair_features(user_states[u], item_states[i], now, mf_score(u, i),
    tower_score(u, i)). With labels ({user: set of movies they went on to rate}), y[r] is 1 when the
    row's movie is in its user's set, else 0; without, y is None.
    """
    raise NotImplementedError("build_rows: not written yet (Step 5)")


def fit_ranker(X, y, seed=0):
    """A gradient-boosted classifier of "will rate it". Complete. early_stopping is off on purpose:
    on more than 10,000 rows scikit-learn's default ("auto") turns it on, holding out a random tenth
    of the rows, which would mix one user's candidates across training and validation."""
    model = HistGradientBoostingClassifier(max_iter=100, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=40,
                                           early_stopping=False, random_state=seed)
    return model.fit(X, y)


def rerank(scores, row_users, row_items, k):
    """{user: the k candidate movies with the highest ranker scores, best first}, users and movies as
    Python ints. scores, row_users and row_items are parallel arrays, one entry per row; ties go to
    the smaller movie id."""
    raise NotImplementedError("rerank: not written yet (Step 5)")
