"""Chapter 53's experiments on this book's text. Complete: run them once your tests pass.

    uv run python experiments.py data       # the corpus: documents, characters and tokens
    uv run python experiments.py attention  # your NumPy attention against PyTorch's, timed
    uv run python experiments.py chars      # the model on characters: losses as it trains, and a sample
    uv run python experiments.py bpe        # the same model on Chapter 40's BPE, 1,024 tokens
    uv run python experiments.py cache      # generation with and without the KV cache
    uv run python experiments.py positions  # learned, sinusoidal and no position vectors
    uv run python experiments.py sampling   # the character model's text at several temperatures
    uv run python experiments.py all

chars and bpe train for STEPS steps (default 5,000) on DEVICE (default: the fastest here), and save
their models in checkpoints/, which cache and sampling load. A checkpoint's name holds STEPS and a hash
of the corpus, so after the book changes they train a new model. Each experiment prints Markdown
tables: copy them into notes/ch53.md.
"""

import functools
import hashlib
import math
import os
import pathlib
import statistics
import sys
import time

import numpy as np
import torch
import torch.nn.functional as F

from attention import attention, causal_mask
from data import BPETokenizer, CharTokenizer, read_book, split_documents
from model import TinyGPT, generate
from train import Config, estimate_loss, train

STEPS = int(os.environ.get("STEPS", "5000"))
DEVICE = os.environ.get("DEVICE") or ("cuda" if torch.cuda.is_available() else
                                      "mps" if torch.backends.mps.is_available() else "cpu")
CHECKPOINTS = pathlib.Path(__file__).resolve().parent / "checkpoints"
SHAPE = dict(block_size=128, n_layer=4, n_head=4, n_embd=128)


def table(header, rows):
    print("| " + " | ".join(header) + " |")
    print("| " + " | ".join("---" for _ in header) + " |")
    for row in rows:
        print("| " + " | ".join(str(c) for c in row) + " |")
    print()


@functools.cache
def corpus(kind):
    train_text, val_text = split_documents(read_book())
    tok = CharTokenizer(train_text) if kind == "chars" else BPETokenizer(train_text, 1024)
    return tok, np.array(tok.encode(train_text)), np.array(tok.encode(val_text)), train_text, val_text


def data():
    docs = read_book()
    train_text, val_text = split_documents(docs)
    chars = CharTokenizer(train_text)
    began = time.perf_counter()
    bpe = BPETokenizer(train_text, 1024)
    seconds = time.perf_counter() - began
    unseen = sum(1 for c in val_text if c not in chars.index)
    rows = []
    for name, text in [("Training", train_text), ("Validation", val_text)]:
        n_bpe = len(bpe.encode(text))
        rows.append([name, f"{len(text):,}", f"{len(text.encode('utf-8')):,}", f"{n_bpe:,}", f"{len(text) / n_bpe:.2f}"])
    print(f"{len(docs)} documents; validation holds {sum(1 for p, _ in docs if pathlib.Path(p).name.startswith(('04-', '12-', '21-', '33-', '44-', '50-')))}: "
          f"{', '.join(p for p, _ in docs if pathlib.Path(p).name.startswith(('04-', '12-', '21-', '33-', '44-', '50-')))}\n")
    table(["Split", "Characters", "Bytes", "BPE tokens", "Characters per token"], rows)
    print(f"{chars.vocab_size} distinct characters in training (with id 0 for any other); {unseen} validation "
          f"characters are new. BPE: {bpe.vocab_size} tokens, {len(bpe.merges)} merges, trained in {seconds:.0f} s "
          f"(0 if the merges were saved in data/).\n")
    print("The longest BPE tokens: " + ", ".join(repr(t.decode('utf-8', 'replace'))
                                                for t in sorted(bpe.vocab, key=len, reverse=True)[:12]) + "\n")


def timed(fn, repeat=20):
    times = []
    for _ in range(repeat):
        began = time.perf_counter()
        fn()
        times.append(time.perf_counter() - began)
    return statistics.median(times)


def attention_speed():
    rng = np.random.default_rng(0)
    rows = []
    threads = torch.get_num_threads()
    torch.set_num_threads(1)  # one thread, as a learner's first comparison; the chapter quotes four threads too
    for T in (128, 512):
        q, k, v = (rng.standard_normal((32, 4, T, 32)).astype(np.float32) for _ in range(3))
        ours = timed(lambda: attention(q, k, v, causal_mask(T)), 5)
        qt, kt, vt = (torch.tensor(a) for a in (q, k, v))
        theirs = timed(lambda: F.scaled_dot_product_attention(qt, kt, vt, is_causal=True), 5)
        diff = np.abs(attention(q, k, v, causal_mask(T))[0] - F.scaled_dot_product_attention(qt, kt, vt, is_causal=True).numpy()).max()
        rows.append([T, f"{ours * 1000:.1f}", f"{theirs * 1000:.1f}", f"{diff:.1e}"])
    torch.set_num_threads(threads)
    print("32 sequences, 4 heads of 32 dimensions, float32, PyTorch on 1 thread\n")
    table(["Positions", "NumPy, ms", "PyTorch, ms", "Largest difference"], rows)


def count(model):
    return sum(p.numel() for p in model.parameters())


