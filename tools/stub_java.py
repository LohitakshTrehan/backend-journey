#!/usr/bin/env python3
"""Make a Java lab's starter from its reference (Part VII on).

Usage: python3 tools/stub_java.py REF_LAB DST_LAB [--check] [--through N] [--drop-imports]

Copies REF_LAB to DST_LAB (DST_LAB must not exist; `target/` is left out) and applies the
markers below to every `.java` file. With --check, it then runs `mvn -q -o test-compile` in
DST_LAB, so a starter that doesn't compile is caught at once.

Markers, all in the reference:

- `// learner: Step N` as the first line inside a method's or constructor's body: the body
  becomes `throw new UnsupportedOperationException("name: not written yet (Step N)");`. The
  Javadoc and signature stay.
- `// learner: new file (Step N)` on a file's first line: the file is left out of the starter
  (the learner writes it, and the tests must not name it), and every `import` of its class is
  taken out of the files that stay.
- `// learner: follow-up (Step N)` on a test file's first line: the interviewer's follow-up. The
  starter has it in `followup/` at the lab's root, outside the build, for the learner to copy in
  when Step N says so.
- `// learner: begin (Step N) TEXT` ... `// learner: end`, each on its own line: the lines
  between (fields, a constructor or helpers the learner adds) become one comment,
  `// Step N: TEXT` (TEXT defaults to "add your own fields here.").
- `// learner: hidden (Step N)` ... `// learner: end`, each on its own line: the lines between
  (a follow-up's methods on a facade, which the learner adds only when the follow-up arrives)
  are left out of the starter entirely, with no comment in their place.

With --drop-imports, a single-type import the file no longer uses is dropped afterwards, so a
machine-coding starter (Chapters 58 to 60), where the learner designs everything behind the facade,
doesn't hint at the reference's classes. Teaching labs keep their imports as hints.
- `// learner: before Step K: CODE`, right after a method's `// learner: Step N` line: with
  --through between N and K - 1, the method's body is CODE (the method as it stood before Step
  K changed it). Otherwise the line is dropped.
- A line ending in `// starter: TEXT`: the starter has TEXT there instead, at the same indent
  (a value the learner fills in, as in a characterization test).

Every marker the tool sees is reported, and a method marker it can't place stops it.

With --through N, every marker of Step N or earlier keeps the reference's code (the marker
itself is dropped), so DST_LAB is the lab as it stands after Step N: run its tests to check each
step passes what the chapter says. A `// starter:` line takes its step from a "(Step N)" in its
TEXT.
"""
import os
import re
import shutil
import subprocess
import sys


def skip_string(text, i):
    """i is at a quote; return the index just past the literal (string, text block or char)."""
    if text.startswith('"""', i):
        end = text.find('"""', i + 3)
        while end != -1 and text[end - 1] == "\\":
            end = text.find('"""', end + 1)
        if end == -1:
            raise ValueError("unterminated text block")
        return end + 3
    quote = text[i]
    i += 1
    while text[i] != quote:
        i += 2 if text[i] == "\\" else 1
    return i + 1


def matching_brace(text, open_index):
    """Index of the } that closes the { at open_index, skipping comments and literals."""
    depth, i = 0, open_index
    while i < len(text):
        if text.startswith("//", i):
            i = text.index("\n", i)
        elif text.startswith("/*", i):
            i = text.index("*/", i) + 2
            continue
        elif text[i] in "\"'":
            i = skip_string(text, i)
            continue
        elif text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    raise ValueError("unbalanced braces")


METHOD = re.compile(r"(\w+)\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*(?:throws\s+[\w.,\s]+)?\{\s*$", re.S)


THROUGH = [0]


def kept(step):
    return step.isdigit() and int(step) <= THROUGH[0]


def stub_methods(text, path, report):
    marker = re.compile(r"^([ \t]*)// learner: Step (\w+)[ \t]*$", re.M)
    while True:
        m = marker.search(text)
        if not m:
            return text
        open_index = text.rfind("{", 0, m.start())
        header = text[max(0, text.rfind(";", 0, open_index), text.rfind("}", 0, open_index)) + 1:open_index + 1]
        found = METHOD.search(header)
        if open_index == -1 or not found:
            sys.exit(f"{path}: can't find the method for the marker at offset {m.start()}")
        name = found.group(1)
        close = matching_brace(text, open_index)
        if kept(m.group(2)):
            before = re.compile(r"[ \t]*// learner: before Step (\w+): (.*)\n").match(text, m.end() + 1)
            if before and not kept(before.group(1)):
                line_start = text.rfind("\n", 0, close) + 1
                text = (text[:open_index + 1] + f"\n{m.group(1)}{before.group(2)}\n" + text[line_start:])
            elif before:
                text = text[:m.start()] + text[before.end():]
            else:
                text = text[:m.start()] + text[m.end() + 1:]
            continue
        indent = m.group(1)
        line_start = text.rfind("\n", 0, close) + 1
        closing_indent = text[line_start:close]
        body = (f"\n{indent}throw new UnsupportedOperationException(\"{name}: not written yet "
                f"(Step {m.group(2)})\");\n{closing_indent}")
        text = text[:open_index + 1] + body + text[close:]
        report.append(f"{path}: {name} (Step {m.group(2)})")


