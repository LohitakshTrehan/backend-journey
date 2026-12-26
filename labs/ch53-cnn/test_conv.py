import numpy as np
import pytest
import torch

from conv import col2im, conv2d, conv2d_backward, conv2d_loops, im2col, out_size

# (N, C, H, W, F, kh, kw, stride, padding): overlapping patches, strides, padding, kernels that
# aren't square on images that aren't square, and a 1-by-1 kernel.
CONFIGS = [
    (2, 3, 7, 6, 4, 3, 3, 1, 1),
    (2, 2, 9, 8, 3, 3, 2, 2, 0),
    (1, 3, 8, 7, 2, 5, 5, 2, 2),
    (3, 2, 6, 5, 5, 1, 1, 3, 1),
    (2, 1, 5, 9, 2, 2, 4, 1, 0),
    (2, 2, 6, 6, 3, 3, 2, 1, 1),  # a square image, a kernel that isn't
]


def test_out_size():
    assert out_size(32, 3, 1, 1) == 32, "a 3-by-3 kernel with padding 1 keeps the size"
    assert out_size(32, 3, 2, 1) == 16
    assert out_size(7, 3, 2, 0) == 3
    assert out_size(5, 2) == 4
    assert out_size(4, 5, 1, 1) == 2
    assert out_size(3, 3) == 1, "a kernel exactly the input's size fits once: one output position"
    with pytest.raises(ValueError):
        out_size(2, 5)
    with pytest.raises(ValueError):
        out_size(2, 3)  # (2 - 3) // 1 + 1 = 0 positions: no room for even one
    try:
        got = out_size(2, 3, stride=2)
    except ValueError:
        got = None
    assert got is None, (
        f"a kernel of 3 doesn't fit an input of 2 at any stride, so raise ValueError: got {got}. Round down with //: "
        "-1 // 2 is -1, where int(-1 / 2) is 0")


def test_im2col_layout():
    for stride, padding in [(1, 1), (2, 0), (2, 2)]:
        x = np.arange(2 * 2 * 4 * 5, dtype=np.float64).reshape(2, 2, 4, 5) + 1
        kh, kw = 3, 2
        cols = im2col(x, kh, kw, stride, padding)
        oh, ow = out_size(4, kh, stride, padding), out_size(5, kw, stride, padding)
        assert cols.shape == (2 * oh * ow, 2 * kh * kw), f"stride {stride}, padding {padding}"
        xp = np.pad(x, ((0, 0), (0, 0), (padding, padding), (padding, padding)))
        for n in range(2):
            for r in range(oh):
                for c in range(ow):
                    row = cols[n * oh * ow + r * ow + c]
                    patch = xp[n, :, r * stride:r * stride + kh, c * stride:c * stride + kw]
                    assert np.array_equal(row, patch.reshape(-1)), (
                        f"row for image {n}, output ({r}, {c}), stride {stride}, padding {padding}: "
                        f"expected {patch.reshape(-1)}, got {row}")
    small = im2col(np.ones((1, 2, 4, 4), dtype=np.float32), 3, 3, 1, 1)
    assert small.dtype == np.float32, f"keep x's dtype: float32 images give float32 columns, got {small.dtype}"


def test_conv2d_matches_pytorch():
    rng = np.random.default_rng(0)
    for N, C, H, W, F, kh, kw, s, p in CONFIGS:
        x = rng.standard_normal((N, C, H, W))
        w = rng.standard_normal((F, C, kh, kw))
        b = rng.standard_normal(F)
        before = x.copy()
        out, _ = conv2d(x, w, b, s, p)
        ref = torch.nn.functional.conv2d(torch.tensor(x), torch.tensor(w), torch.tensor(b), stride=s, padding=p)
        assert out.shape == tuple(ref.shape), f"config {(N, C, H, W, F, kh, kw, s, p)}"
        assert np.allclose(out, ref.numpy(), rtol=1e-9, atol=1e-12), f"config {(N, C, H, W, F, kh, kw, s, p)}"
        assert np.array_equal(x, before), "conv2d must not change its input"
        assert np.allclose(conv2d_loops(x, w, b, s, p), ref.numpy(), rtol=1e-9, atol=1e-12), (
            f"the complete conv2d_loops, which the conv experiment compares yours with: config {(N, C, H, W, F, kh, kw, s, p)}")


def test_col2im_adds_where_patches_overlap():
    for stride, padding, k in [(1, 1, 3), (2, 1, 3), (1, 0, 2), (3, 2, 4)]:
        shape = (1, 2, 6, 7)
        oh, ow = out_size(6, k, stride, padding), out_size(7, k, stride, padding)
        ones = np.ones((oh * ow, 2 * k * k))
        got = col2im(ones, shape, k, k, stride, padding)
        counts = np.zeros((1, 2, 6 + 2 * padding, 7 + 2 * padding))
        for r in range(oh):
            for c in range(ow):
                counts[:, :, r * stride:r * stride + k, c * stride:c * stride + k] += 1
        expected = counts[:, :, padding:padding + 6, padding:padding + 7]
        assert got.shape == shape
        assert col2im(ones.astype(np.float32), shape, k, k, stride, padding).dtype == np.float32, (
            "keep cols's dtype: float32 columns give a float32 array")
        assert np.array_equal(got, expected), (
            f"stride {stride}, padding {padding}, kernel {k}: each pixel should hold the number of "
            f"patches covering it. Expected\n{expected[0, 0]}\ngot\n{got[0, 0]}")


def test_backward_matches_autograd():
    rng = np.random.default_rng(1)
    for N, C, H, W, F, kh, kw, s, p in CONFIGS:
        x = rng.standard_normal((N, C, H, W))
        w = rng.standard_normal((F, C, kh, kw))
        b = rng.standard_normal(F)
        out, cache = conv2d(x, w, b, s, p)
        dout = rng.standard_normal(out.shape)
        dx, dw, db = conv2d_backward(dout, cache)
        xt, wt, bt = (torch.tensor(a, requires_grad=True) for a in (x, w, b))
        torch.nn.functional.conv2d(xt, wt, bt, stride=s, padding=p).backward(torch.tensor(dout))
        config = (N, C, H, W, F, kh, kw, s, p)
        assert dx.shape == x.shape and dw.shape == w.shape and db.shape == b.shape, f"config {config}"
        assert np.allclose(db, bt.grad.numpy(), rtol=1e-9, atol=1e-10), f"db, config {config}"
        assert np.allclose(dw, wt.grad.numpy(), rtol=1e-9, atol=1e-10), f"dw, config {config}"
        assert np.allclose(dx, xt.grad.numpy(), rtol=1e-9, atol=1e-10), f"dx, config {config}"
