#!/usr/bin/env python3
"""Print one Claude Docs update payload that straightens every curly quote in a tab.

Usage: python3 tools/straighten_quotes.py EXPORTED.md

Prints one payload per line, 60 ops each (an update takes at most 64). Finds ignore quote style
and case, so a find for a bare curly quote can hit a straight one elsewhere. Each op here finds the
quote with enough neighbouring plain words to be unique in the tab, ignoring case, and replaces them
in text mode. It replays the ops on the tab's text, so a find that still matches twice carries the
"nth" of the right match. Send each payload as one `update` on the tab's body node; if one is refused
as ambiguous anyway, add the "nth" the refusal lists. Export again afterwards and check that no curly quote is left.
"""
import json, re, sys
t = open(sys.argv[1]).read()
norm = lambda s: s.replace('\u2019', "'").replace('\u2018', "'").replace('\u201c', '"').replace('\u201d', '"')
N = norm(t).lower()  # finds ignore case as well as quote style
ops = []
STOP = set('`*[]()|\n_<>')
for m in re.finditer('[\u2018\u2019\u201c\u201d]', t):
    i = m.start()
    for w in range(6, 60):
        a, b = i, i + 1
        while a > 0 and i - a < w and t[a - 1] not in STOP: a -= 1
        while b < len(t) and b - i < w and t[b] not in STOP: b += 1
        ctx = t[a:b]
        if N.count(norm(ctx).lower()) == 1 or (a == 0 or t[a-1] in STOP) and (b >= len(t) or t[b] in STOP):
            break
    if N.count(norm(ctx).lower()) != 1:
        print('NOT UNIQUE:', repr(ctx), file=sys.stderr); continue
    ctx = re.sub(r'^\s*(\d+\.|[-*])\s+', '', ctx)  # a list item's number or dash isn't text in the doc
    ops.append({'op': 'replace', 'target': {'kind': 'find', 'text': ctx.strip()}, 'with': {'as': 'text', 'from': {'kind': 'inline', 'content': norm(ctx.strip())}}})
# Dedupe identical finds, then replay the ops in order on the tab's plain text (markup removed), as
# the connector applies them: a find that matches more than once gets the "nth" of the match that
# still holds a curly quote, and a find whose quotes an earlier op already straightened is dropped.
seen = []; ops2 = []
for o in ops:
    if o['target']['text'] in seen: continue
    seen.append(o['target']['text']); ops2.append(o)
plain = re.sub(r'\]\([^)]*\)', '', t)
plain = re.sub(r'<[^>]+>|[`*\[]', '', plain)
out = []
for o in ops2:
    f = norm(o['target']['text']).lower()
    low = norm(plain).lower()
    hits = [m.start() for m in re.finditer(re.escape(f), low)]
    curly = [k for k in hits if re.search('[\u2018\u2019\u201c\u201d]', plain[k:k + len(f)])]
    if not curly:
        continue
    k = curly[0]
    if len(hits) > 1:
        o['target']['nth'] = hits.index(k) + 1
    plain = plain[:k] + o['with']['from']['content'] + plain[k + len(f):]
    out.append(o)
# An update takes at most 64 ops: one payload per line, 60 ops each.
for k in range(0, len(out), 60):
    print(json.dumps({'ops': out[k:k + 60]}, ensure_ascii=False))
