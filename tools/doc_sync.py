#!/usr/bin/env python3
"""Turn a chapter's old and new text into the Claude Docs ops that make the doc match.

Usage: python3 tools/doc_sync.py OLD.md NEW.md [--ids IDS.txt] [--out OPS_PREFIX] [--max 40] [--hunks 8]

OLD.md is the chapter as the doc holds it now (book/'s file, once an export has matched it), NEW.md the
text it should have. Both are split into top-level blocks (heading, paragraph, list, table, code, a run
of <details> toggles, image) and aligned.

- A changed paragraph becomes `find` ops, one per changed stretch, each found by words that occur once in
  the chapter. They need no ids.
- A code block is edited a hunk of lines at a time, as plain text. One with more than --hunks changed
  hunks is replaced whole, because every op's answer repeats the block.
- A list or table whose items or rows keep their number is edited the same way, inside its lines. Otherwise
  the whole block is replaced, which needs its id and hash.
- A new block is an insert after the block before it, which needs that block's id.

Without --ids it lists the blocks whose ids it needs, as `INDEX  kind  first words`, counting the blocks in
the order an outline read prints them. Put `INDEX ID HASH` (the hash only for a replace), one a line, in
IDS.txt, after a first line `rev REV`, and run it again with --ids. It writes OPS_PREFIX-1.json and so on,
each an update's `payload`, at most --max ops each, and prints how many blocks each file should have: the
outline's count must equal the old file's, or the indexes are off.

A block that links to another chapter holds a mention chip in the doc, so it is never replaced whole: the
script says so, and you edit it by hand. Export afterwards and diff with NEW.md: that is the real check.
"""
import argparse, difflib, json, pathlib, re, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fill_payload import straight_quotes  # noqa: E402

LIST = re.compile(r'^(\s*)([-*+]|\d+\.) ')


def blocks(text):
    lines, out, i = text.rstrip('\n').split('\n'), [], 0
    def fence_end(k):
        mark = re.match(r'\s*(`{3,}|~{3,})', lines[k]).group(1)
        k += 1
        while k < len(lines) and lines[k].strip() != mark: k += 1
        return k + 1
    while i < len(lines):
        l = lines[i]
        if not l.strip(): i += 1; continue
        j = i + 1
        if re.match(r'(`{3,}|~{3,})', l): kind, j = 'code', fence_end(i)
        elif l.startswith('#'): kind = 'heading'
        elif l.startswith('|'):
            kind = 'table'
            while j < len(lines) and lines[j].startswith('|'): j += 1
        elif l.startswith('<details>'):
            kind = 'toggles'
            while True:
                while lines[j - 1].strip() != '</details>': j += 1
                k = j
                while k < len(lines) and not lines[k].strip(): k += 1
                if k < len(lines) and lines[k].startswith('<details>'): j = k + 1; continue
                break
        elif LIST.match(l):
            kind, ordered = 'list', bool(re.match(r'\d', l))
            j = i
            while j < len(lines):
                if re.match(r'\s*(`{3,}|~{3,})', lines[j]) and lines[j][0] == ' ': j = fence_end(j); continue
                if lines[j].strip() == '':
                    k = j
                    while k < len(lines) and not lines[k].strip(): k += 1
                    if k == len(lines): break
                    m = LIST.match(lines[k])
                    if lines[k][0] == ' ' or (m and bool(re.match(r'\d', lines[k])) == ordered): j = k; continue
                    break
                if lines[j][0] != ' ' and not LIST.match(lines[j]): break
                j += 1
        elif l.startswith('!['): kind = 'image'
        else:
            kind = 'paragraph'
            while j < len(lines) and lines[j].strip() and not re.match(r'(#|\||```|<details>|!\[)', lines[j]): j += 1
        out.append((kind, '\n'.join(lines[i:j]).rstrip()))
        i = j
    return out


