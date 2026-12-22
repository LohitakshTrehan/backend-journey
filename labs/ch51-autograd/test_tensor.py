import numpy as np
import pytest
import torch

from tensor import Tensor, cross_entropy, unbroadcast


def t64(a):
    return torch.tensor(a, dtype=torch.float64, requires_grad=True)


def test_unbroadcast_sums_back_to_the_input_shape():
    g = np.arange(12.0).reshape(4, 3)
    assert np.array_equal(unbroadcast(g, (3,)), g.sum(axis=0)), "a (3,) bias was used once per row"
    assert np.array_equal(unbroadcast(g, (1, 3)), g.sum(axis=0, keepdims=True))
    assert np.array_equal(unbroadcast(g, (4, 1)), g.sum(axis=1, keepdims=True))
    assert unbroadcast(g, ()).shape == () and unbroadcast(g, ()) == g.sum(), "a plain number: everything summed"
    h = np.ones((2, 4, 3))
    assert np.array_equal(unbroadcast(h, (4, 1)), np.full((4, 1), 6.0))
    assert np.array_equal(unbroadcast(g, (4, 3)), g), "same shape: unchanged"


def test_operations_match_pytorch():
    rng = np.random.default_rng(1)
    A, W, b, c = rng.standard_normal((5, 4)), rng.standard_normal((4, 3)), rng.standard_normal(3), rng.standard_normal((5, 1))
    tA, tW, tb, tc = (Tensor(v) for v in (A, W, b, c))
    out = (((tA @ tW + tb).relu() * tc) - tc * 0.5).sum()
    out.backward()
    pA, pW, pb, pc = (t64(v) for v in (A, W, b, c))
    ref = (((pA @ pW + pb).relu() * pc) - pc * 0.5).sum()
    ref.backward()
    assert np.isclose(out.data, ref.item())
    for name, ours, theirs in (("A", tA, pA), ("W", tW, pW), ("b", tb, pb), ("c", tc, pc)):
        assert ours.grad.shape == ours.data.shape, f"{name}'s grad has its own shape"
        assert np.allclose(ours.grad, theirs.grad.numpy(), atol=1e-12), f"the gradient of {name} differs from PyTorch's"


def test_a_tensor_used_twice_and_a_long_chain():
    x = Tensor([1.0, 2.0, 3.0])
    (x * x).sum().backward()
    assert np.array_equal(x.grad, [2.0, 4.0, 6.0]), "x used twice: both uses add to its grad"
    w = Tensor([1.0, 2.0])
    z = w * 2.0
    ((z * z).sum() * 3.0).backward()
    assert np.array_equal(w.grad, [24.0, 48.0]), (
        f"3 * sum((2w) ** 2) has gradient 24w, got {w.grad}: order z once though it's used twice, and "
        "sum passes on the gradient it receives, not 1"
    )
    r = Tensor([[-1.0, 0.0, 2.0]])
    r.relu().sum().backward()
    assert r.grad.tolist() == [[0.0, 0.0, 1.0]], "relu passes no gradient at exactly 0, as PyTorch's does"
    y = Tensor([[1.0, -2.0]])
    total = y
    for _ in range(3000):
        total = total + y
    total.sum().backward()
    assert np.array_equal(y.grad, [[3001.0, 3001.0]]), "3,000 additions deep: no recursion"


def test_cross_entropy_matches_pytorch():
    rng = np.random.default_rng(2)
    logits = rng.standard_normal((6, 4)) * 4
    logits[0] += 1000.0
    labels = np.array([0, 3, 1, 1, 2, 0])
    ours = Tensor(logits)
    loss = cross_entropy(ours, labels)
    loss.backward()
    theirs = t64(logits)
    ref = torch.nn.functional.cross_entropy(theirs, torch.tensor(labels))
    ref.backward()
    assert loss.shape == () and np.isclose(loss.data, ref.item()), f"loss {loss.data} vs PyTorch's {ref.item()}"
    assert np.allclose(ours.grad, theirs.grad.numpy(), atol=1e-12), "(softmax - one_hot) / n"
    scaled = Tensor(logits)
    (cross_entropy(scaled, labels) * 3.0).backward()
    assert np.allclose(scaled.grad, 3 * theirs.grad.numpy()), "times the output's gradient"


def test_backward_needs_a_single_number():
    with pytest.raises(ValueError):
        (Tensor([1.0, 2.0]) * 2).backward()
    one = Tensor([[5.0]])
    (one * one).backward()
    assert one.grad.tolist() == [[10.0]], "a (1, 1) array is a single number too"
