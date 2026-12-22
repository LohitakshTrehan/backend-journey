"""The Python ports of Chapter 40's tokenizer and sampler, against output saved from the JavaScript
(fixtures/chapter40.json, made by running Chapter 40's reference bpe.mjs and sampling.mjs). They're
complete, so these pass from the start."""

import json
import math
import pathlib

import pytest

import bpe
from sampling import argmax, sample, seeded_random, softmax, top_k, top_p

FIXTURE = json.loads((pathlib.Path(__file__).parent / "fixtures" / "chapter40.json").read_text(encoding="utf-8"))


def test_bpe_matches_chapter_40():
    merges = bpe.train(FIXTURE["text"], FIXTURE["vocabSize"])
    assert [list(m) for m in merges] == FIXTURE["merges"], "the same merges, in the same order"
    for probe, ids, text in zip(FIXTURE["probes"], FIXTURE["encoded"], FIXTURE["decoded"]):
        assert bpe.encode(probe, merges) == ids, probe[:40]
        assert bpe.decode(ids, merges) == text == probe
    assert "".join(bpe.split_words(FIXTURE["text"])) == FIXTURE["text"]
    small = FIXTURE["small"]
    assert [list(m) for m in bpe.train(small["text"], small["vocabSize"])] == small["merges"], (
        "training stops once no pair occurs twice")
    for text, words, ids, back in zip(FIXTURE["spaces"], FIXTURE["spaceSplits"], FIXTURE["spaceEncoded"],
                                      FIXTURE["spaceDecoded"]):
        assert bpe.split_words(text) == words, f"whitespace as JavaScript's \\s sees it: {text!r}"
        assert bpe.encode(text, merges) == ids and bpe.decode(ids, merges) == back == text
    for ids, text in zip(FIXTURE["cut"], FIXTURE["cutDecoded"]):
        assert bpe.decode(ids, merges) == text, f"bytes {ids} decode with U+FFFD as TextDecoder does"
    for vocab_size, error in zip([100, 255, 256.5], FIXTURE["vocabErrors"]):
        assert error == "RangeError"
        with pytest.raises(ValueError):
            bpe.train("abc", vocab_size)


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
    ordered = [sample(FIXTURE["ordered"], 1, 3, 0.45, random) for random in [seeded_random(5)] for _ in range(40)]
    assert ordered == FIXTURE["orderedDraws"], "top-k first, then top-p over what's left"
    fallback = FIXTURE["fallback"]
    assert sample(fallback["logits"], 1, random=lambda: 1 - 2 ** -53) == fallback["choice"], (
        "a draw past the rounded running total takes the last token with any probability")


def test_sampler_parts_match_chapter_40():
    inf = lambda xs: [-math.inf if x is None else x for x in xs]
    tied = inf(FIXTURE["tied"])
    for case in FIXTURE["topKs"]:
        assert top_k(tied, case["k"]) == inf(case["out"]), f"top_k {case['k']}: ties go to the lower index"
    for case in FIXTURE["topPs"]:
        assert top_p(tied, case["p"]) == inf(case["out"]), f"top_p {case['p']}"
    for case in FIXTURE["argmaxes"]:
        assert argmax(inf(case["logits"])) == case["out"], "argmax: the first of a tie"
    for case in FIXTURE["softmaxes"]:
        got = softmax(case["logits"], case["temperature"])
        assert all(math.isclose(a, b, rel_tol=1e-12) for a, b in zip(got, case["probs"])), (
            "softmax subtracts the largest logit first, so exp never overflows")
    edges = FIXTURE["edges"]
    assert top_p([0.0, 0.0], 0.5) == inf(edges["tieTopP"]), (
        "top_p stops as soon as the running total reaches p (>=), not only once it passes it")
    assert top_p(edges["zeroLogits"], edges["zeroP"]) == inf(edges["zeroTopP"]), (
        "top_p stops at a token of probability 0, even when rounding leaves the total just under p")
    assert sample([0.0, 0.0], random=lambda: 0.5) == edges["drawAtTotal"], (
        "sample returns the first token whose running total passes the draw (r < total)")