ATOM = re.compile(r'\\[!-/:-@\[-`{-~]|`+[^`]*`+|\[[^\]]*\]\([^)]*\)|\*\*(?:`[^`]*`|\[[^\]]*\]\([^)]*\)|[^*])+\*\*|(?<![\w*])\*[^*\s][^*]*\*(?!\w)|\s+|[^\s`\[*\\]+|.')


def plain(md):
    """What a find sees: no backticks around code, no bold or italics, a link's text only, and an escaped
    character, such as \\* or \\[, without its backslash."""
    out = []
    for a in ATOM.findall(md):
        if a.startswith('\\') and len(a) == 2: out.append(a[1])
        elif a.startswith('`'): out.append(re.sub(r'^`+ ?|(?<=.) ?`+$', '', a) if a.startswith('``') else a.strip('`'))
        elif a.startswith('**') and len(a) > 4: out.append(plain(a[2:-2]))
        elif a.startswith('*') and len(a) > 2: out.append(plain(a[1:-1]))
        elif a.startswith('[') and '](' in a: out.append(plain(a[1:a.index('](')]))
        else: out.append(a)
    return ''.join(out)


# A find ignores quote style and case, so uniqueness must too.
same = lambda s: s.lower().replace('’', "'").replace('‘', "'").replace('“', '"').replace('”', '"')


def line_ops(old, new, whole, code):
    """find ops that turn one line into another. `whole` is the chapter's plain text, for uniqueness."""
    if code: a, b = re.findall(r'\s+|\w+|.', old), re.findall(r'\s+|\w+|.', new)
    else:
        a, b = ATOM.findall(old), ATOM.findall(new)
    seen = (lambda s: s) if code else plain
    spans = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if tag == 'equal': continue
        if spans and i1 - spans[-1][1] <= 8: spans[-1][1], spans[-1][3] = i2, j2
        else: spans.append([i1, i2, j1, j2])
    k = 0
    while k < len(spans):
        i1, i2, j1, j2 = spans[k]
        ok = lambda: (len(seen(''.join(a[i1:i2]))) >= 10 and not a[i1].isspace() and not a[i2 - 1].isspace()
                      and same(whole).count(same(seen(''.join(a[i1:i2])))) == 1
                      and b[j1:j2] and not b[j1].isspace() and not b[j2 - 1].isspace()
                      and not LIST.match(''.join(b[j1:j2]) + ' ') and not re.match(r'[#|>]', ''.join(b[j1:j2])))
        left = True
        while not ok():
            floor = spans[k - 1][1] if k else 0
            ceil = spans[k + 1][0] if k + 1 < len(spans) else len(a)
            if (left or i2 >= ceil) and i1 > floor: i1 -= 1; j1 -= 1
            elif i2 < ceil: i2 += 1; j2 += 1
            else: break
            left = not left
        else:
            spans[k] = [i1, i2, j1, j2]; k += 1; continue
        # The line is too short for a long find: take what there is, if it is unique at all.
        if not (seen(''.join(a[i1:i2])).strip() and same(whole).count(same(seen(''.join(a[i1:i2])))) == 1 and b[j1:j2]): return None
        spans[k] = [i1, i2, j1, j2]
        k += 1
    ops = []
    for i1, i2, j1, j2 in spans:
        find, md = seen(''.join(a[i1:i2])), ''.join(b[j1:j2])
        if len(find) > 1024 or (not code and '|' in find): return None
        w = {'as': 'text' if code else 'markdown', 'from': {'kind': 'inline', 'content': md if code else straight_quotes(md)}}
        ops.append({'op': 'replace', 'target': {'kind': 'find', 'text': find}, 'with': w})
    return ops


