"""The Python ports of Chapter 40's tokenizer and sampler, against output saved from the JavaScript
(fixtures/chapter40.json, made by running Chapter 40's reference bpe.mjs and sampling.mjs). They're
complete, so these pass from the start."""

import json
import pathlib

import bpe
from sampling import sample, seeded_random

FIXTURE = json.loads((pathlib.Path(__file__).parent / "fixtures" / "chapter40.json").read_text(encoding="utf-8"))


def test_bpe_matches_chapter_40():
    merges = bpe.train(FIXTURE["text"], FIXTURE["vocabSize"])
    assert [list(m) for m in merges] == FIXTURE["merges"], "the same merges, in the same order"
    for probe, ids, text in zip(FIXTURE["probes"], FIXTURE["encoded"], FIXTURE["decoded"]):
        assert bpe.encode(probe, merges) == ids, probe[:40]
        assert bpe.decode(ids, merges) == text == probe
    assert "".join(bpe.split_words(FIXTURE["text"])) == FIXTURE["text"]


def test_sampler_matches_chapter_40():
    for seed, numbers in FIXTURE["randoms"].items():
        r = seeded_random(int(seed))
        assert [r() for _ in numbers] == numbers, f"mulberry32 with seed {seed}"
    names = {"temperature": "temperature", "topK": "k", "topP": "p"}
    for case in FIXTURE["draws"]:
        settings = {names[k]: v for k, v in case["settings"].items()}
        random = seeded_random(123)
        got = [sample(FIXTURE["logits"], random=random, **settings) for _ in case["choices"]]
        assert got == case["choices"], f"settings {case['settings']}"
