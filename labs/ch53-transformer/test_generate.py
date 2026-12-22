import torch

from model import KVCache, TinyGPT, generate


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


def test_generate_uses_the_cache_and_evaluation_mode():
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
    model.forward = real
    torch.manual_seed(3)
    noisy = TinyGPT(vocab_size=40, block_size=24, n_layer=2, n_head=2, n_embd=16, dropout=0.5).double().train()
    assert generate(noisy, [1, 2], 12, temperature=0) == generate(noisy, [1, 2], 12, temperature=0), (
        "generate in evaluation mode: dropout off, so greedy decoding is repeatable")
