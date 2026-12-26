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
    assert np.array_equal(unbroadcast(h, (1, 4, 1)), np.full((1, 4, 1), 6.0)), "keep the summed axes, length 1"
    assert np.array_equal(unbroadcast(g, (1, 1)), [[g.sum()]])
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
    assert out.shape == () and np.isclose(out.data, ref.item()), f"sum() gives shape (), got {out.shape}: {out.data}"
    for name, ours, theirs in (("A", tA, pA), ("W", tW, pW), ("b", tb, pb), ("c", tc, pc)):
        assert ours.grad.shape == ours.data.shape, f"{name}'s grad has its own shape"
        assert np.allclose(ours.grad, theirs.grad.numpy(), atol=1e-12), f"the gradient of {name} differs from PyTorch's"

    def skip(x, W, V):
        h = (x @ W).relu()
        return ((h @ V).relu() + h).sum()

    X, V = rng.standard_normal((5, 3)), rng.standard_normal((3, 3))
    cases = [
        ("x @ W + x @ V", lambda x, W, V: (x @ W + x @ V).sum(), (X, V, V.T)),
        ("x @ W @ W", lambda x, W: (x @ W @ W).sum(), (X, V)),
        ("a skip connection", skip, (X, V, V.T)),
        ("(x * x).sum() + x.sum()", lambda x: (x * x).sum() + x.sum(), (X,)),
        ("x.relu() * x", lambda x: (x.relu() * x).sum(), (X,)),
        ("x.relu() + x", lambda x: (x.relu() + x).sum(), (X,)),
        ("x.tanh() * x", lambda x: (x.tanh() * x).sum(), (X,)),
        ("b + x @ W, the bias on the left", lambda b, x, W: (b + x @ W).sum(), (b, A, W)),
        ("c * x, the column on the left", lambda c, x: (c * x).sum(), (c, X)),
        ("x + 1.0", lambda x: (x + 1.0).sum(), (X,)),
        ("x.mean()", lambda x: x.mean(), (X,)),
    ]
    for name, fn, arrays in cases:
        ours = [Tensor(a) for a in arrays]
        result = fn(*ours)
        result.backward()
        theirs = [t64(a) for a in arrays]
        expected = fn(*theirs)
        expected.backward()
        assert np.isclose(result.data, expected.item()), (
            f"{name}: {result.data}, PyTorch says {expected.item()}. Does an operation change its input's data?"
        )
        for i, (o, t) in enumerate(zip(ours, theirs)):
            assert np.allclose(o.grad, t.grad.numpy(), atol=1e-12), (
                f"{name}: input {i}'s gradient differs from PyTorch's. Add with +=, unbroadcast both inputs, "
                "and order the graph so a node runs only after everything made from it"
            )
    left = Tensor(A)
    (left @ W).sum().backward()
    assert np.allclose(left.grad, np.ones((5, 3)) @ W.T), "an array on the right of @ works too, forward and backward"
    assert isinstance(A + left, Tensor) and isinstance(A * left, Tensor), "an array on the left of + and * works too"
    square = np.eye(3)
    for a, b in ((square[0], square), (square, square[0]), (np.ones((3, 3, 3)), square)):
        with pytest.raises(ValueError):  # not 2-D: the transposes would give wrong gradients here, without an error
            Tensor(a) @ b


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
    x = Tensor([1.0, 2.0])
    c = x * x
    (c + c * 2.0).sum().backward()
    assert np.array_equal(x.grad, [6.0, 12.0]), (
        f"c + 2c with c = x * x has gradient 6x, got {x.grad}: c feeds the output directly and through c * 2, "
        "so it must wait for c * 2. Mark a tensor seen when you visit it, not when you put it on the stack"
    )
    x = Tensor([1.0, 2.0])
    h = x * x
    (h * 2.0).sum().backward()
    (h * 5.0).sum().backward()
    assert np.array_equal(x.grad, [14.0, 28.0]), (
        f"2h, then 5h, with h = x * x: x adds up 14x, got {x.grad}. x keeps its grad between calls of backward(), "
        "but h, made by an operation, must go back to zeros first"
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
    logits[1] = [2000.0, 0.0, 0.0, 0.0]  # and this row's label is 3
    labels = np.array([0, 3, 1, 1, 2, 0])
    ours = Tensor(logits)
    loss = cross_entropy(ours, labels)
    loss.backward()
    theirs = t64(logits)
    ref = torch.nn.functional.cross_entropy(theirs, torch.tensor(labels))
    ref.backward()
    assert loss.shape == () and np.isclose(loss.data, ref.item()), (
        f"loss {loss.data} vs PyTorch's {ref.item()}: subtract each row's max before exp, and never take the log of a "
        "softmax, which rounds to 0 for a logit far below the largest"
    )
    assert np.allclose(ours.grad, theirs.grad.numpy(), atol=1e-12), "(softmax - one_hot) / n"
    scaled = Tensor(logits)
    tripled = cross_entropy(scaled, labels) * 3.0
    tripled.backward()
    tripled.backward()
    assert np.allclose(scaled.grad, 6 * theirs.grad.numpy()), "times the output's gradient, the same on each call"
    both = Tensor(logits)
    ((both * both).sum() * 0.01 + cross_entropy(both, labels)).backward()
    tboth = t64(logits)
    ((tboth * tboth).sum() * 0.01 + torch.nn.functional.cross_entropy(tboth, torch.tensor(labels))).backward()
    assert np.allclose(both.grad, tboth.grad.numpy(), atol=1e-9), "the logits used twice: add to their grad"


def test_backward_needs_a_single_number():
    with pytest.raises(ValueError):
        (Tensor([1.0, 2.0]) * 2).backward()
    one = Tensor([[5.0]])
    (one * one).backward()
    assert one.grad.tolist() == [[10.0]], "a (1, 1) array is a single number too"
