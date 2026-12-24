#!/usr/bin/env python3
"""Check that every gold phrase of Chapter 44's evaluation set is still in the book.

Usage: python3 tools/check_gold.py

The set names each gold passage by its file and a phrase from it (starters/ch44/evals/dataset.jsonl), so an
edit to any chapter can break it. Run this after changing a chapter's text, and give a lost phrase its new
wording there and in the reference app's copy. Exits 1 when a phrase is missing.
"""
import json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
bad = total = 0
for line in (ROOT / 'starters/ch44/evals/dataset.jsonl').read_text().splitlines():
    item = json.loads(line) if line.strip() else {}
    for gold in item.get('gold', []):
        total += 1
        if gold['contains'] not in (ROOT / gold['source']).read_text():
            bad += 1
            print(f"{item['id']}: {gold['source']} no longer contains \"{gold['contains']}\"")
print(f'{total} gold phrases, {bad} missing')
sys.exit(1 if bad else 0)
