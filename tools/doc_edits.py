#!/usr/bin/env python3
"""Apply a list of edits to a book chapter and build the matching Claude Docs ops.

Usage: python3 tools/doc_edits.py BASE.md EDITS.py OUT.md OPS.json

E = [(old, new), (old, new, 'text'), ('AFTER', anchor, new_paragraph_md), ...]
Replacements as in ref_edit.py. AFTER inserts a new paragraph after the line holding anchor;
its op targets ids ["ANCHOR::<plain anchor>"], which must be resolved to a block id before sending
(a `read` of kind `search` for the anchor gives the paragraph's id).

OUT.md is BASE.md with every edit applied: diff the tab's next export against it. Each old text must
occur once in BASE.md. Finds use the old text without backticks, bold, italics or link syntax (code
spans keep their content as written, so `h**2` stays h**2). Markdown replacements have their quotes
escaped outside code (fill_payload's straight_quotes), so they come back straight. Before sending:
remove a list item's leading "- " or "3. " from its find and its replacement (finds can't include them),
find a table cell's words without its pipes (a whole row or a new row needs a whole-table replace with
ifHash and ifRev), and use markdown mode whenever the new text has formatting (text mode drops
backticks). The script warns about each of these. A markdown replace of a find that crosses bold text
loses the bold unless the replacement repeats it.
"""
import json, pathlib, re, runpy, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fill_payload import straight_quotes  # noqa: E402
base, edits_py, out, ops_out = sys.argv[1:]
E = runpy.run_path(edits_py)['E']
def plain(md):
    """The text a find sees: link text without its target, code without backticks, no bold or italics."""
    md = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', md)
    out = []
    for i, part in enumerate(re.split(r'(`+[^`]*`+)', md)):
        if i % 2:
            out.append(part.strip('`'))
        else:
            part = part.replace('**', '')
            out.append(re.sub(r'(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])', r'\1', part))
    return ''.join(out)
def warn(message):
    print(f'warning: {message}', file=sys.stderr)
text = open(base).read()
ops = []
for e in E:
    if e[0] == 'AFTER':
        _, anchor, new = e
        lines = text.split('\n')
        hits = [i for i, l in enumerate(lines) if anchor in l]
        if len(hits) != 1: sys.exit(f'{len(hits)} lines hold anchor {anchor[:70]!r}')
        i = hits[0]
        lines[i+1:i+1] = ['', new]
        text = '\n'.join(lines)
        ops.append({'op': 'insert', 'target': {'kind': 'blocks', 'ids': ['ANCHOR::' + plain(anchor)]}, 'side': 'after',
                    'source': {'as': 'markdown', 'from': {'kind': 'inline', 'content': straight_quotes(new)}}})
        continue
    old, new, *mode = e
    n = text.count(old)
    if n != 1: sys.exit(f'{n} matches for {old[:80]!r}')
    text = text.replace(old, new)
    find = plain(old)
    if len(find) > 1024: sys.exit(f'find over 1024: {find[:60]!r}')
    t = mode == ['text']
    if '|' in find:
        warn(f'a find holds a pipe, which a table cell find can\'t: {find[:60]!r}')
    if re.match(r'\s*(-|\d+\.) ', find):
        warn(f'a find starts with a list marker: {find[:60]!r}')
    if t and re.search(r'[\'"]', new):
        warn(f'a text replacement holds a quote, which may come back curly: {new[:60]!r}')
    content = plain(new) if t else straight_quotes(new)
    ops.append({'op': 'replace', 'target': {'kind': 'find', 'text': find},
                'with': {'as': 'text' if t else 'markdown', 'from': {'kind': 'inline', 'content': content}}})
open(out, 'w').write(text)
json.dump(ops, open(ops_out, 'w'), ensure_ascii=False, indent=0)
print(f'{len(ops)} ops, {sum(1 for o in ops if o["op"]=="insert")} inserts')