def stub_regions(text, path, report):
    region = re.compile(r"^([ \t]*)// learner: begin \(Step (\w+)\)[ \t]*(.*?)[ \t]*\n.*?^[ \t]*// learner: end[ \t]*\n",
                        re.M | re.S)

    def replace(m):
        if kept(m.group(2)):
            lines = m.group(0).split("\n")
            return "\n".join(lines[1:-2]) + "\n"
        report.append(f"{path}: region (Step {m.group(2)})")
        return f"{m.group(1)}// Step {m.group(2)}: {m.group(3) or 'add your own fields here.'}\n"
    return region.sub(replace, text)


def hidden_regions(text, path, report):
    region = re.compile(r"^[ \t]*// learner: hidden \(Step (\w+)\)[ \t]*\n(.*?)^[ \t]*// learner: end[ \t]*\n",
                        re.M | re.S)
    out, at = [], 0
    for m in region.finditer(text):
        before, after = text[at:m.start()], m.group(2)
        if not kept(m.group(1)):
            report.append(f"{path}: hidden region (Step {m.group(1)})")
            after = ""
            rest = text[m.end():]
            if before.endswith("\n\n") and (rest.startswith("\n") or rest.lstrip(" \t").startswith("}")):
                before = before[:-1]  # no doubled blank line where the region was
        out += [before, after]
        at = m.end()
    out.append(text[at:])
    return "".join(out)


def unused_imports(text):
    """Drops a single-type import whose class the rest of the file no longer names."""
    def keep(line):
        m = re.match(r"import ([\w.]+)\.(\w+);\s*$", line)
        if not m:
            return True
        rest = text.replace(line, "")
        return re.search(r"\b" + m.group(2) + r"\b", rest) is not None
    return "".join(line for line in text.splitlines(True) if keep(line))


def starter_lines(text, path, report):
    line = re.compile(r"^([ \t]*)\S.*?[ \t]*// starter: (.*)$", re.M)

    def replace(m):
        step = re.search(r"\(Step (\w+)\)", m.group(2))
        if step and kept(step.group(1)):
            return m.group(0)[:m.group(0).rindex("// starter:")].rstrip()
        report.append(f"{path}: line -> {m.group(2).strip()[:60]}")
        return m.group(1) + m.group(2).rstrip()
    return line.sub(replace, text)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    drop_imports = "--drop-imports" in args
    args = [a for a in args if a not in ("--check", "--drop-imports")]
    if "--through" in args:
        i = args.index("--through")
        THROUGH[0] = int(args[i + 1])
        del args[i:i + 2]
    src, dst = (os.path.abspath(a) for a in args)
    if os.path.exists(dst):
        sys.exit(f"{dst} exists: give a new folder")
    # Mutant files (such as arm-mutants.py) hold reference code: they stay on reference-solutions.
    shutil.copytree(src, dst, ignore=shutil.ignore_patterns("target", ".idea", "*.iml", "*mutants*.py"))
    report, left_out = [], set()
    for root, _, files in os.walk(dst):
        for name in files:
            if not name.endswith(".java"):
                continue
            path = os.path.join(root, name)
            rel = os.path.relpath(path, dst)
            text = open(path).read()
            first = text.split("\n", 1)[0]
            follow_up = re.match(r"\s*// learner: follow-up \(Step (\w+)\)", first)
            if follow_up:
                text = text.split("\n", 1)[1]
                if kept(follow_up.group(1)):
                    open(path, "w").write(text)
                else:
                    os.remove(path)
                    os.makedirs(os.path.join(dst, "followup"), exist_ok=True)
                    open(os.path.join(dst, "followup", name), "w").write(text)
                    report.append(f"{rel}: moved to followup/ (Step {follow_up.group(1)})")
                    continue
            new_file = re.match(r"\s*// learner: new file \(Step (\w+)\)", first)
            if new_file and kept(new_file.group(1)):
                text = text.split("\n", 1)[1]
                open(path, "w").write(text)
            elif new_file:
                os.remove(path)
                package = re.search(r"^package\s+([\w.]+);", text, re.M)
                left_out.add((package.group(1) + "." if package else "") + name[:-5])
                report.append(f"{rel}: left out ({first.strip()[3:]})")
                continue
            new = starter_lines(stub_regions(stub_methods(hidden_regions(text, rel, report), rel, report), rel, report),
                                rel, report)
            if new != text:
                open(path, "w").write(new)
    for root, _, files in os.walk(dst):
        for name in files:
            if name.endswith(".java"):
                path = os.path.join(root, name)
                text = open(path).read()
                new = "".join(line for line in text.splitlines(True)
                              if not (line.startswith("import ") and line.strip()[7:-1] in left_out))
                if drop_imports:
                    new = unused_imports(new)
                new = re.sub(r"\n{3,}", "\n\n", new)  # no doubled blank lines where code was taken out
                if new != text:
                    open(path, "w").write(new)
    for line in sorted(report):
        print(line)
    leftover = subprocess.run(["grep", "-rn", "learner:", dst, "--include=*.java"], capture_output=True, text=True).stdout
    if leftover:
        sys.exit(f"markers left in the starter:\n{leftover}")
    if check:
        run = subprocess.run(["mvn", "-q", "-o", "test-compile"], cwd=dst, capture_output=True, text=True)
        if run.returncode:
            sys.exit(f"the starter doesn't compile:\n{run.stdout[-3000:]}{run.stderr[-2000:]}")
        print("starter compiles")


if __name__ == "__main__":
    main()
