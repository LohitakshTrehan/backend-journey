import math

import pytest

from model import SmallCNN
from schedule import make_optimizer, make_scheduler, warmup_cosine


def test_weight_decay_groups():
    model = SmallCNN(width=8, num_classes=4)
    opt = make_optimizer(model, lr=0.2, momentum=0.8, weight_decay=1e-3)
    assert len(opt.param_groups) == 2
    decay, no_decay = opt.param_groups
    want_decay = {id(p) for p in model.parameters() if p.ndim > 1}
    want_none = {id(p) for p in model.parameters() if p.ndim <= 1}
    assert {id(p) for p in decay["params"]} == want_decay, "the first group: kernels and weight matrices"
    assert {id(p) for p in no_decay["params"]} == want_none, "the second: batch norm's scales and shifts, and biases"
    assert decay["weight_decay"] == 1e-3 and no_decay["weight_decay"] == 0
    for g in opt.param_groups:
        assert g["lr"] == 0.2 and g["momentum"] == 0.8 and g["nesterov"] is True


def test_warmup_cosine():
    f = lambda s: warmup_cosine(s, total_steps=100, warmup_steps=10, peak_lr=0.1, final_lr=0.001)
    assert math.isclose(f(0), 0.01), "warmup starts at peak / warmup_steps, not at 0"
    assert math.isclose(f(4), 0.05)
    assert math.isclose(f(9), 0.1) and math.isclose(f(10), 0.1)
    assert math.isclose(f(55), 0.001 + 0.099 / 2), "halfway through the decay, halfway down"
    assert math.isclose(f(32.5), 0.001 + 0.099 * (1 + math.cos(math.pi / 4)) / 2)
    assert math.isclose(f(100), 0.001) and math.isclose(f(150), 0.001), "it stays at final_lr"
    after = [f(s) for s in range(10, 101)]
    assert all(a >= b for a, b in zip(after, after[1:])), "after the warmup it only falls"
    assert math.isclose(warmup_cosine(0, 10, 0, 0.5), 0.5), "no warmup: start at the peak"
    for bad in [(0, 10, 10, 0.1), (0, 10, -1, 0.1)]:
        with pytest.raises(ValueError):
            warmup_cosine(*bad)


def test_scheduler_follows_the_function():
    model = SmallCNN(width=4, num_classes=2)
    opt = make_optimizer(model, lr=0.3)
    sched = make_scheduler(opt, total_steps=40, warmup_steps=7, peak_lr=0.3, final_lr=0.01)
    for step in range(40):
        want = warmup_cosine(step, 40, 7, 0.3, 0.01)
        assert all(math.isclose(g["lr"], want) for g in opt.param_groups), f"step {step}: want {want}"
        opt.step()
        sched.step()
