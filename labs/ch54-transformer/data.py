"""Chapter 54's data: this book's own text, as characters or as Chapter 40's BPE tokens. Complete.

The corpus is every Markdown file under book/ except ERRATA.md, read from this repository. Six
chapters, one from each of Parts I to VI, are held out for validation: whole documents, so no window
of text seen in training overlaps one used to measure it (Chapter 50's leaks). The book grows as you
read it, so your corpus may be larger than the chapter's.
"""

import hashlib
import json
import pathlib

import bpe

LAB = pathlib.Path(__file__).resolve().parent
BOOK = LAB.parent.parent / "book"
DATA = LAB / "data"
VALIDATION = ("04-", "12-", "21-", "33-", "44-", "51-")


def read_book(root=BOOK):
    """(path, text) for every .md file under root but ERRATA.md, sorted by path."""
    files = sorted(p for p in pathlib.Path(root).rglob("*.md") if p.name != "ERRATA.md")
    if not files:
        raise SystemExit(f"no Markdown files under {root}")
    return [(str(p.relative_to(root)), p.read_text(encoding="utf-8")) for p in files]


def split_documents(docs):
    """(train_text, val_text): validation holds the chapters whose file names start with VALIDATION's
    numbers; each document ends with a blank line before the next."""
    train = [t for p, t in docs if not pathlib.Path(p).name.startswith(VALIDATION)]
    val = [t for p, t in docs if pathlib.Path(p).name.startswith(VALIDATION)]
    return "\n\n".join(train), "\n\n".join(val)


class CharTokenizer:
    """One token per character seen in the training text, plus id 0 for any other character."""

    def __init__(self, text):
        self.chars = ["\ufffd"] + sorted(set(text) - {"\ufffd"})
        self.index = {c: i for i, c in enumerate(self.chars)}
        self.vocab_size = len(self.chars)

    def encode(self, text):
        return [self.index.get(c, 0) for c in text]

    def decode(self, ids):
        return "".join(self.chars[i] for i in ids)


class BPETokenizer:
    """Chapter 40's byte-level BPE, trained on the training text. Training takes a while in Python,
    so the merges are saved in data/, under a name from the text's hash and the vocabulary size."""

    def __init__(self, text, vocab_size=1024):
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
        path = DATA / f"merges-{vocab_size}-{digest}.json"
        if path.exists():
            self.merges = [tuple(m) for m in json.loads(path.read_text())]
        else:
            self.merges = bpe.train(text, vocab_size)
            DATA.mkdir(exist_ok=True)
            path.write_text(json.dumps(self.merges))
        self.vocab = bpe.vocabulary(self.merges)
        self.vocab_size = 256 + len(self.merges)

    def encode(self, text):
        return bpe.encode(text, self.merges)

    def decode(self, ids):
        return bpe.decode(ids, self.merges, self.vocab)
