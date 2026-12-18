#!/usr/bin/env python3
"""List curly quotes (‘ ’ “ ”) in Markdown files, by file and line.

Usage:
    python3 tools/curly_quotes.py [FILE ...]      (default: every book/**/*.md)
    git diff -U0 book | python3 tools/curly_quotes.py -     (only lines the diff adds)

The book uses straight quotes. Count them with this rather than `grep "[’“”‘]"`: in a
byte locale that bracket matches single bytes, so arrows and ≈ show up as false hits.
Exits 1 if it finds any.
"""
import pathlib
import sys

CURLY = '\u2018\u2019\u201c\u201d'


def hits(name, lines, only_added=False):
    found = 0
    for number, line in enumerate(lines, 1):
        if only_added and not (line.startswith('+') and not line.startswith('+++')):
            continue
        if any(c in line for c in CURLY):
            found += 1
            print(f'{name}:{number}: {line.rstrip()[:160]}')
    return found


if __name__ == '__main__':
    args = sys.argv[1:]
    if args == ['-']:
        total = hits('diff', sys.stdin.read().split('\n'), only_added=True)
    else:
        files = args or sorted(str(p) for p in pathlib.Path('book').rglob('*.md'))
        total = sum(hits(f, pathlib.Path(f).read_text(encoding='utf-8').split('\n')) for f in files)
    print(f'{total} lines with curly quotes')
    sys.exit(1 if total else 0)
