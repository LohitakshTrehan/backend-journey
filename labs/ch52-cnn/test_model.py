import torch
from torch import nn

from model import SmallCNN, count_parameters


def test_shapes_and_size():
    assert count_parameters(SmallCNN()) == 288_746
    model = SmallCNN(width=8, num_classes=4, dropout=0.3)
    assert count_parameters(model) == 18_428
    convs = [m for m in model.modules() if isinstance(m, nn.Conv2d)]
    assert len(convs) == 6 and all(c.bias is None and c.kernel_size == (3, 3) and c.padding == (1, 1) for c in convs)
    assert [c.out_channels for c in convs] == [8, 8, 16, 16, 32, 32]
    assert sum(isinstance(m, nn.BatchNorm2d) for m in model.modules()) == 6
    assert sum(isinstance(m, nn.MaxPool2d) for m in model.modules()) == 3
    assert [m.p for m in model.modules() if isinstance(m, nn.Dropout)] == [0.3]
    assert sum(isinstance(m, nn.AdaptiveAvgPool2d) for m in model.modules()) == 1, "each channel's average, not its maximum"
    x = torch.randn(5, 3, 32, 32)
    assert model.features(x).shape == (5, 32, 4, 4), "three pools halve 32 three times"
    assert model(x).shape == (5, 4)
    assert model(torch.randn(2, 3, 16, 16)).shape == (2, 4), "the average pool makes any size of 8 or more work"


def test_train_and_eval_modes():
    torch.manual_seed(0)
    model = SmallCNN(width=8, num_classes=4, dropout=0.5)
    x = torch.randn(6, 3, 16, 16)
    model.train()
    model(x)  # one pass in training mode moves the running statistics off their start
    model.eval()
    stats = [b.clone() for b in model.buffers()]
    alone, in_batch = model(x[:1]), model(x)[:1]
    assert torch.allclose(alone, in_batch, atol=1e-5), "in eval mode, an image's output doesn't depend on its batch"
    assert torch.equal(model(x), model(x)), "eval mode is deterministic: no dropout"
    assert all(torch.equal(a, b) for a, b in zip(stats, model.buffers())), "eval mode doesn't update the running statistics"
    model.train()
    assert not torch.equal(model(x), model(x)), "training mode drops units at random"
    assert not all(torch.equal(a, b) for a, b in zip(stats, model.buffers())), "training mode updates them"
