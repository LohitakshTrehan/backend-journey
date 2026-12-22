#!/usr/bin/env python3
"""Make a Python lab's starter file from its reference (Part VI on).

Usage: python3 tools/stub_py.py SRC.py DST.py name=step [name=step ...]

Replaces the body of every function named on the command line (after its docstring, which stays)
with `raise NotImplementedError("name: not written yet (Step N)")`. A bare name matches every
function of that name, such as the same method in two classes; Class.method matches only that
class's. Everything else is copied unchanged, so
complete helpers, classes and constants stay. Check the starter imports, and that its tests fail
the counts the chapter states.
"""
import ast
import sys

src, dst, *specs = sys.argv[1:]
steps = dict(s.split("=") for s in specs)
text = open(src).read()
lines = text.split("\n")
edits, found = [], set()
tree = ast.parse(text)
owner = {}
for cls in ast.walk(tree):
    if isinstance(cls, ast.ClassDef):
        for item in cls.body:
            owner[item] = cls.name
for node in ast.walk(tree):
    if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
        continue
    qualified = f"{owner[node]}.{node.name}" if node in owner else node.name
    name = qualified if qualified in steps else node.name if node.name in steps else None
    if name is not None:
        body = node.body
        has_doc = isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant)
        if has_doc and len(body) == 1:
            sys.exit(f"{node.name} has only a docstring: nothing to stub")
        start = body[1].lineno if has_doc else body[0].lineno
        indent = " " * (node.col_offset + 4)
        edits.append((start, body[-1].end_lineno,
                      f'{indent}raise NotImplementedError("{node.name}: not written yet (Step {steps[name]})")'))
        found.add(name)
missing = set(steps) - found
if missing:
    sys.exit(f"not found: {', '.join(sorted(missing))}")
for start, end, new in sorted(edits, reverse=True):
    lines[start - 1:end] = [new]
open(dst, "w").write("\n".join(lines))
print(f"{len(edits)} functions stubbed into {dst}")
