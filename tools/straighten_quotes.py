#!/usr/bin/env python3
"""Print Claude Docs update payloads that turn every curly quote in a tab back into a straight one.

Usage: python3 tools/straighten_quotes.py EXPORTED.md

The connector turns new apostrophes and quotes into curly ones; the book uses straight ones. This
counts each curly quote in the tab's export and prints one payload per line, each with at most 64
ops (an update's limit). Each op replaces the first remaining curly quote, so the counts must be
exact: one op that finds nothing refuses its whole update. Send the payloads in order, as `update`s
on the tab's body node, then export again and check that none is left.
"""
import json
import sys

PAIRS = [('\u2019', "'"), ('\u2018', "'"), ('\u201c', '"'), ('\u201d', '"')]

if len(sys.argv) != 2:
    sys.exit(__doc__)
text = open(sys.argv[1], encoding='utf-8').read()
ops = []
for curly, straight in PAIRS:
    n = text.count(curly)
    print(f'# {curly}: {n}', file=sys.stderr)
    ops += [{'op': 'replace', 'target': {'kind': 'find', 'text': curly, 'nth': 1},
             'with': {'as': 'text', 'from': {'kind': 'inline', 'content': straight}}}] * n
for i in range(0, len(ops), 64):
    print(json.dumps({'ops': ops[i:i + 64]}, ensure_ascii=False))
