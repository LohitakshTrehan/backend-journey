import numpy as np
import pytest
import torch
import torch.nn.functional as F

from attention import (attention, causal_mask, merge_heads, multi_head_attention, sinusoidal_positions,
                       split_heads)


def test_causal_mask():
    m = causal_mask(4)
    assert m.shape == (4, 4) and m.dtype == bool
    assert m.tolist() == [[True, False, False, False],
                          [True, True, False, False],
                          [True, True, True, False],
                          [True, True, True, True]], "True where position i may look at j: j <= i"


def test_attention_matches_pytorch():
    rng = np.random.default_rng(0)
    for shape in [(5, 8), (2, 7, 4), (2, 3, 6, 16)]:
        q, k, v = (rng.standard_normal(shape) for _ in range(3))
        T = shape[-2]
        for mask, causal in [(None, False), (causal_mask(T), True)]:
            out, weights = attention(q, k, v, mask)
            ref = F.scaled_dot_product_attention(*(torch.tensor(a) for a in (q, k, v)), is_causal=causal)
            assert np.allclose(out, ref.numpy(), atol=1e-12), f"shape {shape}, causal {causal}"
            assert weights.shape == shape[:-1] + (T,)
            assert np.allclose(weights.sum(-1), 1), "each row of weights sums to 1"
            if causal:
                assert np.all(np.triu(weights, 1) == 0), "no weight on later positions"
    q, k = rng.standard_normal((2, 5, 8)), rng.standard_normal((2, 5, 8))
    v = rng.standard_normal((2, 5, 3))  # values may be narrower than queries and keys
    out, _ = attention(q, k, v, causal_mask(5))
    ref = F.scaled_dot_product_attention(*(torch.tensor(a) for a in (q, k, v)), is_causal=True)
    assert np.allclose(out, ref.numpy(), atol=1e-12), "divide by the square root of the queries' and keys' size"


def test_attention_is_causal_and_stable():
    rng = np.random.default_rng(1)
    q, k, v = (rng.standard_normal((6, 4)) for _ in range(3))
    out, _ = attention(q, k, v, causal_mask(6))
    k2, v2 = k.copy(), v.copy()
    k2[4:] += 100
    v2[4:] -= 100
    out2, _ = attention(q, k2, v2, causal_mask(6))
    assert np.allclose(out[:4], out2[:4]), "changing positions 4 and 5 changes nothing before them"
    assert not np.allclose(out[4:], out2[4:])
    big, weights = attention(q * 1e4, k, v, causal_mask(6))
    assert np.isfinite(big).all() and np.isfinite(weights).all(), "huge scores don't overflow: subtract the max"
    assert np.all(np.triu(weights, 1) == 0), "even next to huge scores, a masked position gets weight exactly 0"
    q32, k32, v32 = (a.astype(np.float32) for a in (q, k, v))
    out32, weights32 = attention(q32, k32, v32, causal_mask(6))
    assert out32.dtype == weights32.dtype == np.float32, (
        f"float32 in, float32 out, got {out32.dtype}: divide by math.sqrt(d), a Python float; np.sqrt(d) is a "
        "float64 NumPy number, and NumPy 2 turns a float32 array divided by it into float64")


def test_split_and_merge_heads():
    x = np.arange(2 * 3 * 8).reshape(2, 3, 8)
    h = split_heads(x, 4)
    assert h.shape == (2, 4, 3, 2)
    assert h[1, 2, 0].tolist() == [x[1, 0, 4], x[1, 0, 5]], "head 2 of position 0 holds features 4 and 5"
    assert np.array_equal(merge_heads(h), x)
    with pytest.raises(ValueError):
        split_heads(x, 3)


def test_multi_head_matches_pytorch():
    rng = np.random.default_rng(2)
    C, H = 12, 3
    for shape in [(7, C), (2, 5, C)]:
        x = rng.standard_normal(shape)
        w_qkv, w_out = rng.standard_normal((C, 3 * C)) * 0.3, rng.standard_normal((C, C)) * 0.3
        mha = torch.nn.MultiheadAttention(C, H, bias=False, batch_first=True, dtype=torch.float64)
        with torch.no_grad():
            mha.in_proj_weight.copy_(torch.tensor(w_qkv.T))
            mha.out_proj.weight.copy_(torch.tensor(w_out.T))
        xt = torch.tensor(x if x.ndim == 3 else x[None])
        T = shape[-2]
        for causal in (True, False):
            blocked = torch.ones(T, T, dtype=torch.bool).triu(1) if causal else None  # True = may NOT look
            ref, _ = mha(xt, xt, xt, attn_mask=blocked, need_weights=False)
            ref = ref.detach().numpy().reshape(shape)
            got = multi_head_attention(x, w_qkv, w_out, H, causal=causal)
            assert np.allclose(got, ref, atol=1e-10), f"shape {shape}, causal {causal}"


def test_sinusoidal_positions():
    pe = sinusoidal_positions(50, 16)
    assert pe.shape == (50, 16)
    assert np.allclose(pe[0, 0::2], 0) and np.allclose(pe[0, 1::2], 1), "position 0: sin 0 and cos 0"
    assert np.isclose(pe[3, 0], np.sin(3)) and np.isclose(pe[3, 1], np.cos(3)), "the fastest pair turns one radian per position"
    assert np.isclose(pe[7, 6], np.sin(7 / 10000 ** (6 / 16)))
    assert np.isclose(pe[7, 7], np.cos(7 / 10000 ** (6 / 16)))
    with pytest.raises(ValueError):
        sinusoidal_positions(4, 5)
