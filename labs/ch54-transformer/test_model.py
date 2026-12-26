import math

import pytest
import torch
import torch.nn.functional as F

import model as model_module
from attention import sinusoidal_positions
from model import Block, CausalSelfAttention, KVCache, TinyGPT


def test_block_adds_to_its_input():
    torch.manual_seed(0)
    block = Block(16, 4)
    x = torch.randn(2, 5, 16)
    with torch.no_grad():
        block.attn.proj.weight.zero_()
        block.attn.proj.bias.zero_()
        block.mlp.proj.weight.zero_()
        block.mlp.proj.bias.zero_()
    assert torch.equal(block(x), x), (
        "with both parts' output layers at 0, a pre-norm block returns its input unchanged: "
        "x + attn(ln1(x)), then + mlp(ln2(x)); no norm after the additions")
    torch.manual_seed(0)
    fresh = Block(16, 4)
    assert not torch.allclose(fresh(x), x)
    with torch.no_grad():
        mid = x + fresh.attn(fresh.ln1(x))
        expected = mid + fresh.mlp(fresh.ln2(mid))
    assert torch.allclose(fresh(x), expected, atol=1e-6), (
        "x + attn(ln1(x)), then that + mlp(ln2(that)): each part normalizes its own input")


def test_attention_layer_matches_numpy_reference():
    torch.manual_seed(1)
    attn = CausalSelfAttention(12, 3).double()
    x = torch.randn(2, 6, 12, dtype=torch.float64)
    with torch.no_grad():
        q, k, v = attn.qkv(x).split(12, dim=2)
        heads = lambda t: t.view(2, 6, 3, 4).transpose(1, 2)
        scores = heads(q) @ heads(k).transpose(-1, -2) / 2.0
        scores = scores.masked_fill(torch.ones(6, 6, dtype=torch.bool).triu(1), -math.inf)
        y = (scores.softmax(-1) @ heads(v)).transpose(1, 2).reshape(2, 6, 12)
        assert torch.allclose(attn(x), attn.proj(y), atol=1e-12)


def test_the_model():
    big = TinyGPT(vocab_size=100, block_size=128, n_layer=4, n_head=4, n_embd=128)
    assert sum(p.numel() for p in big.parameters()) == 822_528
    assert big.head.weight is big.tok.weight, "the output layer shares the embeddings' weights"
    assert sum(p.numel() for p in TinyGPT(100, positions="sinusoidal").parameters()) == 822_528 - 128 * 128
    with pytest.raises(ValueError):
        TinyGPT(100, positions="rotary")
    table = TinyGPT(100, positions="sinusoidal").pos_table
    assert torch.allclose(table, torch.tensor(sinusoidal_positions(128, 128), dtype=torch.float32) / math.sqrt(128)), (
        "the sinusoidal table is divided by sqrt(n_embd), so it doesn't drown the token embeddings")
    torch.manual_seed(2)
    model = TinyGPT(vocab_size=30, block_size=16, n_layer=2, n_head=2, n_embd=16).eval()
    idx = torch.randint(0, 30, (1, 10))
    changed = idx.clone()
    changed[0, 6:] = (changed[0, 6:] + 1) % 30
    with torch.no_grad():
        a, _ = model(idx)
        b, _ = model(changed)
    assert torch.allclose(a[0, :6], b[0, :6], atol=1e-6), "logits at positions 0 to 5 can't see tokens 6 to 9"
    assert not torch.allclose(a[0, 6:], b[0, 6:])
    for positions in ("learned", "sinusoidal", "none"):
        torch.manual_seed(2)
        model = TinyGPT(vocab_size=30, block_size=16, n_layer=2, n_head=2, n_embd=16, positions=positions).eval()
        with torch.no_grad():
            h = model.tok(idx)
            vectors = model.position_vectors(0, 10, idx.device)
            h = h if vectors is None else h + vectors
            for block in model.blocks:
                h = block(h)
            assert torch.allclose(model(idx)[0], model.head(model.ln_f(h)), atol=1e-6), (
                f"{positions}: token embeddings plus position vectors (when not None), the blocks, the final "
                "layer norm, then the output layer")
        with pytest.raises(ValueError):
            model(torch.zeros(1, 17, dtype=torch.long))
    for positions in ("learned", "sinusoidal"):
        # the meta device stands in for the Mac's GPU: a mask made on the CPU fails here, as it would on MPS
        remote = TinyGPT(40, block_size=24, n_layer=2, n_head=2, n_embd=16, positions=positions).to("meta").eval()
        cache = KVCache(remote.n_layer)
        with torch.no_grad():
            remote(torch.zeros(1, 5, dtype=torch.long, device="meta"), cache=cache)
            remote(torch.zeros(1, 1, dtype=torch.long, device="meta"), cache=cache)
        assert cache.length == 6, "make the cache's mask on x's device (device=x.device), not the CPU"


