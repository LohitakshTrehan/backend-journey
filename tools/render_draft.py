#!/usr/bin/env python3
"""Render a chapter draft: replace quote markers with fenced code read from the repo.

Usage: python3 tools/render_draft.py DRAFT.md OUT.md

A line that is exactly one of these markers becomes a fenced code block:

    @@QUOTE path@@                      the whole file
    @@QUOTE path from "A" to "B"@@      from the first line that starts with A, through the next
                                        line that is exactly B (such as a comment through "}")
    @@QUOTE path:12-30@@                lines 12 to 30 (drifts when the file changes: prefer from/to)

Paths are relative to the repo root. The language tag comes from the file's extension. Every other
line is copied as it is, so @@DIAGRAM ...@@ markers stay for tools/fill_payload.py.
"""
import pathlib
import re
import sys

REPO = pathlib.Path(__file__).resolve().parent.parent
LANG = {'.mjs': 'js', '.js': 'js', '.go': 'go', '.sql': 'sql', '.yaml': 'yaml', '.yml': 'yaml',
        '.proto': 'protobuf', '.sh': 'bash', '.json': 'json', '.py': 'python', '.conf': 'nginx',
        '.java': 'java', '.xml': 'xml', '.properties': 'properties'}


def quote(spec):
    m = re.fullmatch(r'(\S+?)(?::(\d+)-(\d+))?(?: from "(.*)" to "(.*)")?', spec)
    if not m:
        sys.exit(f'bad marker: @@QUOTE {spec}@@')
    path = REPO / m.group(1)
    lines = path.read_text().rstrip('\n').split('\n')
    if m.group(2):
        lines = lines[int(m.group(2)) - 1:int(m.group(3))]
    elif m.group(4) is not None:
        start = next((i for i, l in enumerate(lines) if l.startswith(m.group(4))), None)
        if start is None:
            sys.exit(f'{path}: no line starts with {m.group(4)!r}')
        end = next((i for i in range(start, len(lines)) if lines[i] == m.group(5)), None)
        if end is None:
            sys.exit(f'{path}: no line {m.group(5)!r} after {m.group(4)!r}')
        lines = lines[start:end + 1]
    return ['```' + LANG.get(path.suffix, ''), *lines, '```']


def main(draft, out):
    result = []
    for line in pathlib.Path(draft).read_text().split('\n'):
        m = re.fullmatch(r'@@QUOTE (.+)@@', line)
        result += quote(m.group(1)) if m else [line]
    pathlib.Path(out).write_text('\n'.join(result))


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:3])