def hunk_ops(old, new, whole):
    """find ops that turn one code block's lines into another's, a hunk at a time, or None when a hunk can't be found."""
    a, b, ops = old.split('\n'), new.split('\n'), []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if tag == 'equal': continue
        up = True
        while not ''.join(a[i1:i2]).strip() or not ''.join(b[j1:j2]).strip() or same(whole).count(same('\n'.join(a[i1:i2]))) != 1:
            # Grow over unchanged lines only: the opening fence (line 0) and the closing one can't be found.
            if up and i1 > 1 and j1 > 1 and a[i1 - 1] == b[j1 - 1]: i1 -= 1; j1 -= 1
            elif i2 < len(a) - 1 and j2 < len(b) - 1 and a[i2] == b[j2]: i2 += 1; j2 += 1
            elif i1 > 1 and j1 > 1 and a[i1 - 1] == b[j1 - 1]: i1 -= 1; j1 -= 1
            else: return None
            up = not up
        find = '\n'.join(a[i1:i2])
        if len(find) > 1024: return None
        ops.append({'op': 'replace', 'target': {'kind': 'find', 'text': find}, 'with': {'as': 'text', 'from': {'kind': 'inline', 'content': '\n'.join(b[j1:j2])}}})
    return ops


def cells(row):
    return [c.strip() for c in re.split(r'(?<!\\)\|', row.strip().strip('|'))]


