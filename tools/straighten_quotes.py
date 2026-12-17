#!/usr/bin/env python3
"""Print one Claude Docs update payload that straightens every curly quote in a tab.

Usage: python3 tools/straighten_quotes.py EXPORTED.md

Finds ignore quote style, so a find for a bare curly quote can hit a straight one elsewhere. Each op
here finds the quote with enough neighbouring plain words to be unique in the tab, and replaces them
in text mode. Send the payload as one `update` on the tab's body node; if it is refused as ambiguous,
add "nth": 1 to the op it names. Export again afterwards and check that no curly quote is left.
"""
import json, re, sys
t = open(sys.argv[1]).read()
norm = lambda s: s.replace('\u2019', "'").replace('\u2018', "'").replace('\u201c', '"').replace('\u201d', '"')
N = norm(t)
ops = []
STOP = set('`*[]()|\n_<>')
for m in re.finditer('[\u2018\u2019\u201c\u201d]', t):
    i = m.start()
    for w in range(6, 60):
        a, b = i, i + 1
        while a > 0 and i - a < w and t[a - 1] not in STOP: a -= 1
        while b < len(t) and b - i < w and t[b] not in STOP: b += 1
        ctx = t[a:b]
        if N.count(norm(ctx)) == 1 or (a == 0 or t[a-1] in STOP) and (b >= len(t) or t[b] in STOP):
            break
    if N.count(norm(ctx)) != 1:
        print('NOT UNIQUE:', repr(ctx), file=sys.stderr); continue
    ops.append({'op': 'replace', 'target': {'kind': 'find', 'text': ctx.strip()}, 'with': {'as': 'text', 'from': {'kind': 'inline', 'content': norm(ctx.strip())}}})
# merge ops whose contexts overlap: dedupe identical
seen = []; out = []
for o in ops:
    if o['target']['text'] in seen: continue
    seen.append(o['target']['text']); out.append(o)
print(json.dumps({'ops': out}, ensure_ascii=False))
