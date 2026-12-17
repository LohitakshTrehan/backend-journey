#!/usr/bin/env python3
"""Find DDIA (first edition) page numbers, for citations like (Ref: DDIA: chapter 5 page 161-167).

It reads a text extract of the owner's own PDF, made with `pdftotext -layout DDIA.pdf ddia.txt` in
the scratchpad. Never commit the PDF or the extract: the repo is public. Set DDIA_TEXT to its path.

  DDIA_TEXT=... ddia_pages.py toc 5                         every section of chapter 5, with its pages
  DDIA_TEXT=... ddia_pages.py section "Leaders and Followers"  a section's chapter and page range
  DDIA_TEXT=... ddia_pages.py heading "Scaling to Higher Load" the page of a heading the contents omit
  DDIA_TEXT=... ddia_pages.py phrase "semi-synchronous"        the printed page of every passage with it

A section's range ends on the page where the next section at its level starts. Pages before chapter 5
that belong to the Part II introduction (145-148) print as chapter 4: cite them as "Part II introduction".
"""
import os
import re
import sys


TEXT = os.environ.get('DDIA_TEXT') or sys.exit('set DDIA_TEXT to a pdftotext -layout extract of DDIA')
s = open(TEXT).read()
pages = s.split('\f')

# Printed page number of each PDF page, from its footer: "152   |   Chapter 5: Replication" or
# "Leaders and Followers   |   153".
printed = []
for p in pages:
    num = None
    for line in reversed(p.strip().splitlines()[-4:] if p.strip() else []):
        m = re.search(r'^\s*(\d+)\s+\|\s+\S', line) or re.search(r'\|\s+(\d+)\s*$', line)
        if m:
            num = int(m.group(1))
            break
    printed.append(num)
# Fill pages without a footer (chapter openers) from their neighbours.
for i in range(len(printed)):
    if printed[i] is None:
        prev = next((printed[j] + (i - j) for j in range(i - 1, -1, -1) if printed[j] is not None), None)
        printed[i] = prev

# The table of contents: the first ~320 lines.
toc = []
chapter = None
for line in s.splitlines()[:420]:
    m = re.match(r'^(\s*)(.+?)[\s.]{2,}(\d+)\s*$', line)
    if not m:
        continue
    indent, title, page = len(m.group(1)), m.group(2).strip().rstrip(' .'), int(m.group(3))
    cm = re.match(r'^(\d+)\.\s+(.*)', title)
    if cm:
        chapter = int(cm.group(1))
    toc.append({'indent': indent, 'title': title, 'page': page, 'chapter': chapter})
for i, e in enumerate(toc):
    end = None
    for f in toc[i + 1:]:
        if f['indent'] <= e['indent']:
            end = f['page']
            break
    e['end'] = end if end is not None else e['page']


def chapter_of(page):
    best = None
    for e in toc:
        if re.match(r'^\d+\.\s', e['title']) and e['page'] is not None and e['page'] <= page:
            best = e['chapter']
    return best


def rng(a, b):
    return f'{a}' if a == b else f'{a}-{b}'


cmd = sys.argv[1]
if cmd == 'section':
    want = sys.argv[2].lower()
    for e in toc:
        if e['title'].lower().strip(' .') == want or want in e['title'].lower():
            print(f"chapter {e['chapter']} page {rng(e['page'], e['end'])} | {e['title']}")
elif cmd == 'phrase':
    want = re.sub(r'\s+', ' ', sys.argv[2].lower())
    for i, p in enumerate(pages):
        flat = re.sub(r'\s+', ' ', p.lower().replace('\u2010\n', '').replace('-\n', ''))
        if want in flat and i > 20:
            pg = printed[i]
            where = f'chapter {chapter_of(pg)} page {pg}' if pg is not None else 'an unnumbered page'
            print(f'{where} (pdf page {i + 1})')
elif cmd == 'toc':
    ch = int(sys.argv[2])
    for e in toc:
        if e['chapter'] == ch:
            print(f"{' ' * (e['indent'] // 2)}{e['title']}  {rng(e['page'], e['end'])}")
if cmd == 'heading':
    want = sys.argv[2].strip().lower()
    line_page = []
    for i, p in enumerate(pages):
        for line in p.splitlines():
            if line.strip().lower() == want and i > 20:
                print(f'chapter {chapter_of(printed[i])} page {printed[i]} | {line.strip()}')
