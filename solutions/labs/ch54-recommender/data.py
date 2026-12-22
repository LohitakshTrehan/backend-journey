"""Chapter 54's data: MovieLens 100K, and a small made-up version of it for the tests. Complete.

Both come as a Data: users and movies numbered from 1 (0 means "unknown", for a user or movie the
models never saw), and ratings as parallel arrays sorted by time. A rating is treated as a view:
the models learn which movies a user chose to rate, not the stars.
"""

import dataclasses
import pathlib

import numpy as np

LAB = pathlib.Path(__file__).resolve().parent
DATA = LAB / "data" / "ml-100k"
GENRES = ["unknown", "Action", "Adventure", "Animation", "Children's", "Comedy", "Crime", "Documentary", "Drama",
          "Fantasy", "Film-Noir", "Horror", "Musical", "Mystery", "Romance", "Sci-Fi", "Thriller", "War", "Western"]
OCCUPATIONS = ["administrator", "artist", "doctor", "educator", "engineer", "entertainment", "executive",
               "healthcare", "homemaker", "lawyer", "librarian", "marketing", "none", "other", "programmer",
               "retired", "salesman", "scientist", "student", "technician", "writer"]
DAY = 86_400


@dataclasses.dataclass
class Data:
    """Ratings sorted by time, and what's known about each user and movie (row 0 unused)."""

    user: np.ndarray     # (n,) user ids, 1 to n_users
    item: np.ndarray     # (n,) movie ids, 1 to n_items
    rating: np.ndarray   # (n,) stars, 1 to 5
    time: np.ndarray     # (n,) seconds since 1970
    age: np.ndarray      # (n_users + 1,) years
    female: np.ndarray   # (n_users + 1,) 1 or 0
    occupation: np.ndarray  # (n_users + 1,) an index into OCCUPATIONS
    year: np.ndarray     # (n_items + 1,) release year, 0 when unknown
    genres: np.ndarray   # (n_items + 1, 19) 1 where the movie has that genre
    titles: list         # n_items + 1 titles

    @property
    def n_users(self):
        return len(self.age) - 1

    @property
    def n_items(self):
        return len(self.year) - 1

    def subset(self, mask):
        """The same users and movies, with only the ratings where mask is True."""
        return dataclasses.replace(self, user=self.user[mask], item=self.item[mask], rating=self.rating[mask],
                                   time=self.time[mask])


def load_movielens(root=DATA):
    """MovieLens 100K from data/ml-100k, which `uv run python fetch.py` downloads."""
    root = pathlib.Path(root)
    if not (root / "u.data").exists():
        raise SystemExit(f"no {root / 'u.data'}: run `uv run python fetch.py` first")
    raw = np.loadtxt(root / "u.data", dtype=np.int64)
    order = np.argsort(raw[:, 3], kind="stable")
    raw = raw[order]
    users = [line.split("|") for line in (root / "u.user").read_text(encoding="latin-1").splitlines() if line]
    n_users = len(users)
    age, female, occupation = (np.zeros(n_users + 1, dtype=np.int64) for _ in range(3))
    for uid, a, g, occ, _zip in users:
        age[int(uid)], female[int(uid)], occupation[int(uid)] = int(a), g == "F", OCCUPATIONS.index(occ)
    items = [line.split("|") for line in (root / "u.item").read_text(encoding="latin-1").splitlines() if line]
    n_items = len(items)
    year = np.zeros(n_items + 1, dtype=np.int64)
    genres = np.zeros((n_items + 1, len(GENRES)), dtype=np.int64)
    titles = [""] * (n_items + 1)
    for fields in items:
        iid = int(fields[0])
        titles[iid] = fields[1]
        year[iid] = int(fields[2][-4:]) if fields[2] else 0
        genres[iid] = [int(f) for f in fields[5:24]]
    return Data(raw[:, 0], raw[:, 1], raw[:, 2], raw[:, 3], age, female, occupation, year, genres, titles)


def synthetic(n_users=300, n_items=200, n_ratings=9000, seed=0, days=210):
    """Made-up ratings shaped like MovieLens: users with tastes, movies with genres and a popularity,
    and each user's ratings in short sessions somewhere in `days` days.

    About two users in three return for one to three more sessions later on. A user's taste is a mix
    of genres that also leans by age and sex, so features carry signal for users the models have
    never seen, plus a hidden taste no feature describes, which only the ratings reveal; each rating
    picks a movie with probability rising with how well it matches the taste, and with its
    popularity. A fifth of each user's choices are random,
    so no model can be perfect, and movies released later only appear late.
    """
    rng = np.random.default_rng(seed)
    G = len(GENRES)
    age = np.concatenate([[0], rng.integers(15, 70, n_users)])
    female = np.concatenate([[0], rng.integers(0, 2, n_users)])
    occupation = np.concatenate([[0], rng.integers(0, len(OCCUPATIONS), n_users)])
    genres = np.zeros((n_items + 1, G), dtype=np.int64)
    for i in range(1, n_items + 1):
        genres[i, rng.choice(np.arange(1, G), size=rng.integers(1, 4), replace=False)] = 1
    year = np.concatenate([[0], rng.integers(1940, 1999, n_items)])
    release = np.concatenate([[0], np.where(year[1:] == 1998, rng.integers(90, days, n_items), 0)])
    popularity = np.concatenate([[0], rng.pareto(1.5, n_items) + 0.2])
    lean = np.zeros((n_users + 1, G))
    lean[1:, 1:] = rng.dirichlet(np.full(G - 1, 0.3), n_users)
    old = age > 40
    lean[old, 8] += 0.5      # Drama
    lean[~old, 15] += 0.4    # Sci-Fi
    lean[female == 1, 14] += 0.4  # Romance
    lean[female == 0, 1] += 0.4   # Action
    lean[0] = 0
    hidden_user = rng.normal(0, 1, (n_users + 1, 4))
    hidden_item = rng.normal(0, 1, (n_items + 1, 4))
    per_user = rng.multinomial(n_ratings, rng.dirichlet(np.full(n_users, 1.0)))
    per_user = np.maximum(per_user, 5)
    user, item, rating, time = [], [], [], []
    t0 = 874_000_000
    for u in range(1, n_users + 1):
        start = rng.uniform(0, days * 0.97)
        sessions = np.concatenate([[start], rng.uniform(start, days, rng.binomial(3, 0.35))])
        times = np.sort(rng.choice(sessions, per_user[u - 1]) + rng.uniform(0, 0.05, per_user[u - 1]))
        seen = set()
        for t in times:
            available = release <= t
            available[0] = False
            match = genres @ lean[u] + 3 * hidden_item @ hidden_user[u] / 4
            p = np.where(available, np.exp(3 * match) * popularity, 0)
            for i in seen:
                p[i] = 0
            if p.sum() == 0:
                break
            p = p / p.sum()
            choice = rng.choice(n_items + 1, p=p) if rng.random() > 0.2 else rng.choice(np.flatnonzero(p))
            seen.add(int(choice))
            user.append(u)
            item.append(int(choice))
            rating.append(int(np.clip(round(3 + 2 * match[choice] + rng.normal(0, 0.8)), 1, 5)))
            time.append(int(t0 + t * DAY))
    order = np.argsort(time, kind="stable")
    arrays = [np.array(a, dtype=np.int64)[order] for a in (user, item, rating, time)]
    titles = [""] + [f"Movie {i}" for i in range(1, n_items + 1)]
    return Data(*arrays, age, female, occupation, year, genres, titles)