def units(kind, text):
    """The lines of a block that can be edited in place, as (text, is code), and a shape two versions must share."""
    if kind == 'table':
        rows = [cells(l) for l in text.split('\n')]
        return [(c, False) for r in rows for c in r], ('table', [len(r) for r in rows])
    out, shape, fenced = [], [], False
    for l in text.split('\n'):
        if re.match(r'\s*(`{3,}|~{3,})', l): fenced = not fenced; shape.append(l); continue
        if fenced: out.append((l, True)); shape.append('code'); continue
        m = re.match(r'(\s*(?:(?:[-*]|\d+\.) )?)(.*)', l)
        if l.startswith('<details>') or l == '</details>' or not l.strip(): shape.append(l); continue
        shape.append(m.group(1)); out.append((m.group(2), False))
    return out, (kind, shape)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('old'); ap.add_argument('new'); ap.add_argument('--ids'); ap.add_argument('--out'); ap.add_argument('--max', type=int, default=40); ap.add_argument('--hunks', type=int, default=8)
    a = ap.parse_args()
    old, new = (blocks(pathlib.Path(p).read_text()) for p in (a.old, a.new))
    whole = '\n'.join(t if c else plain(t) for k, x in old for t, c in units(k, x)[0])
    ids, rev = {}, None
    if a.ids:
        first, *rest = pathlib.Path(a.ids).read_text().split('\n')
        rev = int(first.split()[1])
        for l in rest:
            if l.strip(): n, *v = l.split(); ids[int(n)] = v
    need, ops = {}, []

    def block_id(n, why):
        need[n] = why
        return ids.get(n, ['?'])[0]

    def content(md):
        if re.search(r'\]\((?!https?:|#)[^)]*\.md', md): print(f'BY HAND: this block links to another chapter: {md[:70]!r}', file=sys.stderr)
        if re.search(r'`[^`\n]*\$[^`\n]*`', re.sub(r'```.*?```', '', md, flags=re.S)): print(f'warning: inline code with a dollar sign: {md[:70]!r}', file=sys.stderr)
        if re.search(r'\\[ux][0-9a-fA-F]', md): print(f'BY HAND: a backslash escape, which the connector decodes: {md[:70]!r}', file=sys.stderr)
        return {'as': 'markdown', 'from': {'kind': 'inline', 'content': straight_quotes(md)}}

    def replace(n, md):
        i = block_id(n, 'replace')
        ops.append({'op': 'replace', 'target': {'kind': 'blocks', 'ids': [i]}, 'ifHash': (ids.get(n, []) + ['?', '?'])[1], 'ifRev': rev, 'with': content(md)})

    def edit(n, m):
        (k1, t1), (k2, t2) = old[n], new[m]
        (u1, s1), (u2, s2) = units(k1, t1), units(k2, t2)
        got = []
        if k1 == 'code':
            got = hunk_ops(t1, t2, whole)
            if got is not None and len(got) <= a.hunks and sum(len(json.dumps(o)) for o in got) < len(t2) * 1.5: ops.extend(got); return
            replace(n, t2); return
        if s1 == s2 and len(u1) == len(u2):
            for (x, c), (y, _) in zip(u1, u2):
                if x == y: continue
                o = line_ops(x, y, whole, c) if x and y else None
                if o is None: break
                got += o
            else:
                if sum(len(json.dumps(o)) for o in got) < len(t2) + 400: ops.extend(got); return
        replace(n, t2)

    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        if tag == 'equal': continue
        o, n = list(range(i1, i2)), list(range(j1, j2))
        pairs, start = {}, 0  # pair each old block with the likeliest new one of its kind, in order
        for x in o:
            best = max((y for y in n[start:] if new[y][0] == old[x][0]), default=None,
                       key=lambda y: difflib.SequenceMatcher(None, old[x][1], new[y][1], autojunk=False).ratio())
            if best is not None and (len(o) == len(n) or difflib.SequenceMatcher(None, old[x][1], new[best][1], autojunk=False).ratio() > 0.3):
                pairs[best] = x; start = n.index(best) + 1
        for x in o:
            if x not in pairs.values():
                i = block_id(x, 'delete')
                ops.append({'op': 'delete', 'target': {'kind': 'blocks', 'ids': [i]}, 'ifHash': (ids.get(x, []) + ['?', '?'])[1], 'ifRev': rev})
        after, run = i1 - 1, []
        def flush():
            if run: ops.append({'op': 'insert', 'target': {'kind': 'blocks', 'ids': [block_id(after, need.get(after, 'insert after'))]}, 'side': 'after', 'source': content('\n\n'.join(run))})
            run.clear()
        for y in n:
            if y in pairs: flush(); edit(pairs[y], y); after = pairs[y]
            else: run.append(new[y][1])
        flush()

    print(f'{len(old)} blocks in the old file, {len(new)} in the new; {len(ops)} ops', file=sys.stderr)
    missing = [n for n in sorted(need) if n not in ids or (need[n] != 'insert after' and len(ids[n]) < 2)]
    if missing:
        for n in missing: print(f'{n}  {need[n]}  {old[n][0]}  {old[n][1][:60]!r}')
        sys.exit(3)
    # Inserts last, so their text can't make a find ambiguous, but before the replace of a block they follow,
    # which would take their anchor away.
    gone = {o['target']['ids'][0] for o in ops if o['op'] != 'insert' and o['target']['kind'] == 'blocks'}
    ops.sort(key=lambda o: 1 if o['op'] != 'insert' else 0 if o['target']['ids'][0] in gone else 2)
    # Ops apply one after another, so a find must still be unique once the ops before it have run.
    state = whole
    for o in ops:
        text = (o.get('source') or o.get('with') or {}).get('from', {}).get('content', '')
        text = text if (o.get('with') or {}).get('as') == 'text' else plain(text.replace("\\'", "'").replace('\\"', '"'))
        if o['target']['kind'] != 'find': state += '\n' + text; continue
        find = o['target']['text']
        if same(state).count(same(find)) != 1: print(f'AMBIGUOUS once the ops before it have run: {find!r}', file=sys.stderr)
        i = same(state).find(same(find))
        state = state[:i] + text + state[i + len(find):]
    for k in range(0, len(ops), a.max):
        path = f'{a.out}-{k // a.max + 1}.json'
        pathlib.Path(path).write_text(json.dumps({'ops': ops[k:k + a.max]}, ensure_ascii=False))
        print(path, len(ops[k:k + a.max]), 'ops', len(pathlib.Path(path).read_text()), 'bytes')


main()
