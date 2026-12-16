"""Check that code blocks quoting starter files match those files exactly.

Usage:
    python3 tools/check_quotes.py CHAPTER.md=FILE [CHAPTER.md=FILE ...]

For each pair, finds the fenced code block in CHAPTER.md that starts with the
file's first line and prints OK when it equals the file, or DIFF and a diff.
A file that the chapter never quotes prints DIFF with 0 candidate blocks.
Exits 1 if anything differs.
"""
import difflib
import pathlib
import re
import sys


def check(chapter, path):
    text = pathlib.Path(chapter).read_text()
    blocks = re.findall(r'```[a-z]*\n(.*?)\n```', text, flags=re.S)
    src = pathlib.Path(path).read_text().rstrip('\n')
    first = src.split('\n', 1)[0]
    candidates = [b for b in blocks if b.split('\n', 1)[0] == first and len(b) > 0.5 * len(src)]
    ok = any(b == src for b in candidates)
    print(('OK  ' if ok else 'DIFF'), path, f'({len(candidates)} candidate blocks)')
    if not ok and candidates:
        quoted = max(candidates, key=len)
        diff = difflib.unified_diff(src.splitlines(True), (quoted + '\n').splitlines(True), 'file', 'chapter')
        print(''.join(list(diff)[:40]))
    return ok


if __name__ == '__main__':
    results = [check(*arg.split('=', 1)) for arg in sys.argv[1:]]
    sys.exit(0 if all(results) else 1)
