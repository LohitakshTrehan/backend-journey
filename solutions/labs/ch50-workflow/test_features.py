import math

import numpy as np
from scipy.sparse import issparse
from sklearn.feature_extraction.text import TfidfVectorizer

from data import make_messages
from features import Tfidf, tokenize


def sklearn_tfidf(min_df):
    return TfidfVectorizer(tokenizer=tokenize, token_pattern=None, lowercase=False, min_df=min_df)


def test_fit_by_hand():
    tfidf = Tfidf().fit(["free free win", "win now", "call now"])
    assert tfidf.vocabulary_ == {"call": 0, "free": 1, "now": 2, "win": 3}, "terms in alphabetical order"
    expected = [math.log(4 / 2) + 1, math.log(4 / 2) + 1, math.log(4 / 3) + 1, math.log(4 / 3) + 1]
    assert np.allclose(tfidf.idf_, expected), (
        f"idf = ln((1 + n) / (1 + df)) + 1, with df counting messages, not occurrences: got {tfidf.idf_}"
    )
    X = tfidf.transform(["free free win"]).toarray()[0]
    raw = np.array([0, 2 * expected[1], 0, expected[3]])
    assert np.allclose(X, raw / np.linalg.norm(raw)), f"count times idf, then scaled to length 1: got {X}"
    assert Tfidf(min_df=2).fit(["free free win", "win now", "call now"]).vocabulary_ == {"now": 0, "win": 1}, (
        "min_df=2 keeps terms in at least 2 messages, and numbers the kept ones from 0"
    )


def test_matches_scikit_learn():
    texts, _ = make_messages(800, seed=11)
    texts = texts + [":) ", ":-) :-)"]  # two real messages with no word in them: each still counts in n
    later = ["FREE prize, call 12345 now!!", "", "zzz qqq", "see you at the gym", "£500 £500 £500"]
    for min_df in (1, 2, 5):
        ours = Tfidf(min_df=min_df).fit(texts)
        theirs = sklearn_tfidf(min_df).fit(texts)
        assert ours.vocabulary_ == {t: int(i) for t, i in theirs.vocabulary_.items()}, f"vocabulary, min_df={min_df}"
        assert np.allclose(ours.idf_, theirs.idf_, rtol=0, atol=1e-12), f"idf, min_df={min_df}"
        X = ours.transform(later)
        assert issparse(X) and X.format == "csr", "a scipy.sparse CSR matrix"
        assert X.shape == (len(later), len(ours.vocabulary_))
        assert np.allclose(X.toarray(), theirs.transform(later).toarray(), rtol=0, atol=1e-12), (
            f"transform differs from scikit-learn's at min_df={min_df}"
        )
        assert X[1].nnz == 0 and X[2].nnz == 0, "a message with no known terms is a row of zeros, not nan"


def test_fit_learns_only_from_what_it_is_given():
    tfidf = Tfidf().fit(["win a prize", "see you soon"])
    X = tfidf.transform(["win a brand new prize today"])
    assert set(tfidf.vocabulary_) == {"win", "a", "prize", "see", "you", "soon"}, "transform adds no terms"
    assert X.shape == (1, 6) and X.nnz == 3
    assert X.toarray().sum() > 0 and np.isclose(np.linalg.norm(X.toarray()), 1)
    again, fresh = tfidf.fit(["see a film", "a prize"]), Tfidf().fit(["see a film", "a prize"])
    assert again.vocabulary_ == fresh.vocabulary_ and np.allclose(again.idf_, fresh.idf_), (
        "a second fit starts over: a vectorizer that remembers the last fold's messages leaks them into this one"
    )
