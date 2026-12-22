import math

import pytest
import torch

from scalar import Value


def test_operations_match_pytorch():
    x = Value(-4.0)
    z = 2 * x + 2 + x
    q = z.relu() + z * x
    h = (z * z).relu()
    y = h + q + q * x
    y.backward()
    tx = torch.tensor(-4.0, dtype=torch.float64, requires_grad=True)
    tz = 2 * tx + 2 + tx
    tq = tz.relu() + tz * tx
    th = (tz * tz).relu()
    ty = th + tq + tq * tx
    ty.backward()
    assert math.isclose(y.data, ty.item()) and math.isclose(x.grad, tx.grad.item()), (
        f"y = {y.data}, dy/dx = {x.grad}; PyTorch says {ty.item()}, {tx.grad.item()}"
    )

    a, b = Value(0.7), Value(-1.3)
    out = ((a * b).tanh() + (a / b) ** 2 + (b - a).exp() / 3).tanh()
    out.backward()
    ta = torch.tensor(0.7, dtype=torch.float64, requires_grad=True)
    tb = torch.tensor(-1.3, dtype=torch.float64, requires_grad=True)
    tout = ((ta * tb).tanh() + (ta / tb) ** 2 + (tb - ta).exp() / 3).tanh()
    tout.backward()
    assert math.isclose(out.data, tout.item(), rel_tol=1e-12)
    assert math.isclose(a.grad, ta.grad.item(), rel_tol=1e-12) and math.isclose(b.grad, tb.grad.item(), rel_tol=1e-12), (
        "tanh, exp, ** and / must pass on the gradient by the chain rule"
    )


def test_a_value_used_twice_gets_both_gradients():
    a = Value(3.0)
    (a * a).backward()
    assert a.grad == 6.0, f"d(a * a)/da = 2a = 6, got {a.grad}: add to grad with +=, don't overwrite it"
    a = Value(2.0)
    b = a * 3
    c = a + 1
    d = b * c
    d.backward()
    x = Value(3.0)
    z = x * 2
    (z * z).backward()
    assert x.grad == 24.0, (
        f"z * z with z = 2x is 4x ** 2, so the gradient is 8x = 24, got {x.grad}: z appears twice in one "
        "operation's inputs, and must still be ordered, and pass its gradient on, once"
    )
    x = Value(3.0)
    X = x * x
    (X * 2 + (X + 1) * 3).backward()
    assert x.grad == 30.0, (
        f"2X + 3(X + 1) with X = x * x has gradient 10x = 30, got {x.grad}: X reaches the output by two "
        "paths of different lengths, and must wait for both"
    )
    x = Value(3.0)
    c = x * x
    (c + c * 2).backward()
    assert x.grad == 18.0, (
        f"c + 2c with c = x * x has gradient 6x = 18, got {x.grad}: c feeds the output directly and through "
        "c * 2, so it must wait for c * 2. Mark a value seen when you visit it, not when you put it on the stack"
    )
    assert (5 - Value(2.0)).data == 3.0, "5 - v is 5 minus v, not v minus 5"
    v = Value(0.5)
    f = v.tanh() * v.exp() + v.tanh() + v.exp() + v.relu() * 3 + v**3 * v
    f.backward()
    tv = torch.tensor(0.5, dtype=torch.float64, requires_grad=True)
    tf = tv.tanh() * tv.exp() + tv.tanh() + tv.exp() + tv.relu() * 3 + tv**3 * tv
    tf.backward()
    assert math.isclose(v.grad, tv.grad.item(), rel_tol=1e-12), (
        f"one Value feeding tanh, exp, relu, ** and * twice: {v.grad}, PyTorch says {tv.grad.item()}. Every "
        "operation adds (+=) its local slope times the output's gradient"
    )
    assert a.grad == 3 * 3 + 6 * 1, (
        f"d = (3a)(a + 1), so dd/da = 3(a + 1) + 3a = 15; got {a.grad}: pass a gradient on only after "
        "every Value made from it has added to it (reverse topological order)"
    )


def test_relu_tanh_and_powers_at_their_edges():
    z = Value(0.0)
    z.relu().backward()
    assert z.grad == 0.0, "relu passes no gradient at exactly 0"
    big = Value(30.0)
    big.tanh().backward()
    assert big.tanh().data == 1.0 and big.grad == 0.0
    with pytest.raises(TypeError):
        Value(2.0) ** Value(3.0)
    p = Value(4.0)
    (p**0.5).backward()
    assert math.isclose(p.grad, 0.25), "d(sqrt x)/dx = 1 / (2 sqrt x)"


def test_backward_does_not_recurse():
    x = Value(1.0)
    total = x
    for _ in range(5000):
        total = total + x
    total.backward()
    assert x.grad == 5001.0, (
        "a chain of 5,000 additions: a recursive topological sort passes Python's limit of 1,000 frames"
    )
