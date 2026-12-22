import math

import pytest
import torch

from model import Block, CausalSelfAttention, TinyGPT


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
    with torch.no_grad():
        h = model.tok(idx) + model.pos(torch.arange(10))
        for block in model.blocks:
            h = block(h)
        assert torch.allclose(a, model.head(model.ln_f(h)), atol=1e-6), (
            "token embeddings plus position vectors, the blocks, the final layer norm, then the output layer")
    with pytest.raises(ValueError):
        model(torch.zeros(1, 17, dtype=torch.long))


def test_the_first_loss_is_a_uniform_guess():
    torch.manual_seed(3)
    model = TinyGPT(vocab_size=200, block_size=32, n_layer=2, n_head=2, n_embd=32)
    idx = torch.randint(0, 200, (8, 32))
    logits, loss = model(idx, targets=torch.roll(idx, -1, 1))
    assert logits.shape == (8, 32, 200)
    assert abs(loss.item() - math.log(200)) < 0.1, (
        f"a fresh model should be close to a uniform guess, ln(200) = {math.log(200):.3f}; got {loss.item():.3f}")
    _, none = model(idx)
    assert none is None
