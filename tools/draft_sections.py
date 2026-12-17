#!/usr/bin/env python3
"""Split a rendered chapter into its title, lead and '## ' sections.

Usage:
    python3 tools/draft_sections.py RENDERED.md            lists the sections, numbered from 1
    python3 tools/draft_sections.py RENDERED.md 1-2 5      prints those sections' markdown, joined

The doc's chapter tab holds the title and lead, then one pending block per group of sections; send
each group with tools/fill_payload.py.
"""
import re
import sys


def sections(text):
    parts = re.split(r'\n(?=## )', text.rstrip('\n'))
    title, lead = parts[0].split('\n\n', 1)
    return title, lead, parts[1:]


def pick(text, groups):
    _, _, secs = sections(text)
    out = []
    for g in groups:
        a, b = (g.split('-') + [g])[:2]
        out += [s.strip('\n') for s in secs[int(a) - 1:int(b)]]
    return '\n\n'.join(out)


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    text = open(sys.argv[1]).read()
    if len(sys.argv) == 2:
        title, lead, secs = sections(text)
        print('TITLE', title)
        print('LEAD', lead[:80], '...')
        for i, s in enumerate(secs, 1):
            print(i, s.split('\n', 1)[0], len(s))
    else:
        print(pick(text, sys.argv[2:]))