def run(kind, steps=None, **shape):
    tok, train_ids, val_ids, _, val_text = corpus(kind)
    torch.manual_seed(0)
    model = TinyGPT(tok.vocab_size, dropout=0.1, **{**SHAPE, **shape})
    config = Config(steps=steps or STEPS)
    print(f"## {kind}: {count(model):,} weights, vocabulary {tok.vocab_size}, {config.steps} steps on {DEVICE}\n")
    history = train(model, train_ids, val_ids, config, device=DEVICE, log=lambda line: print(line, file=sys.stderr))
    per_char = len(val_ids) / len(val_text)
    table(["Step", "Rate", "Training loss", "Validation loss", "Validation bits per character", "Minutes"],
          [[h["step"], f"{h['lr']:.5f}", f"{h['train_loss']:.3f}", f"{h['val_loss']:.3f}",
            f"{h['val_loss'] * per_char / math.log(2):.3f}", f"{h['seconds'] / 60:.1f}"] for h in history])
    return model, tok, history


def checkpoint(kind):
    """The file for a model of this kind trained for STEPS steps on today's corpus. Its name holds a
    hash of the training token ids, so after the book changes (a new chapter, a new character) or with
    another STEPS, cache and sampling train a new model instead of loading one that no longer fits."""
    _, train_ids, *_ = corpus(kind)
    digest = hashlib.sha256(np.ascontiguousarray(train_ids, dtype=np.int64).tobytes()).hexdigest()[:12]
    return CHECKPOINTS / f"{kind}-{STEPS}-steps-{digest}.pt"


def save(name, model, tok):
    CHECKPOINTS.mkdir(exist_ok=True)
    torch.save(model.state_dict(), checkpoint(name))


def load(kind):
    tok, *_ = corpus(kind)
    model = TinyGPT(tok.vocab_size, dropout=0.1, **SHAPE).to(DEVICE)
    path = checkpoint(kind)
    if not path.exists():
        model, tok, _ = run(kind)
        save(kind, model, tok)
    model.load_state_dict(torch.load(path, map_location=DEVICE, weights_only=True))
    return model.eval(), tok


def sample_text(model, tok, prompt, n, **settings):
    ids = generate(model, tok.encode(prompt), n, **settings)
    return tok.decode(ids)


def chars():
    model, tok, _ = run("chars")
    save("chars", model, tok)
    print("Greedy, from \"## In production\\n\\n\":\n\n````text\n" + sample_text(model, tok, "## In production\n\n", 300, temperature=0) + "\n````\n")


def bpe_run():
    model, tok, _ = run("bpe")
    save("bpe", model, tok)
    print("At temperature 0.8, from \"## In production\\n\\n\":\n\n````text\n" +
          sample_text(model, tok, "## In production\n\n", 100, temperature=0.8, seed=1) + "\n````\n")


def cache():
    model, tok = load("chars")
    prompt = tok.encode("The ")
    rows = []
    for new in (124, 500):
        out = {}
        for use_cache in (False, True):
            ids = []
            seconds = timed(lambda: ids.append(generate(model, prompt, new, temperature=0, use_cache=use_cache)), 3)
            out[use_cache] = (seconds, ids[-1])
        same = out[True][1] == out[False][1]
        rows.append([new, len(prompt) + new, f"{out[False][0]:.2f}", f"{out[True][0]:.2f}",
                     f"{out[False][0] / out[True][0]:.1f}", "yes" if same else "no"])
    print(f"Greedy generation from \"The \" with the character model, on {DEVICE}, {torch.get_num_threads()} threads\n")
    table(["New tokens", "Final length", "Seconds without the cache", "Seconds with it", "Speedup", "Same tokens"], rows)
    cfg = SHAPE
    per_token = 2 * cfg["n_layer"] * cfg["n_embd"] * 4
    print(f"The cache holds 2 (keys and values) × {cfg['n_layer']} layers × {cfg['n_embd']} numbers × 4 bytes = "
          f"{per_token:,} bytes per token: {per_token * cfg['block_size'] / 1024:.0f} KiB for a full context of "
          f"{cfg['block_size']}.\n")


def positions():
    rows = []
    steps = min(STEPS, 2000)
    for kind in ("learned", "sinusoidal", "none"):
        _, _, history = run("chars", steps=steps, positions=kind)
        rows.append([kind, f"{history[-1]['train_loss']:.3f}", f"{history[-1]['val_loss']:.3f}"])
    table(["Position vectors", f"Training loss after {steps:,} steps", "Validation loss"], rows)


def sampling():
    model, tok = load("chars")
    prompt = "## In production\n\n"
    for label, settings in [("temperature 0 (greedy)", dict(temperature=0)),
                            ("temperature 0.7", dict(temperature=0.7, seed=1)),
                            ("temperature 1.0", dict(temperature=1.0, seed=1)),
                            ("temperature 1.5", dict(temperature=1.5, seed=1)),
                            ("temperature 1.0, top-p 0.9", dict(temperature=1.0, top_p=0.9, seed=1))]:
        print(f"**{label}:**\n\n````text\n{sample_text(model, tok, prompt, 200, **settings)}\n````\n")


EXPERIMENTS = {"data": data, "attention": attention_speed, "chars": chars, "bpe": bpe_run, "cache": cache,
               "positions": positions, "sampling": sampling}

if __name__ == "__main__":
    names = sys.argv[1:] or ["all"]
    if names == ["all"]:
        names = list(EXPERIMENTS)
    for name in names:
        if name not in EXPERIMENTS:
            sys.exit(f"unknown experiment {name}: choose from {', '.join(EXPERIMENTS)} or all")
        print(f"# {name}\n")
        EXPERIMENTS[name]()
