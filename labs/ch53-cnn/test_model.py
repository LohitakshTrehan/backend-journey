import torch
from torch import nn

from model import SmallCNN, conv_block, count_parameters


def test_shapes_and_size():
    assert count_parameters(SmallCNN()) == 288_746
    model = SmallCNN(width=8, num_classes=4, dropout=0.3)
    assert count_parameters(model) == 18_428
    convs = [m for m in model.modules() if isinstance(m, nn.Conv2d)]
    assert len(convs) == 6 and all(c.bias is None and c.kernel_size == (3, 3) and c.padding == (1, 1) for c in convs)
    assert [c.out_channels for c in convs] == [8, 8, 16, 16, 32, 32]
    assert sum(isinstance(m, nn.BatchNorm2d) for m in model.modules()) == 6
    pools = [m for m in model.modules() if isinstance(m, nn.MaxPool2d)]
    assert len(pools) == 3, f"one max pool closing each of the three stages, got {len(pools)}"
    assert all(p.kernel_size in (2, (2, 2)) and p.stride in (2, (2, 2)) and p.padding in (0, (0, 0))
               for p in pools), (
        "each max pool is 2 by 2 with stride 2 and no padding, nn.MaxPool2d(2): it halves the height and the width")
    kinds = [type(m) for m in model.features]
    assert kinds == [nn.Sequential, nn.Sequential, nn.MaxPool2d] * 3, (
        f"self.features: each stage is two conv_blocks, then its pool; got {[k.__name__ for k in kinds]}")
    block = conv_block(3, 8)
    assert [type(m) for m in block] == [nn.Conv2d, nn.BatchNorm2d, nn.ReLU] and block[1].momentum == 0.1, (
        "the complete conv_block: convolution, batch norm (PyTorch's default momentum), then ReLU")
    assert [m.p for m in model.modules() if isinstance(m, nn.Dropout)] == [0.3]
    assert sum(isinstance(m, nn.AdaptiveAvgPool2d) for m in model.modules()) == 1, "each channel's average, not its maximum"
    assert isinstance(model.head, nn.Sequential) and [type(m) for m in model.head] == [
        nn.AdaptiveAvgPool2d, nn.Flatten, nn.Dropout, nn.Linear], (
        "self.head is nn.Sequential(nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Dropout(dropout), nn.Linear(...)), "
        f"in that order; got {[type(m).__name__ for m in model.head]}")
    assert model.head[0].output_size in (1, (1, 1)), "nn.AdaptiveAvgPool2d(1): one average per channel"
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

    seen = {}
    (dropout,), (linear,) = ([m for m in model.modules() if isinstance(m, kind)] for kind in (nn.Dropout, nn.Linear))
    hooks = [dropout.register_forward_hook(lambda m, args, out: seen.update(dropout_in=args[0], dropout_out=out)),
             linear.register_forward_hook(lambda m, args, out: seen.update(linear_in=args[0], linear_out=out))]
    logits = model(x)
    for hook in hooks:
        hook.remove()
    with torch.no_grad():
        averages = model.features(x).mean(dim=(2, 3))  # training mode: batch norm uses the batch's statistics again
    assert seen["dropout_in"].shape == averages.shape and torch.allclose(seen["dropout_in"], averages, atol=1e-6), (
        "dropout acts on each channel's average, after the pool and the flatten, not on the feature maps")
    assert torch.equal(seen["linear_in"], seen["dropout_out"]), "the linear layer reads dropout's output, as it is"
    assert torch.equal(logits, seen["linear_out"]), (
        "forward returns the linear layer's output as it is: raw logits, with no softmax, log_softmax or dropout "
        "after it (the cross-entropy loss applies the softmax itself)")
