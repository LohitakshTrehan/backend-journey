#!/usr/bin/env python3
"""Run a Python lab's tests against wrong implementations (mutants).

Usage: python3 tools/mutate_py.py LAB_DIR MUTANTS.py [--work DIR] [-- pytest args]

MUTANTS.py defines MUTANTS = [(name, file, old_text, new_text), ...]. For each mutant this copies
LAB_DIR into a fresh folder under DIR (default: the system's temporary folder; in the sandbox, pass
a folder in the scratchpad), links the lab's .venv into it, replaces old_text, which must occur
exactly once in file, with new_text, checks the changed module imports (a mutant that doesn't
import proves nothing, as a Go mutant that doesn't build), then runs pytest -x in the copy.

Prints CAUGHT or ACCEPTED for each, and the accepted list at the end. Every accepted mutant is a
gap in the tests unless it behaves exactly like the reference: say which, and why.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import runpy

args = sys.argv[1:]
extra = args[args.index("--") + 1:] if "--" in args else []
args = args[:args.index("--")] if "--" in args else args
work = None
if "--work" in args:
    i = args.index("--work")
    work = args[i + 1]
    del args[i:i + 2]
lab, spec = os.path.abspath(args[0]), args[1]
python = os.path.join(lab, ".venv", "bin", "python")
if not os.path.exists(python):
    sys.exit(f"no {python}: run uv sync in the lab first")
accepted = []
for name, filename, old, new in runpy.run_path(spec)["MUTANTS"]:
    tmp = tempfile.mkdtemp(dir=work)
    dst = os.path.join(tmp, "lab")
    shutil.copytree(lab, dst, ignore=shutil.ignore_patterns(".venv", "__pycache__", ".pytest_cache"), symlinks=True)
    os.symlink(os.path.join(lab, ".venv"), os.path.join(dst, ".venv"))
    path = os.path.join(dst, filename)
    text = open(path).read()
    if text.count(old) != 1:
        print(f"!! {name}: old text found {text.count(old)} times")
        shutil.rmtree(tmp)
        continue
    open(path, "w").write(text.replace(old, new))
    module = os.path.splitext(os.path.basename(filename))[0]
    imported = subprocess.run([python, "-I", "-c", f"import sys; sys.path.insert(0, {dst!r}); import {module}"],
                              capture_output=True, text=True, cwd=dst)
    if imported.returncode:
        print(f"!! {name}: does not import: {imported.stderr.strip().splitlines()[-1]}")
        shutil.rmtree(tmp)
        continue
    run = subprocess.run([python, "-m", "pytest", "-q", "-x", "-p", "no:cacheprovider", *extra],
                         capture_output=True, text=True, cwd=dst, timeout=900)
    last = run.stdout.strip().splitlines()[-1] if run.stdout.strip() else run.stderr[-200:]
    if run.returncode == 0:
        accepted.append(name)
    print(f"{'CAUGHT' if run.returncode else 'ACCEPTED':9} {name}: {last}")
    shutil.rmtree(tmp)
print("accepted:", accepted)
