"""Checks Chapter 53's Hard problem answers 2 to 4 (sandbox only, not committed to main)."""
import copy, math, statistics, sys, time
import numpy as np, torch, torch.nn.functional as F
from torch import nn
sys.path.insert(0, '.')  # run from a copy of the Chapter 53 lab, with data/ fetched
from conv import conv2d, conv2d_backward
from data import load_cifar10, split_validation, channel_stats, make_loader, normalize, augment
from model import SmallCNN
from schedule import make_optimizer

which = sys.argv[1]
(train_x, train_y), test = load_cifar10()
train, val = split_validation(train_x, train_y)
mean, std = channel_stats(train[0])

def fold(conv, bn):
    s = bn.weight / torch.sqrt(bn.running_var + bn.eps)
    out = nn.Conv2d(conv.in_channels, conv.out_channels, conv.kernel_size, conv.stride, conv.padding, bias=True)
    with torch.no_grad():
        out.weight.copy_(conv.weight * s[:, None, None, None])
        b0 = conv.bias if conv.bias is not None else torch.zeros_like(bn.running_mean)
        out.bias.copy_(bn.bias + (b0 - bn.running_mean) * s)
    return out

def folded(model):
    m = copy.deepcopy(model)
    for block in m.features:
        if isinstance(block, nn.Sequential):
            block[0] = fold(block[0], block[1]); block[1] = nn.Identity()
    return m.eval()

def timed(fn, n=10):
    ts = []
    for _ in range(n):
        t = time.perf_counter(); fn(); ts.append(time.perf_counter() - t)
    return statistics.median(ts)

if which == "fold":
    model = SmallCNN(); model.load_state_dict(torch.load('checkpoints/train/best.pt', weights_only=True)); model.eval()
    f = folded(model)
    xs = normalize(test[0], mean, std)  # every test image, in batches of 512
    with torch.no_grad():
        diff, same = 0.0, 0
        for i in range(0, len(xs), 512):
            a, b = model(xs[i:i + 512]), f(xs[i:i + 512])
            diff = max(diff, (a - b).abs().max().item())
            same += (a.argmax(1) == b.argmax(1)).sum().item()
        x = xs[:512]
        for _ in range(3): model(x); f(x)
        ta, tb = timed(lambda: model(x)), timed(lambda: f(x))
    print(f"over {len(xs):,} test images: max logit difference {diff:.2e}; same top class for {same:,}; batch of 512: {ta*1000:.0f} ms against {tb*1000:.0f} ms folded ({torch.get_num_threads()} threads)")

if which == "autograd":
    class NumpyConv(torch.autograd.Function):
        @staticmethod
        def forward(ctx, x, w, b, stride, padding):
            out, cache = conv2d(x.detach().numpy(), w.detach().numpy(), b.detach().numpy(), stride, padding)
            ctx.cache = cache
            return torch.from_numpy(out).to(x.dtype)
        @staticmethod
        def backward(ctx, dout):
            dx, dw, db = conv2d_backward(dout.numpy().astype(np.float64) if False else dout.numpy(), ctx.cache)
            return torch.from_numpy(dx), torch.from_numpy(dw), torch.from_numpy(db), None, None
    xs = [torch.randn(2, 3, 6, 6, dtype=torch.float64, requires_grad=True), torch.randn(4, 3, 3, 3, dtype=torch.float64, requires_grad=True), torch.randn(4, dtype=torch.float64, requires_grad=True)]
    print("gradcheck:", torch.autograd.gradcheck(lambda x, w, b: NumpyConv.apply(x, w, b, 1, 1), xs))
    class First(nn.Module):
        def __init__(self, conv):
            super().__init__(); self.conv = conv
        def forward(self, x):
            return NumpyConv.apply(x, self.conv.weight, torch.zeros(self.conv.out_channels), 1, 1)
    for label, swap in (("plain", False), ("numpy first layer", True)):
        torch.manual_seed(0); m = SmallCNN()
        if swap: m.features[0][0] = First(m.features[0][0])
        opt = make_optimizer(m, 0.05)
        loader = make_loader(*train, 128, shuffle=True, seed=1, drop_last=True)
        g = torch.Generator().manual_seed(2); n = 0; t = time.perf_counter()
        for xb, yb in loader:
            loss = F.cross_entropy(m(normalize(augment(xb, g), mean, std)), yb)
            opt.zero_grad(); loss.backward(); opt.step(); n += 1
            if n == 50: break
        print(f"{label}: {(time.perf_counter() - t) / 50 * 1000:.0f} ms a step, loss {loss.item():.3f}")

if which == "range":
    torch.manual_seed(0); m = SmallCNN(); opt = make_optimizer(m, 1e-4)
    loader = make_loader(*train, 128, shuffle=True, seed=3, drop_last=True)
    g = torch.Generator().manual_seed(4); steps = 300; lrs = np.geomspace(1e-4, 10, steps); smooth = None; rows = []
    for k, (xb, yb) in enumerate(loader):
        if k == steps: break
        for group in opt.param_groups: group["lr"] = lrs[k]
        loss = F.cross_entropy(m(normalize(augment(xb, g), mean, std)), yb)
        opt.zero_grad(); loss.backward(); opt.step()
        v = loss.item(); smooth = v if smooth is None else 0.9 * smooth + 0.1 * v
        rows.append((lrs[k], smooth))
        if not math.isfinite(v) or smooth > 4 * min(r[1] for r in rows): break
    best = min(rows, key=lambda r: r[1])
    for lr, l in rows[::25]: print(f"lr {lr:.4g}: smoothed loss {l:.3f}")
    print(f"lowest smoothed loss {best[1]:.3f} at lr {best[0]:.3g}; stopped at lr {rows[-1][0]:.3g} after {len(rows)} steps")