def test_dropout_where_it_belongs(monkeypatch):
    torch.manual_seed(5)
    model = TinyGPT(vocab_size=30, block_size=16, n_layer=2, n_head=2, n_embd=16, dropout=0.3)
    idx = torch.randint(0, 30, (2, 9))
    calls = {name: [] for name, m in model.named_modules() if isinstance(m, torch.nn.Dropout)}
    for name, m in model.named_modules():
        if isinstance(m, torch.nn.Dropout):
            m.register_forward_hook(lambda mod, inputs, out, name=name: calls[name].append(inputs[0].detach()))
    rates = []
    real_sdpa = F.scaled_dot_product_attention

    def recording(*args, **kwargs):
        # scaled_dot_product_attention(query, key, value, attn_mask, dropout_p, is_causal, ...)
        rates.append(kwargs["dropout_p"] if "dropout_p" in kwargs else args[4] if len(args) > 4 else 0.0)
        return real_sdpa(*args, **kwargs)

    monkeypatch.setattr(model_module.F, "scaled_dot_product_attention", recording)
    model.train()
    model(idx)
    assert rates == [0.3, 0.3], "in training, attention drops weights with dropout_p=dropout"
    assert all(len(seen) == 1 for seen in calls.values()), (
        f"each dropout runs once a pass: after the embeddings, attention's proj and the MLP; got {[len(v) for v in calls.values()]}")
    with torch.no_grad():
        embedded = model.tok(idx) + model.pos(torch.arange(9))
    assert torch.allclose(calls["drop"][0], embedded), "dropout comes after the position vectors are added"
    projected = []
    hook = model.blocks[0].attn.proj.register_forward_hook(lambda mod, inputs, out: projected.append(out.detach()))
    calls["blocks.0.attn.drop"].clear()
    model(idx)
    hook.remove()
    assert torch.equal(calls["blocks.0.attn.drop"][0], projected[0]), "attention's dropout takes self.proj's output"
    rates.clear()
    model.eval()
    model(idx)
    assert rates == [0.0, 0.0], "in evaluation mode, dropout_p is 0"
    cache = KVCache(model.n_layer)
    model(idx[:, :5], cache=cache)
    model(idx[:, 5:6], cache=cache)
    assert rates == [0.0] * 6, "in evaluation mode, dropout_p is 0 with a cache too"


def test_the_first_loss_is_a_uniform_guess():
    torch.manual_seed(3)
    model = TinyGPT(vocab_size=200, block_size=32, n_layer=2, n_head=2, n_embd=32)
    idx = torch.randint(0, 200, (8, 32))
    targets = torch.roll(idx, -1, 1)
    logits, loss = model(idx, targets=targets)
    assert logits.shape == (8, 32, 200)
    assert torch.allclose(loss, F.cross_entropy(logits.reshape(-1, 200), targets.reshape(-1))), (
        "the mean cross-entropy of every position's logits against its own target: targets come shifted already")
    assert abs(loss.item() - math.log(200)) < 0.1, (
        f"a fresh model should be close to a uniform guess, ln(200) = {math.log(200):.3f}; got {loss.item():.3f}")
    _, none = model(idx)
    assert none is None
