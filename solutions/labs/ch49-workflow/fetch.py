"""Downloads the SMS Spam Collection into data/ (Chapter 49). Complete.

    uv run python fetch.py

The dataset: Almeida, T. and Hidalgo, J. (2011), SMS Spam Collection, UCI Machine Learning Repository,
https://doi.org/10.24432/C5CC84, licensed CC BY 4.0. It's downloaded, never committed: data/ is in
.gitignore. The checksums make a changed file fail loudly instead of quietly changing your numbers.
"""

import hashlib
import io
import pathlib
import sys
import urllib.request
import zipfile

URL = "https://archive.ics.uci.edu/static/public/228/sms+spam+collection.zip"
ZIP_SHA256 = "1587ea43e58e82b14ff1f5425c88e17f8496bfcdb67a583dbff9eefaf9963ce3"
FILE_SHA256 = "7d039a24a6083ed9ef0f806ebad56bbb976e3aeb8de05669173bfdc4996c239d"
DATA = pathlib.Path(__file__).resolve().parent / "data"
PATH = DATA / "SMSSpamCollection"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def fetch():
    if PATH.exists() and sha256(PATH.read_bytes()) == FILE_SHA256:
        print(f"{PATH} is already here")
        return PATH
    print(f"downloading {URL}")
    with urllib.request.urlopen(URL, timeout=60) as response:
        archive = response.read()
    if sha256(archive) != ZIP_SHA256:
        sys.exit(f"the download's SHA-256 is {sha256(archive)}, not {ZIP_SHA256}: the file changed upstream")
    content = zipfile.ZipFile(io.BytesIO(archive)).read("SMSSpamCollection")
    if sha256(content) != FILE_SHA256:
        sys.exit(f"SMSSpamCollection's SHA-256 is {sha256(content)}, not {FILE_SHA256}")
    DATA.mkdir(exist_ok=True)
    PATH.write_bytes(content)
    print(f"wrote {PATH}: {len(content):,} bytes, {content.count(b'\n'):,} messages")
    return PATH


if __name__ == "__main__":
    fetch()
