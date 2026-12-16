"""Turn edits to starter files into Claude Docs find/replace ops.

When a starter file that a chapter quotes changes, the doc's code block must
change the same way. This prints one `replace` op per changed hunk, as JSON for
a prose `update` call: each op finds the old lines (with one line of context)
and replaces them with the new ones, as plain text, inside the code block.

Usage:
    python3 tools/doc_code_ops.py CHAPTER.md FILE [FILE ...] [--base REV]

CHAPTER.md is the exported chapter as it was before the change (the doc's
current text); REV defaults to HEAD, the files' old version. Warnings go to
stderr: a find text that isn't unique in the chapter, or that is over the
connector's 1,024-character limit (split that hunk by hand).
"""
import difflib
import json
import pathlib
import subprocess
import sys

args = sys.argv[1:]
base = 'HEAD'
if '--base' in args:
    i = args.index('--base')
    base = args[i + 1]
    del args[i:i + 2]
chapter_path, files = args[0], args[1:]
chapter = pathlib.Path(chapter_path).read_text()

ops = []
for path in files:
    old = subprocess.run(['git', 'show', f'{base}:{path}'], capture_output=True, text=True, check=True).stdout
    a, b = old.splitlines(keepends=True), pathlib.Path(path).read_text().splitlines(keepends=True)
    for group in difflib.SequenceMatcher(None, a, b).get_grouped_opcodes(1):
        i1, i2, j1, j2 = group[0][1], group[-1][2], group[0][3], group[-1][4]
        find, replace = ''.join(a[i1:i2]).rstrip('\n'), ''.join(b[j1:j2]).rstrip('\n')
        count = chapter.count(find)
        if count != 1:
            print(f'WARNING {path}: find text occurs {count} times in the chapter', file=sys.stderr)
        if len(find) > 1024:
            print(f'WARNING {path}: find text is {len(find)} characters, over the 1,024 limit', file=sys.stderr)
        ops.append({'op': 'replace', 'target': {'kind': 'find', 'text': find},
                    'with': {'as': 'text', 'from': {'kind': 'inline', 'content': replace}}})
print(json.dumps(ops, indent=1))
