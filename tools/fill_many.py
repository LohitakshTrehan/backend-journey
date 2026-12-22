#!/usr/bin/env python3
"""Print one Claude Docs update that fills several pending blocks at once.

Usage: python3 tools/fill_many.py RENDERED.md SPEC [SPEC ...]

Each SPEC is GROUP=PENDING_ID, or GROUP=PENDING_ID=WIDGET_ID=CAPTION for a group holding a
`@@DIAGRAM ...@@` line. It runs tools/fill_payload.py for each and joins their ops, so a chapter's
sections go in with fewer calls. Keep each update under 64 ops and a reasonable size: two or three
groups a call worked in batch 10.
"""
import json
import pathlib
import subprocess
import sys

here = pathlib.Path(__file__).resolve().parent
rendered, *specs = sys.argv[1:]
ops = []
for spec in specs:
    parts = spec.split("=", 3)
    cmd = [sys.executable, str(here / "fill_payload.py"), rendered, parts[0], parts[1]]
    if len(parts) == 4:
        cmd += ["--diagram", parts[2], parts[3]]
    ops += json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)["ops"]
print(json.dumps({"ops": ops}, ensure_ascii=False))
