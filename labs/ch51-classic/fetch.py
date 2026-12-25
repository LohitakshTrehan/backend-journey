"""Downloads the California housing data into data/ (Chapter 51). Complete.

    uv run python fetch.py

The data: 20,640 block groups from the 1990 US census, from R. Kelley Pace and Ronald Barry,
"Sparse Spatial Autoregressions", Statistics and Probability Letters 33 (1997), published through
StatLib. This is the copy scikit-learn's fetch_california_housing downloads. It's downloaded, never
committed: data/ is in .gitignore. The checksums make a changed file fail loudly.
"""

import hashlib
import io
import pathlib
import sys
import tarfile
import urllib.request

URL = "https://ndownloader.figshare.com/files/5976036"
ARCHIVE_SHA256 = "aaa5c9a6afe2225cc2aed2723682ae403280c4a3695a2ddda4ffb5d8215ea681"
FILE_SHA256 = "a2b44dcc7e1c9091b43c4f458b25cbd1f7e8068d08edd26bc4703108d3fa6214"
DATA = pathlib.Path(__file__).resolve().parent / "data"
PATH = DATA / "cal_housing.data"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def fetch():
    if PATH.exists() and sha256(PATH.read_bytes()) == FILE_SHA256:
        print(f"{PATH} is already here")
        return PATH
    print(f"downloading {URL}")
    with urllib.request.urlopen(URL, timeout=60) as response:
        archive = response.read()
    if sha256(archive) != ARCHIVE_SHA256:
        sys.exit(f"the download's SHA-256 is {sha256(archive)}, not {ARCHIVE_SHA256}: the file changed upstream")
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        content = tar.extractfile("CaliforniaHousing/cal_housing.data").read()
    if sha256(content) != FILE_SHA256:
        sys.exit(f"cal_housing.data's SHA-256 is {sha256(content)}, not {FILE_SHA256}")
    DATA.mkdir(exist_ok=True)
    PATH.write_bytes(content)
    print(f"wrote {PATH}: {len(content):,} bytes, {content.count(b'\n'):,} block groups")
    return PATH


if __name__ == "__main__":
    fetch()
