import pytest
import torch

from model import KVCache, TinyGPT, generate
from sampling import sample, seeded_random


def small_model(seed=0, positions="learned"):
    torch.manual_seed(seed)
    # float64, so the cached and uncached paths can't differ by rounding near a tie
    return TinyGPT(vocab_size=40, block_size=24, n_layer=2, n_head=2, n_embd=16, positions=positions).double().eval()


def test_the_cache_holds_every_position():
    model = small_model()
    cache = KVCache(model.n_layer)
    with torch.no_grad():
        full, _ = model(torch.arange(1, 9)[None])
        first, _ = model(torch.arange(1, 6)[None], cache=cache)
        assert cache.length == 5 and cache.layers[1]["k"].shape == (1, 2, 5, 8)
        steps = [model(torch.tensor([[t]]), cache=cache)[0] for t in (6, 7, 8)]
    assert cache.length == 8
    assert torch.allclose(first[0], full[0, :5], atol=1e-10)
    for i, logits in enumerate(steps):
        assert torch.allclose(logits[0, -1], full[0, 5 + i], atol=1e-10), (
            f"token {5 + i} fed alone with the cache: its logits must equal the full pass's at position {5 + i}")
    chunked = KVCache(model.n_layer)
    with torch.no_grad():
        model(torch.arange(1, 4)[None], cache=chunked)
        rest, _ = model(torch.arange(4, 9)[None], cache=chunked)
    assert torch.allclose(rest[0], full[0, 3:], atol=1e-10), (
        "tokens 3 to 7 fed together after a cache of 3: the new keys go after the cached ones, under the causal mask")
    filled = KVCache(model.n_layer)
    with torch.no_grad():
        model(torch.arange(24)[None] % 40, cache=filled)
        with pytest.raises(ValueError):
            model(torch.tensor([[1]]), cache=filled)  # position 24 is past the block size of 24


def test_cached_generation_matches_uncached():
    for positions in ("learned", "sinusoidal"):
        model = small_model(1, positions)
        for prompt, settings in [([1, 2, 3], {"temperature": 0}),
                                 ([5], {"temperature": 1.0, "seed": 7}),
                                 ([4, 4, 9, 2], {"temperature": 0.8, "top_k": 5, "seed": 3})]:
            fast = generate(model, prompt, 40, use_cache=True, **settings)
            slow = generate(model, prompt, 40, use_cache=False, **settings)
            assert len(fast) == len(prompt) + 40 and fast[:len(prompt)] == prompt
            assert fast == slow, (
                f"{positions} positions, {settings}: the cache must not change a single token, "
                "even after the sequence passes the block size of 24")
    assert generate(model, [1, 2], 30, temperature=1.0, seed=9) != generate(model, [1, 2], 30, temperature=1.0, seed=10)


def by_hand(model, prompt, n, temperature, top_k, top_p, seed):
    ids, random = list(prompt), seeded_random(seed)
    with torch.no_grad():
        for _ in range(n):
            logits, _ = model(torch.tensor([ids[-model.block_size:]]))
            ids.append(sample(logits[0, -1].tolist(), temperature, top_k, top_p, random))
    return ids


def test_generate_samples_with_its_settings():
    for positions in ("learned", "sinusoidal"):
        model = small_model(4, positions)
        with torch.no_grad():
            model.ln_f.weight.mul_(25)  # sharper predictions, so the temperature and top-p change the draws
        for settings in [dict(temperature=0.8, top_k=5, top_p=0.9, seed=3), dict(temperature=1.3, top_k=0, top_p=0.8, seed=8),
                         dict(temperature=0, top_k=0, top_p=1.0, seed=0)]:
            want = by_hand(model, [7, 3], 45, **settings)
            for use_cache in (True, False):
                assert generate(model, [7, 3], 45, use_cache=use_cache, **settings) == want, (
                    f"{positions}, {settings}, cache {use_cache}: each step samples the last position's logits with "
                    "sampling.sample and these settings, from one seeded_random(seed)")
    flat = small_model(5)
    with torch.no_grad():
        flat.tok.weight.zero_()  # every logit 0: a tie between all 40 tokens
    assert generate(flat, [7, 3], 10, temperature=0)[2:] == [0] * 10, "temperature 0 is argmax: the first of a tie, no draw"


def test_generate_uses_the_cache_and_evaluation_mode(on_gpu):
    model = small_model(2)
    lengths = []
    real = model.forward

    def recording(idx, targets=None, cache=None):
        lengths.append(idx.shape[1])
        return real(idx, targets, cache)

    model.forward = recording
    generate(model, [1, 2, 3], 6, temperature=0)
    assert lengths == [3, 1, 1, 1, 1, 1], f"with the cache, one pass over the prompt, then one token a step; got {lengths}"
    lengths.clear()
    generate(model, [1, 2, 3], 3, temperature=0, use_cache=False)
    assert lengths == [3, 4, 5], "without it, the whole sequence every step"
    lengths.clear()
    generate(model, list(range(1, 23)), 5, temperature=0)
    assert lengths == [22, 1, 1, 24, 24], (
        f"past the block size of 24, every step is a full pass over the last 24 tokens; got {lengths}")
    model.forward = real
    torch.manual_seed(3)
    noisy = TinyGPT(vocab_size=40, block_size=24, n_layer=2, n_head=2, n_embd=16, dropout=0.5).double().train()
    assert generate(noisy, [1, 2], 12, temperature=0) == generate(noisy, [1, 2], 12, temperature=0), (
        "generate in evaluation mode: dropout off, so greedy decoding is repeatable")
    assert noisy.training, "generate puts the model back in the mode it was in, as estimate_loss does"
    noisy.eval()
    generate(noisy, [1, 2], 2, temperature=0)
    assert not noisy.training, "a model in evaluation mode stays in it"
    assert generate(noisy, [1, 2], 0) == [1, 2], "no new tokens: the prompt alone"
    long = [t % 40 for t in range(3, 33)]
    for use_cache in (True, False):
        assert generate(noisy, long, 3, temperature=0, use_cache=use_cache) == by_hand(noisy, long, 3, 0, 0, 1.0, 0), (
            "a prompt of 30 tokens in a window of 24: the model reads its last 24")
        remote = on_gpu(vocab_size=40, block_size=24, n_layer=2, n_head=2, n_embd=16).to("meta")
        assert generate(remote, [1, 2, 3], 3, temperature=0, use_cache=use_cache) == [1, 2, 3, 0, 0, 0]
