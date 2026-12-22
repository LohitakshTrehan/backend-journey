"""Check that code blocks quoting starter files match those files exactly.

Usage:
    python3 tools/check_quotes.py CHAPTER.md=FILE [CHAPTER.md=FILE ...]
    python3 tools/check_quotes.py --partial CHAPTER.md PATH [PATH ...]

For each pair, finds the fenced code block in CHAPTER.md that starts with the
file's first line and prints OK when it equals the file, or DIFF and a diff.
A file that the chapter never quotes prints DIFF with 0 candidate blocks.

With --partial, checks quotes of part of a file too: every code block whose first
line (12 characters or more, indentation included) is a whole line of a source
file under the PATHs must appear in that file verbatim. Blocks quoting nothing
(commands, output) are skipped. Exits 1 if anything differs.
"""
import difflib
import pathlib
import re
import sys


def fenced_blocks(text):
    """The contents of the fenced code blocks in text. A fence is a line of three or more backticks
    or tildes, with an optional info string; it closes at a line of the same character, at least as
    many, and nothing else, so a block can hold a shorter fence (a sample that quotes Markdown)."""
    blocks, lines, i = [], text.split('\n'), 0
    while i < len(lines):
        m = re.match(r'^ {0,3}(`{3,}|~{3,})', lines[i])
        if not m:
            i += 1
            continue
        fence, body, i = m.group(1), [], i + 1
        while i < len(lines) and not re.fullmatch(r' {0,3}' + re.escape(fence[0]) + '{' + str(len(fence)) + r',}\s*', lines[i]):
            body.append(lines[i])
            i += 1
        blocks.append('\n'.join(body))
        i += 1
    return blocks


def check(chapter, path):
    text = pathlib.Path(chapter).read_text()
    blocks = fenced_blocks(text)
    src = pathlib.Path(path).read_text().rstrip('\n')
    first = src.split('\n', 1)[0]
    candidates = [b for b in blocks if b.split('\n', 1)[0] == first and len(b) > 0.5 * len(src)]
    ok = any(b == src for b in candidates)
    print(('OK  ' if ok else 'DIFF'), path, f'({len(candidates)} candidate blocks)')
    if not ok and candidates:
        quoted = max(candidates, key=len)
        diff = difflib.unified_diff(src.splitlines(True), (quoted + '\n').splitlines(True), 'file', 'chapter')
        print(''.join(list(diff)[:40]))
    return ok


SOURCE = {'.mjs', '.js', '.go', '.sql', '.proto', '.sh', '.yaml', '.yml', '.conf', '.json', '.md', '.py', '.toml',
          '.java', '.xml', '.properties', '.litmus', ''}


def partial(chapter, paths):
    text = pathlib.Path(chapter).read_text()
    blocks = fenced_blocks(text)
    files = {}
    for path in map(pathlib.Path, paths):
        found = [path] if path.is_file() else sorted(
            f for f in path.rglob('*')
            if f.is_file() and f.suffix in SOURCE and 'node_modules' not in f.parts)
        for f in found:
            files[str(f)] = f.read_text(errors='replace')
    ok, checked = True, 0
    for block in blocks:
        first = block.split('\n', 1)[0]
        if len(first.strip()) < 12:
            continue
        homes = [f for f, src in files.items() if first in src.split('\n')]
        if not homes:
            continue
        checked += 1
        if any(block in files[f] for f in homes):
            continue
        ok = False
        src = files[homes[0]].split('\n')
        start = src.index(first)
        region = src[start:start + block.count('\n') + 1]
        print('DIFF', homes[0], '|', first.strip()[:70])
        diff = difflib.unified_diff([l + '\n' for l in region], [l + '\n' for l in block.split('\n')], 'file', 'chapter')
        print(''.join(list(diff)[:40]))
    print(('OK  ' if ok else 'DIFF'), chapter, f'({checked} quoted blocks checked)')
    return ok


if __name__ == '__main__':
    if sys.argv[1:2] == ['--partial']:
        sys.exit(0 if partial(sys.argv[2], sys.argv[3:]) else 1)
    results = [check(*arg.split('=', 1)) for arg in sys.argv[1:]]
    sys.exit(0 if all(results) else 1)
