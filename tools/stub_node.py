#!/usr/bin/env python3
"""Make a notes-app chapter's starter files from the reference, or a step's state.

Usage: python3 tools/stub_node.py APP STARTER_DIR DEST [--through N]
       python3 tools/stub_node.py APP STARTER_DIR --check

APP is the reference app (solutions/notes-app on reference-solutions), STARTER_DIR a chapter's
starters/chNN/. For every .mjs or .js file of the starter whose reference has "// TODO (Step N)."
lines, the function right after each such line has its body replaced with
    throw new Error('<name>: not written yet (Step N)');
as the starters have it. With --through N, functions of steps 1 to N keep their bodies: that's the
state after Step N. Files without such lines are copied from the reference unchanged. DEST may exist
(a step's state is written over a copy of the starting state). --check compares the stubs with
STARTER_DIR instead, and prints a diff: what's left should be only helpers a reference adds.
"""
import difflib
import pathlib
import re
import sys

TODO = re.compile(r'^(\s*)// TODO \(Step (\d+)\)\.')


def stub(text, through=0):
    lines, out, i = text.split('\n'), [], 0
    while i < len(lines):
        out.append(lines[i])
        m = TODO.match(lines[i])
        i += 1
        if not m or int(m[2]) <= through:
            continue
        while not lines[i].startswith(m[1]) or lines[i].lstrip().startswith('//'):
            out.append(lines[i])
            i += 1
        # The signature may span lines: it ends at the first line that ends with "{" and closes its parentheses.
        depth = 0
        while True:
            line = lines[i]
            out.append(line)
            i += 1
            depth += line.count('(') - line.count(')')
            if depth == 0 and line.rstrip().endswith('{'):
                break
        head = ' '.join(out[-3:])
        name = re.findall(r'(?:function\*?|async \*|async|\*)\s*(\w+)\s*\(|^\s*(\w+)\s*\(', out[-1]) or re.findall(r'function\*?\s*(\w+)()', head)
        name = next(n for n in name[-1] if n)
        out.append(f"{m[1]}  throw new Error('{name}: not written yet (Step {m[2]})');")
        while not re.match(re.escape(m[1]) + r'\}', lines[i]):
            i += 1
    return '\n'.join(out)


def main(args):
    through = 0
    if '--through' in args:
        k = args.index('--through')
        through = int(args[k + 1])
        del args[k:k + 2]
    app, starter = pathlib.Path(args[0]), pathlib.Path(args[1])
    same = True
    for path in sorted(p for p in starter.rglob('*') if p.is_file()):
        rel = path.relative_to(starter)
        if not (app / rel).exists():
            print(f'{rel}: not in the reference')
            same = False
            continue
        data = (app / rel).read_bytes()
        if rel.suffix in ('.mjs', '.js') and rel.parts[0] != 'test':
            data = stub(data.decode(), through).encode()
        if args[2] == '--check':
            if data != path.read_bytes():
                same = False
                print(''.join(difflib.unified_diff(path.read_text().splitlines(True), data.decode().splitlines(True), f'starter/{rel}', f'stub/{rel}', n=1)))
        else:
            dest = pathlib.Path(args[2]) / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
    if args[2] == '--check':
        print('starter matches the reference' if same else 'differences above')
    return 0 if same else 1


sys.exit(main(sys.argv[1:]))
