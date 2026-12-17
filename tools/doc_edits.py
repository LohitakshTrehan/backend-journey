#!/usr/bin/env python3
"""Apply a list of edits to a book chapter and build the matching Claude Docs ops.

Usage: python3 tools/doc_edits.py BASE.md EDITS.py OUT.md OPS.json

E = [(old, new), (old, new, 'text'), ('AFTER', anchor, new_paragraph_md), ...]
Replacements as in ref_edit.py. AFTER inserts a new paragraph after the line holding anchor;
its op targets ids ["ANCHOR::<plain anchor>"], which must be resolved to a block id before sending
(a `read` of kind `search` for the anchor gives the paragraph's id).

OUT.md is BASE.md with every edit applied: diff the tab's next export against it. Each old text must
occur once in BASE.md. Finds use the old text without backticks, bold or link syntax. Before sending:
remove a list item's leading "- " or "3. " from its find and its replacement (finds can't include them),
and use markdown mode whenever the new text has formatting (text mode drops backticks).
"""
import json, re, runpy, sys
base, edits_py, out, ops_out = sys.argv[1:]
E = runpy.run_path(edits_py)['E']
def plain(md):
    md = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', md)
    return md.replace('**', '').replace('`', '')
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
                    'source': {'as': 'markdown', 'from': {'kind': 'inline', 'content': new}}})
        continue
    old, new, *mode = e
    n = text.count(old)
    if n != 1: sys.exit(f'{n} matches for {old[:80]!r}')
    text = text.replace(old, new)
    find = plain(old)
    if len(find) > 1024: sys.exit(f'find over 1024: {find[:60]!r}')
    t = mode == ['text']
    ops.append({'op': 'replace', 'target': {'kind': 'find', 'text': find},
                'with': {'as': 'text' if t else 'markdown', 'from': {'kind': 'inline', 'content': plain(new) if t else new}}})
open(out, 'w').write(text)
json.dump(ops, open(ops_out, 'w'), ensure_ascii=False, indent=0)
print(f'{len(ops)} ops, {sum(1 for o in ops if o["op"]=="insert")} inserts')
