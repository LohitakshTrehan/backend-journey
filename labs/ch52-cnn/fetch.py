"""Downloads CIFAR-10 into data/ through torchvision (Chapter 52). Complete.

    uv run python fetch.py

CIFAR-10: 60,000 color images of 32 by 32 pixels in 10 classes, 50,000 to train and 10,000 to test,
from Alex Krizhevsky, "Learning Multiple Layers of Features from Tiny Images" (2009). torchvision
downloads the 170 MB archive from the University of Toronto and checks its MD5; this script also
checks its SHA-256, so a changed file fails loudly. It's downloaded, never committed: data/ is in
.gitignore.
"""

import hashlib
import sys

from torchvision.datasets import CIFAR10

from data import DATA

ARCHIVE = DATA / "cifar-10-python.tar.gz"
ARCHIVE_SHA256 = "6d958be074577803d12ecdefd02955f39262c83c16fe9348329d7fe0b5c001ce"


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch():
    train = CIFAR10(str(DATA), train=True, download=True)
    test = CIFAR10(str(DATA), train=False, download=True)
    if ARCHIVE.exists() and sha256(ARCHIVE) != ARCHIVE_SHA256:
        sys.exit(f"the archive's SHA-256 is {sha256(ARCHIVE)}, not {ARCHIVE_SHA256}: the file changed upstream")
    print(f"CIFAR-10 is in {DATA}: {len(train):,} training and {len(test):,} test images")


if __name__ == "__main__":
    fetch()
