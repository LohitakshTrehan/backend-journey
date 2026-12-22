"""Chapter 54's features, one definition for training and for serving.

A user's and a movie's running totals (UserState, ItemState) change in exactly one place,
apply_rating. Training builds them by replaying the ratings before a time (replay); the service
keeps them in its feature store and calls the same apply_rating on each new rating. pair_features
turns a user's and a movie's state into the ranker's inputs, in both places. That's the cure for
training-serving skew: one function, not one per system.
"""

import dataclasses
import datetime
import math

import numpy as np

from data import DAY

FEATURES = ["mf_score", "tower_score", "item_count", "item_mean_rating", "item_age_years", "user_count",
            "user_mean_rating", "genre_match", "days_since_last", "user_age", "user_female"]


@dataclasses.dataclass
class UserState:
    """What's known about a user at some moment. Complete."""

    age: int
    female: int
    count: int = 0
    rating_sum: int = 0
    last_time: int = 0
    genre_counts: list = dataclasses.field(default_factory=lambda: [0] * 19)


@dataclasses.dataclass
class ItemState:
    """What's known about a movie at some moment. Complete."""

    year: int
    genres: list
    count: int = 0
    rating_sum: int = 0


def apply_rating(user, item, rating, time):
    """Records one rating in both states, in place: the user's and the movie's count and rating sum
    grow, the user's last_time becomes the later of last_time and time (a rating can arrive late,
    and the latest one still counts), and each of the movie's genres adds 1 to the user's
    genre_counts. Every result is the same in any order of arrival, so a stream matches a replay."""
    user.count += 1
    user.rating_sum += rating
    user.last_time = max(user.last_time, time)
    user.genre_counts = [c + g for c, g in zip(user.genre_counts, item.genres)]
    item.count += 1
    item.rating_sum += rating


def replay(data, until):
    """(users, items): the state of every user and movie (lists indexed by id, 0 included) after the
    ratings with time < until, built by calling apply_rating on each in time order. Each state starts
    from data: a user's age and female, a movie's year and genres, as Python ints and lists (int(...),
    .tolist()), not NumPy values, since the store saves them as JSON. Ratings at until or later must
    not count: a feature computed at a moment can only know the past."""
    users = [UserState(int(data.age[u]), int(data.female[u])) for u in range(data.n_users + 1)]
    items = [ItemState(int(data.year[i]), data.genres[i].tolist()) for i in range(data.n_items + 1)]
    for u, i, r, t in zip(data.user.tolist(), data.item.tolist(), data.rating.tolist(), data.time.tolist()):
        if t >= until:
            break
        apply_rating(users[u], items[i], r, t)
    return users, items


def pair_features(user, item, now, mf_score, tower_score):
    """The ranker's inputs for showing one movie to one user at time now, in FEATURES' order:

    mf_score and tower_score as given (mf_score is nan for a user the factorization never saw);
    item_count; item_mean_rating (nan with no ratings); item_age_years, the year of now (UTC) minus
    the release year (nan when the year is 0, unknown); user_count; user_mean_rating (nan with no
    ratings); genre_match, the sum of the user's genre shares (genre_counts over their total) over
    the movie's genres (nan with no ratings); days_since_last, (now - last_time) / DAY (nan with no
    ratings); user_age; user_female. nan means "unknown", which the ranker handles itself.
    """
    nan = math.nan
    year_now = datetime.datetime.fromtimestamp(now, datetime.UTC).year
    total = sum(user.genre_counts)
    return [
        mf_score,
        tower_score,
        item.count,
        item.rating_sum / item.count if item.count else nan,
        year_now - item.year if item.year else nan,
        user.count,
        user.rating_sum / user.count if user.count else nan,
        sum(c * g for c, g in zip(user.genre_counts, item.genres)) / total if total else nan,
        (now - user.last_time) / DAY if user.count else nan,
        user.age,
        user.female,
    ]


def feature_matrix(rows):
    """A list of pair_features lists as a float64 array. Complete."""
    return np.array(rows, dtype=np.float64).reshape(-1, len(FEATURES))
