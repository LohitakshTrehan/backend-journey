"""Text to numbers: TF-IDF, from scratch (Chapter 50).

A model reads numbers, not words. TF-IDF gives each message one column per word in the vocabulary:
how often the word appears in the message (term frequency), times how rare it is across the training
messages (inverse document frequency), so "the" counts for little and "prize" for a lot. Each row is
then scaled to length 1, so long messages don't outweigh short ones.
"""

import re
from collections import Counter

import numpy as np
from scipy.sparse import csr_matrix


def tokenize(text):
    """Lowercase runs of letters, digits, £ and $: "WIN £1000!" gives ["win", "£1000"]. Complete."""
    return re.findall(r"[a-z0-9£$]+", text.lower())


class Tfidf:
    """TF-IDF with scikit-learn's defaults, so the tests can compare the two exactly.

    After fit: vocabulary_ maps each kept term to its column, in alphabetical order of the terms, and
    idf_ holds one weight per column. A term is kept when at least min_df training messages contain it.
    """

    def __init__(self, min_df=1):
        self.min_df = min_df
        self.vocabulary_ = None
        self.idf_ = None

    def fit(self, texts):
        """Learns the vocabulary and the weights from these messages, the training ones only.

        df is the number of messages that contain the term at least once. With n messages,
        idf = ln((1 + n) / (1 + df)) + 1, the "smoothed" form: as if one extra message held every
        term once, so no weight divides by zero. Returns self.
        """
        df = Counter()
        for text in texts:
            df.update(set(tokenize(text)))
        terms = sorted(t for t, count in df.items() if count >= self.min_df)
        self.vocabulary_ = {t: i for i, t in enumerate(terms)}
        n = len(texts)
        self.idf_ = np.array([np.log((1 + n) / (1 + df[t])) + 1 for t in terms])
        return self

    def transform(self, texts):
        """A scipy.sparse CSR matrix, one row per message and one column per vocabulary term.

        Each entry is the term's count in the message times its idf; terms outside the vocabulary
        are ignored. Then each row is divided by its length (the square root of its sum of squares);
        a row with no known terms stays all zeros. Most entries are 0, so store only the others:
        build the matrix from (values, (rows, columns)).
        """
        rows, cols, values = [], [], []
        for r, text in enumerate(texts):
            counts = Counter(t for t in tokenize(text) if t in self.vocabulary_)
            weights = {self.vocabulary_[t]: c * self.idf_[self.vocabulary_[t]] for t, c in counts.items()}
            length = np.sqrt(sum(v * v for v in weights.values()))
            for c, v in sorted(weights.items()):
                rows.append(r)
                cols.append(c)
                values.append(v / length)
        return csr_matrix((values, (rows, cols)), shape=(len(texts), len(self.vocabulary_)))

    def fit_transform(self, texts):
        """fit, then transform the same messages. Complete."""
        return self.fit(texts).transform(texts)
