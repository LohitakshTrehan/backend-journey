"""Chapter 40's byte-level BPE tokenizer, ported from bpe.mjs to Python. Complete.

The same algorithm, the same tie-breaking and the same pre-split, so it learns the same merges and
gives the same token ids as Chapter 40's reference on the same text: test_ports.py checks that
against output saved from the JavaScript. Token ids 0 to 255 are the bytes; merges[i], a pair
(left, right), makes token 256 + i.
"""

import regex

# JavaScript's \s, spelled out: Python's idea of white space differs in a few characters (\x85,
# \ufeff), and the port must split exactly as bpe.mjs does. (Exactly for characters whose Unicode
# category both agree on: the regex package's tables can be a Unicode version ahead of Node's.)
_WS = "\t\n\x0b\x0c\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_SPLIT = regex.compile(
    rf" ?[\p{{L}}\p{{M}}]+| ?\p{{N}}{{1,3}}| ?[^{_WS}\p{{L}}\p{{M}}\p{{N}}]+|[{_WS}]+(?![^{_WS}])|[{_WS}]+"
)


def split_words(text):
    """The pieces training and encoding work on: a word with the space before it, a run of up to
    three digits, a run of punctuation, or white space. Joined, they're exactly the text."""
    return _SPLIT.findall(text)


def _merge_pair(ids, left, right, new):
    out, i = [], 0
    while i < len(ids):
        if i + 1 < len(ids) and ids[i] == left and ids[i + 1] == right:
            out.append(new)
            i += 2
        else:
            out.append(ids[i])
            i += 1
    return out


def train(text, vocab_size):
    """Learns up to vocab_size - 256 merges. Each round counts adjacent pairs inside each word,
    weighted by how often the word occurs, merges the most frequent pair everywhere, and stops early
    when no pair occurs twice. Ties go to the smaller left id, then the smaller right id.

    Faster than a line-for-line port, with the same result: it keeps the pair counts and updates
    only the words a merge changes, instead of recounting every word every round.
    """
    if not isinstance(vocab_size, int) or vocab_size < 256:
        raise ValueError("vocab_size must be a whole number, 256 or more")
    counts = {}
    for word in split_words(text):
        counts[word] = counts.get(word, 0) + 1
    words = [list(word.encode("utf-8")) for word in counts]
    freq = list(counts.values())
    pairs, where = {}, {}
    for w, ids in enumerate(words):
        for a, b in zip(ids, ids[1:]):
            pairs[(a, b)] = pairs.get((a, b), 0) + freq[w]
            where.setdefault((a, b), set()).add(w)
    merges = []
    for new in range(256, vocab_size):
        if not pairs:
            break
        best = min(pairs, key=lambda p: (-pairs[p], p[0], p[1]))
        if pairs[best] < 2:
            break
        merges.append(best)
        for w in where.pop(best, ()):
            ids = words[w]
            for a, b in zip(ids, ids[1:]):
                pairs[(a, b)] -= freq[w]
                if pairs[(a, b)] == 0:
                    del pairs[(a, b)]
            merged = _merge_pair(ids, best[0], best[1], new)
            words[w] = merged
            for a, b in zip(merged, merged[1:]):
                pairs[(a, b)] = pairs.get((a, b), 0) + freq[w]
                where.setdefault((a, b), set()).add(w)
        pairs.pop(best, None)
    return merges


def encode(text, merges):
    """Token ids for text: within each piece, start from its bytes and apply the merge learned first
    (the lowest rank) wherever it occurs, until no adjacent pair has a merge."""
    rank = {tuple(pair): i for i, pair in enumerate(merges)}
    out = []
    for word in split_words(text):
        ids = list(word.encode("utf-8"))
        while True:
            best = min((rank[p] for p in zip(ids, ids[1:]) if p in rank), default=None)
            if best is None:
                break
            ids = _merge_pair(ids, merges[best][0], merges[best][1], 256 + best)
        out.extend(ids)
    return out


def vocabulary(merges):
    """The bytes of every token: 0 to 255 are one byte each, and a merge's token is its parts' bytes."""
    vocab = [bytes([b]) for b in range(256)]
    for left, right in merges:
        vocab.append(vocab[left] + vocab[right])
    return vocab


def decode(ids, merges, vocab=None):
    """Text for token ids. A sequence that stops partway through a character decodes it as U+FFFD.
    An id that isn't a token raises ValueError, as bpe.mjs raises RangeError."""
    vocab = vocab or vocabulary(merges)
    for i in ids:
        if not 0 <= i < len(vocab):
            raise ValueError(f"no token {i}")
    return b"".join(vocab[i] for i in ids).decode("utf-8", errors="replace")
