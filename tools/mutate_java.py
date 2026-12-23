#!/usr/bin/env python3
"""Run a Java lab's tests against wrong implementations (mutants).

Usage: python3 tools/mutate_java.py LAB_DIR MUTANTS.py [--work DIR] [--jobs N] [--timeout S]
       [--only NAME,NAME] [-- extra mvn args]

MUTANTS.py defines MUTANTS = [(name, file, old_text, new_text), ...], with file relative to
LAB_DIR; a mutant that needs several edits in one file is (name, file, [(old, new), ...]).
MUTANTS.py may also set MVN_ARGS, a list of extra Maven arguments for every run, such as
["-Dtest=!BarrierCheckTest", "-Dsurefire.failIfNoSpecifiedTests=false"] to see what the other
tests catch alone; arguments after `--` on the command line are added to them. For each mutant this copies LAB_DIR (without `target/`) into a fresh folder under DIR
(default: the system's temporary folder; in the sandbox, pass a folder in the scratchpad),
replaces old_text, which must occur exactly once in file, with new_text, and requires
`mvn -q -o test-compile` to succeed: a mutant that doesn't compile fails `mvn test` too, and
would look caught. It then runs `mvn -q -o test` with a timeout (default 900 seconds; a timeout
counts as caught, and is reported as one). Up to --jobs mutants run at once (default 1: timing
tests and stress tests need the machine to themselves).

Prints CAUGHT, ACCEPTED, TIMEOUT or NO-BUILD for each, then the accepted list. Every accepted
mutant is a gap in the tests unless it behaves exactly like the reference: say which, and why.
Maven must have run once in LAB_DIR online, so `-o` finds every plugin and dependency.
"""
import concurrent.futures
import os
import re
import runpy
import shutil
import subprocess
import sys
import tempfile

args = sys.argv[1:]
extra = args[args.index("--") + 1:] if "--" in args else []
args = args[:args.index("--")] if "--" in args else args


def option(flag, default):
    if flag in args:
        i = args.index(flag)
        value = args[i + 1]
        del args[i:i + 2]
        return value
    return default


work = option("--work", None)
jobs = int(option("--jobs", "1"))
timeout = int(option("--timeout", "900"))
only = option("--only", None)
lab, spec = os.path.abspath(args[0]), args[1]
if work:
    os.makedirs(work, exist_ok=True)
loaded = runpy.run_path(spec)
mutants = loaded["MUTANTS"]
extra = list(loaded.get("MVN_ARGS", [])) + extra
if only:
    wanted = set(only.split(","))
    mutants = [m for m in mutants if m[0] in wanted]


def summary(output):
    """The most telling line of Surefire's output: the first failure, or the totals."""
    for pattern in (r"\[ERROR\]\s+(\S+:\d+ .*)", r"\[ERROR\] (Failures: .*)", r"(Tests run: .*Failures.*)"):
        found = re.findall(pattern, output)
        if found:
            return found[0][:220]
    lines = [l for l in output.strip().splitlines() if l.strip()]
    return lines[-1][:220] if lines else ""


def run(mutant):
    name, filename, *rest = mutant
    edits = rest[0] if len(rest) == 1 else [tuple(rest)]
    tmp = tempfile.mkdtemp(dir=work, prefix="mut-")
    dst = os.path.join(tmp, "lab")
    try:
        shutil.copytree(lab, dst, ignore=shutil.ignore_patterns("target"), symlinks=True)
        path = os.path.join(dst, filename)
        text = open(path).read()
        for old, new in edits:
            if text.count(old) != 1:
                return name, "SKIPPED", f"old text found {text.count(old)} times"
            text = text.replace(old, new)
        open(path, "w").write(text)
        built = subprocess.run(["mvn", "-q", "-o", "test-compile", *extra], cwd=dst, capture_output=True, text=True)
        if built.returncode:
            error = re.findall(r"\[ERROR\] (/\S+:\[\d+,\d+\] .*)", built.stdout)
            return name, "NO-BUILD", (error[0] if error else built.stdout[-200:]).replace(dst, "")
        try:
            tested = subprocess.run(["mvn", "-o", "test", *extra], cwd=dst, capture_output=True, text=True,
                                    timeout=timeout)
        except subprocess.TimeoutExpired:
            return name, "TIMEOUT", f"no result after {timeout} s"
        return name, "ACCEPTED" if tested.returncode == 0 else "CAUGHT", summary(tested.stdout)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


accepted, broken = [], []
with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as pool:
    for name, verdict, detail in pool.map(run, mutants):
        print(f"{verdict:9} {name}: {detail}", flush=True)
        if verdict == "ACCEPTED":
            accepted.append(name)
        elif verdict in ("NO-BUILD", "SKIPPED"):
            broken.append(name)
print(f"\n{len(mutants)} mutants, {len(accepted)} accepted: {', '.join(accepted) or 'none'}")
if broken:
    print(f"fix these, which proved nothing: {', '.join(broken)}")
