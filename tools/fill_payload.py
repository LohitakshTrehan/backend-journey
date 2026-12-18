#!/usr/bin/env python3
"""Print the Claude Docs update payload that fills one pending block with sections of a chapter.

Usage: python3 tools/fill_payload.py RENDERED.md GROUP PENDING_ID [--diagram NODE_ID CAPTION]

GROUP is like 3-4 (see tools/draft_sections.py). With --diagram, a line '@@DIAGRAM ...@@' in those
sections becomes an embed of the widget NODE_ID (create the widget first). Send the printed JSON as
the `payload` of an `update` on the chapter's body node, with engine prose.

The connector decodes a backslash-u or backslash-x escape (such as the one Go prints for <) into the
character itself, even inside code. So each one is sent as backslash, letter, Q, and extra plain-text
ops remove the Q afterwards: they carry no backslash, so nothing is decoded. Diff the export against
the rendered draft anyway.
"""
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from draft_sections import pick  # noqa: E402


def straight_quotes(md):
    """Escapes ' and " in prose as \\' and \\", so the connector keeps them straight instead of
    curling them. Code blocks, inline code, HTML tags and link targets are left alone."""
    out, fenced = [], False
    for line in md.split('\n'):
        if line.lstrip().startswith('```'):
            fenced = not fenced
            out.append(line)
            continue
        if fenced:
            out.append(line)
            continue
        parts = re.split(r'(`+[^`]*`+|<[^>\n]+>|\]\([^)\s]*\))', line)
        out.append(''.join(part if i % 2 else part.replace("'", "\\'").replace('"', '\\"')
                           for i, part in enumerate(parts)))
    return '\n'.join(out)


def payload(rendered, group, pending, diagram=None):
    md = pick(pathlib.Path(rendered).read_text(), [group])
    blocks = {}
    marker = re.search(r'^@@DIAGRAM[^\n]*@@$', md, flags=re.M)
    if marker:
        if not diagram:
            sys.exit('these sections hold a @@DIAGRAM@@ marker: pass --diagram NODE_ID CAPTION')
        md = md.replace(marker.group(0), '<?claude block dia?>')
        blocks['dia'] = {'type': 'embed', 'ref': f'node/{diagram[0]}', 'caption': diagram[1]}
    cleanup = []

    def protect(m):
        cleanup.append(m.group(1))
        return '\\' + m.group(1) + 'Q'

    md = re.sub(r'\\([ux])(?=[0-9a-fA-F])', protect, md)
    if re.search(r'[a-z]Q', md.replace('\\uQ', '').replace('\\xQ', '')) and cleanup:
        print('warning: the text already holds a letter followed by Q; check the cleanup ops', file=sys.stderr)
    md = straight_quotes(md)
    w = {'as': 'markdown', 'from': {'kind': 'inline', 'content': md}}
    if blocks:
        w['blocks'] = blocks
    ops = [{'op': 'replace', 'target': {'kind': 'blocks', 'ids': [pending]}, 'with': w}]
    for letter in cleanup:
        ops.append({'op': 'replace', 'target': {'kind': 'find', 'text': letter + 'Q', 'nth': 1},
                    'with': {'as': 'text', 'from': {'kind': 'inline', 'content': letter}}})
    if len(ops) > 64:
        sys.exit(f'{len(ops)} ops: an update takes at most 64. Send fewer sections at once')
    return {'ops': ops}


if __name__ == '__main__':
    args = sys.argv[1:]
    diagram = None
    if '--diagram' in args:
        i = args.index('--diagram')
        diagram = (args[i + 1], args[i + 2])
        del args[i:i + 3]
    if len(args) != 3:
        sys.exit(__doc__)
    print(json.dumps(payload(*args, diagram=diagram), ensure_ascii=False))
