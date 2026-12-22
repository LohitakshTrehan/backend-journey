"""A 2-D convolution from scratch in NumPy (Chapter 52): forward and backward, through im2col.

Shapes follow PyTorch's: images x are (N, C, H, W), weights w are (F, C, kh, kw) for F filters, and
the bias b is (F,). The output is (N, F, OH, OW). Like PyTorch's conv2d, this is cross-correlation:
the kernel isn't flipped.
"""

import numpy as np


def out_size(n, k, stride=1, padding=0):
    """The output length along one axis: (n + 2 * padding - k) // stride + 1.

    Raises ValueError when the kernel doesn't fit even once (the result would be below 1).
    """
    size = (n + 2 * padding - k) // stride + 1
    if size < 1:
        raise ValueError(f"a kernel of {k} doesn't fit an input of {n} with padding {padding}")
    return size


def im2col(x, kh, kw, stride=1, padding=0):
    """Unfolds every patch the kernel covers into one row, so a convolution becomes one matrix product.

    x is (N, C, H, W); pad H and W with zeros on both sides first. Returns cols of shape
    (N * OH * OW, C * kh * kw), in x's dtype. Row n * OH * OW + oh * OW + ow holds the patch under
    output position (oh, ow) of image n; column c * kh * kw + i * kw + j holds padded x[n, c,
    oh * stride + i, ow * stride + j]. That column order matches w.reshape(F, C * kh * kw).
    """
    N, C, H, W = x.shape
    oh, ow = out_size(H, kh, stride, padding), out_size(W, kw, stride, padding)
    xp = np.pad(x, ((0, 0), (0, 0), (padding, padding), (padding, padding)))
    cols = np.empty((N, C, kh, kw, oh, ow), dtype=x.dtype)
    for i in range(kh):
        for j in range(kw):
            cols[:, :, i, j] = xp[:, :, i:i + stride * oh:stride, j:j + stride * ow:stride]
    return cols.transpose(0, 4, 5, 1, 2, 3).reshape(N * oh * ow, C * kh * kw)


def conv2d(x, w, b, stride=1, padding=0):
    """The forward pass: returns (out, cache), with out of shape (N, F, OH, OW).

    Unfold x with im2col, multiply by the weights as a (C * kh * kw, F) matrix, add the bias, and put
    the result back in (N, F, OH, OW) order. cache keeps what conv2d_backward needs:
    (x.shape, cols, w, stride, padding).
    """
    N, C, H, W = x.shape
    F, _, kh, kw = w.shape
    oh, ow = out_size(H, kh, stride, padding), out_size(W, kw, stride, padding)
    cols = im2col(x, kh, kw, stride, padding)
    out = cols @ w.reshape(F, -1).T + b
    out = out.reshape(N, oh, ow, F).transpose(0, 3, 1, 2)
    return out, (x.shape, cols, w, stride, padding)


def col2im(cols, x_shape, kh, kw, stride=1, padding=0):
    """The reverse of im2col, for gradients: adds each row's values back where its patch came from.

    cols is (N * OH * OW, C * kh * kw) in im2col's layout. Patches overlap when stride < kernel, so
    a pixel inside several patches gets the sum of all their values: add, never assign. Work on a
    padded array of zeros, then cut the padding off. Returns an array of x_shape, in cols's dtype.
    """
    N, C, H, W = x_shape
    oh, ow = out_size(H, kh, stride, padding), out_size(W, kw, stride, padding)
    cols = cols.reshape(N, oh, ow, C, kh, kw).transpose(0, 3, 4, 5, 1, 2)
    xp = np.zeros((N, C, H + 2 * padding, W + 2 * padding), dtype=cols.dtype)
    for i in range(kh):
        for j in range(kw):
            xp[:, :, i:i + stride * oh:stride, j:j + stride * ow:stride] += cols[:, :, i, j]
    return xp[:, :, padding:padding + H, padding:padding + W]


def conv2d_backward(dout, cache):
    """The backward pass: returns (dx, dw, db) for dout, the loss's gradient with respect to out.

    The forward pass was out_mat = cols @ W_mat.T + b, with W_mat = w.reshape(F, -1) and out_mat
    the output as (N * OH * OW, F) rows. So, as for Chapter 51's matrix product: db sums dout over
    every axis but F, dW_mat = dout_mat.T @ cols, dcols = dout_mat @ W_mat, and dx = col2im(dcols).
    Each gradient has its input's shape.
    """
    x_shape, cols, w, stride, padding = cache
    F, _, kh, kw = w.shape
    dout_mat = dout.transpose(0, 2, 3, 1).reshape(-1, F)
    db = dout.sum(axis=(0, 2, 3))
    dw = (dout_mat.T @ cols).reshape(w.shape)
    dcols = dout_mat @ w.reshape(F, -1)
    dx = col2im(dcols, x_shape, kh, kw, stride, padding)
    return dx, dw, db


def conv2d_loops(x, w, b, stride=1, padding=0):
    """The same forward pass with plain loops, one output number at a time. Complete: the
    experiments time it against im2col and PyTorch."""
    N, C, H, W = x.shape
    F, _, kh, kw = w.shape
    oh, ow = out_size(H, kh, stride, padding), out_size(W, kw, stride, padding)
    xp = np.pad(x, ((0, 0), (0, 0), (padding, padding), (padding, padding)))
    out = np.empty((N, F, oh, ow), dtype=x.dtype)
    for n in range(N):
        for f in range(F):
            for r in range(oh):
                for c in range(ow):
                    patch = xp[n, :, r * stride:r * stride + kh, c * stride:c * stride + kw]
                    out[n, f, r, c] = np.sum(patch * w[f]) + b[f]
    return out
