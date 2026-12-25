"""Downloads MovieLens 100K into data/ml-100k (Chapter 55). Complete.

    uv run python fetch.py

MovieLens 100K: 100,000 ratings from 943 users on 1,682 movies, collected by GroupLens Research at
the University of Minnesota from September 1997 to April 1998. Cite F. Maxwell Harper and Joseph A.
Konstan, "The MovieLens Datasets: History and Context", ACM TiiS 5, 4 (2015). Its license allows
research use, forbids redistributing it without permission, and forbids commercial use without
GroupLens's permission: it's downloaded here, never committed (data/ is in .gitignore), and it's not
for use at work. The checksums make a changed file fail loudly.
"""

import hashlib
import io
import pathlib
import sys
import urllib.request
import zipfile

URL = "https://files.grouplens.org/datasets/movielens/ml-100k.zip"
ARCHIVE_SHA256 = "50d2a982c66986937beb9ffb3aa76efe955bf3d5c6b761f4e3a7cd717c6a3229"
FILES = {
    "u.data": "06416e597f82b7342361e41163890c81036900f418ad91315590814211dca490",
    "u.item": "553841ebc7de3a0fd0d6b62a204ea30c1e651aacfb2814c7a6584ac52f2c5701",
    "u.user": "f120e114da2e8cf314fd28f99417c94ae9ddf1cb6db8ce0e4b5995d40e90e62c",
    "README": None,
}
DATA = pathlib.Path(__file__).resolve().parent / "data" / "ml-100k"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def fetch():
    if all((DATA / name).exists() and (want is None or sha256((DATA / name).read_bytes()) == want)
           for name, want in FILES.items()):
        print(f"{DATA} is already here")
        return
    print(f"downloading {URL}")
    with urllib.request.urlopen(URL, timeout=60) as response:
        archive = response.read()
    if sha256(archive) != ARCHIVE_SHA256:
        sys.exit(f"the download's SHA-256 is {sha256(archive)}, not {ARCHIVE_SHA256}: the file changed upstream")
    DATA.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        for name, want in FILES.items():
            content = z.read(f"ml-100k/{name}")
            if want is not None and sha256(content) != want:
                sys.exit(f"{name}'s SHA-256 is {sha256(content)}, not {want}")
            (DATA / name).write_bytes(content)
    print(f"wrote {DATA}: {len(FILES)} files")


if __name__ == "__main__":
    fetch()
