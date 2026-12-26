"""List sentences in book/ longer than a word limit.

Usage:
    python3 tools/sentence_lengths.py [LIMIT]    # default 50, the soft ceiling in AGENTS.md

Skips ERRATA.md, fenced code, HTML tags, image links and table rows, and keeps
link text. Prints "<words> <file>: <start of sentence>" for each long sentence.
"""
import pathlib
import re
import sys

limit = int(sys.argv[1]) if len(sys.argv) > 1 else 50
for path in sorted(pathlib.Path('book').rglob('*.md')):
    if path.name == 'ERRATA.md':
        continue
    text = path.read_text()
    text = re.sub(r'```.*?```', '', text, flags=re.S)
    # Tags go, but not inside inline code, where `<= 34 ... <id>` isn't one.
    text = re.sub(r'(`+)(?!`).+?(?<!`)\1(?!`)|<[^>]+>', lambda m: m[0] if m[1] else ' ', text)
    text = re.sub(r'!\[[^\]]*\]\([^)]*\)', '', text)
    text = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', text)
    for line in text.split('\n'):
        if line.lstrip().startswith('|'):
            continue
        line = re.sub(r'^\s*([-*]|\d+\.)\s+', '', line)
        for sentence in re.split(r'(?<=[.!?])\s+(?=[A-Z`*"(])', line):
            words = len(sentence.split())
            if words > limit:
                print(f'{words:3d} {path}: {sentence[:160]}')
