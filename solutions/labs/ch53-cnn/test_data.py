import numpy as np
import pytest
import torch
import torch.nn.functional as F
from torchvision.transforms import v2

import collections

from data import (ImageTensors, augment, channel_stats, make_loader, normalize, random_crop, random_flip,
                  split_validation)


def random_images(n, size=8, seed=0):
    return torch.from_numpy(np.random.default_rng(seed).integers(0, 256, (n, 3, size, size), dtype=np.uint8))


def order_of(loader):
    return torch.cat([labels for _, labels in loader]).tolist()


def global_state_unchanged(fn):
    torch.manual_seed(123)
    expected = torch.rand(4)
    torch.manual_seed(123)
    fn()
    return torch.equal(torch.rand(4), expected)


def runs_on_meta(fn, images, *args):
    """Runs fn on images moved to the meta device, which keeps shapes and no data. A tensor fn makes on the CPU
    and mixes with them raises there, as it would beside images on a GPU."""
    try:
        out = fn(images.to("meta"), *args)
    except Exception as e:
        pytest.fail(f"{fn.__name__} must work on any device: make every tensor it mixes with the images on "
                    f"images.device. On the meta device it raised: {e}")
    assert out.device.type == "meta" and out.shape == images.shape, (
        f"{fn.__name__} on the meta device: expected a result on meta of shape {tuple(images.shape)}, "
        f"got one on {out.device} of shape {tuple(out.shape)}")


def test_dataset_and_loader():
    images, labels = random_images(70), torch.arange(70)
    ds = ImageTensors(images, labels)
    assert len(ds) == 70
    image, label = ds[5]
    assert torch.equal(image, images[5]) and label == 5
    with pytest.raises(ValueError):
        ImageTensors(images, labels[:-1])

    assert order_of(make_loader(images, labels, 32)) == list(range(70)), "without shuffle, the stored order"
    first = order_of(make_loader(images, labels, 32, shuffle=True, seed=1))
    assert sorted(first) == list(range(70)), "each image once per epoch"
    assert first != list(range(70))
    assert order_of(make_loader(images, labels, 32, shuffle=True, seed=1)) == first, "the same seed, the same order"
    assert order_of(make_loader(images, labels, 32, shuffle=True, seed=2)) != first
    next_draws = []
    for global_seed in (1, 2):
        torch.manual_seed(global_seed)
        assert order_of(make_loader(images, labels, 32, shuffle=True, seed=1)) == first, (
            "shuffle with the loader's own generator, not torch's global random state")
        next_draws.append(torch.rand(4))  # a DataLoader may take one draw from the global state for its workers
    assert not torch.equal(*next_draws), (
        "seed the loader's own generator, never torch's global random state: no torch.manual_seed here")
    batches = list(make_loader(images, labels, 32, shuffle=True, drop_last=True))
    assert [len(b[1]) for b in batches] == [32, 32], "drop_last drops the last 6"
    assert batches[0][0].shape == (32, 3, 8, 8) and batches[0][0].dtype == torch.uint8


def test_channel_stats_and_normalize():
    images = random_images(20)
    images[:, 1] //= 2
    mean, std = channel_stats(images)
    x = images.numpy() / 255
    assert np.allclose(mean, x.mean(axis=(0, 2, 3)), rtol=1e-9, atol=1e-12), (
        f"each channel's mean over every pixel of every image, divided by 255: expected {x.mean(axis=(0, 2, 3))}, "
        f"got {mean}")
    assert np.allclose(std, x.std(axis=(0, 2, 3)), rtol=1e-9, atol=1e-12), (
        f"each channel's population standard deviation (divide by the count, correction=0): expected "
        f"{x.std(axis=(0, 2, 3))}, got {std}")
    assert all(type(v) is list and len(v) == 3 and all(type(n) is float for n in v) for v in (mean, std)), (
        "return two lists of 3 Python floats (tensor.tolist()), plain numbers to keep in the config and checkpoints")

    out = normalize(images, mean, std)
    ref = v2.Compose([v2.ToDtype(torch.float32, scale=True), v2.Normalize(mean, std)])(images)
    assert out.dtype == torch.float32 and out.shape == images.shape
    assert torch.allclose(out, ref, atol=1e-6), "torchvision's ToDtype(scale=True) then Normalize"
    assert torch.allclose(out.mean(dim=(0, 2, 3)), torch.zeros(3), atol=1e-5), "normalized by its own stats, each channel's mean is 0"
    runs_on_meta(normalize, images, mean, std)


def offsets_of(images, out, padding):
    size = images.shape[-1]
    padded = F.pad(images, (padding,) * 4)
    found = []
    for i in range(len(images)):
        matches = [(r, c) for r in range(2 * padding + 1) for c in range(2 * padding + 1)
                   if torch.equal(out[i], padded[i, :, r:r + size, c:c + size])]
        assert matches, f"image {i} isn't a window of the zero-padded image"
        found.append(matches[0])
    return found


def test_random_crop():
    images = random_images(300)
    before = images.clone()
    out = random_crop(images, 2, torch.Generator().manual_seed(0))
    assert out.shape == images.shape and out.dtype == torch.uint8
    assert torch.equal(images, before), "don't change the input"
    offsets = offsets_of(images, out, 2)
    assert len(set(offsets)) == 25, f"every offset from (0, 0) to (4, 4) should turn up in 300 images, got {sorted(set(offsets))}"
    assert len(set(offsets[:8])) > 1, "each image gets its own offset, not one for the whole batch"
    counts = collections.Counter(offsets)
    assert max(counts.values()) < 36 and len(set(offsets[-75:])) > 15, (
        f"every image draws its own offset, each about 12 times in 300, the last images too: got "
        f"{counts.most_common(2)} most often, and {len(set(offsets[-75:]))} different offsets among the last 75")
    # Copies of one image with its 64 pixels numbered: the pixel a crop puts at (4, 4) tells its offset.
    numbered = torch.arange(1, 65, dtype=torch.uint8).view(1, 1, 8, 8).expand(40_000, 1, 8, 8)
    pixel = random_crop(numbered, 2, torch.Generator().manual_seed(1))[:, 0, 4, 4].long() - 1
    row, col = pixel // 8 - 2, pixel % 8 - 2
    shares = torch.bincount(5 * row + col, minlength=25)
    assert 1360 < shares.min() and shares.max() < 1840, (
        "every offset is equally likely: 40,000 crops should give each of the 25 about 1,600, by row and column "
        f"got {shares.view(5, 5).tolist()}. (Rounding a random fraction gives the first and last offsets half a share.)")
    wide = torch.from_numpy(np.random.default_rng(3).integers(1, 256, (30, 3, 6, 9), dtype=np.uint8))
    around, cut = F.pad(wide, (1,) * 4), random_crop(wide, 1, torch.Generator().manual_seed(0))
    assert cut.shape == wide.shape, f"a crop keeps the image's height and width, 6 by 9 here: got {tuple(cut.shape)}"
    assert all(any(torch.equal(cut[i], around[i, :, r:r + 6, c:c + 9]) for r in range(3) for c in range(3))
               for i in range(30)), "each crop of a 6-by-9 image is a 6-by-9 window of the padded image"
    again = random_crop(images, 2, torch.Generator().manual_seed(0))
    assert torch.equal(out, again), "the same generator seed, the same crops"
    assert global_state_unchanged(lambda: random_crop(images, 2, torch.Generator().manual_seed(0))), (
        "draw from the generator, not torch's global random state")
    zero = random_crop(images, 0, torch.Generator())
    assert torch.equal(zero, images) and zero.data_ptr() != images.data_ptr(), (
        "padding 0 leaves every image as it is, in a new tensor: changing the result mustn't change the input")
    runs_on_meta(random_crop, images, 2, torch.Generator().manual_seed(0))
    a, b = torch.Generator().manual_seed(5), torch.Generator().manual_seed(5)
    assert torch.equal(augment(images[:64], a, 2), random_flip(random_crop(images[:64], 2, b), b)), (
        "the complete augment crops with padding, then flips, from one generator")
    pixels, labels = torch.arange(100).view(100, 1, 1, 1), torch.arange(100)
    (_, train_labels), (_, val_labels) = split_validation(pixels, labels, n_val=20, seed=0)
    assert len(val_labels) == 20 and len(train_labels) == 80 and not set(train_labels.tolist()) & set(val_labels.tolist())
    assert val_labels.tolist() != list(range(20)) and torch.equal(split_validation(pixels, labels, 20, 0)[1][1], val_labels)
    assert not torch.equal(split_validation(pixels, labels, 20, 1)[1][1], val_labels), "the complete split shuffles by seed"


def test_random_flip():
    images = random_images(400)
    out = random_flip(images, torch.Generator().manual_seed(0))
    assert out.shape == images.shape and out.dtype == torch.uint8
    flipped = []
    for i in range(len(images)):
        same, mirror = torch.equal(out[i], images[i]), torch.equal(out[i], images[i].flip(-1))
        assert same or mirror, f"image {i} is neither itself nor its mirror image (flip the last axis, the width)"
        flipped.append(mirror)
    share = sum(flipped) / len(flipped)
    assert 0.4 < share < 0.6, f"about half should be mirrored, got {share:.2f}"
    assert torch.equal(out, random_flip(images, torch.Generator().manual_seed(0)))
    assert global_state_unchanged(lambda: random_flip(images, torch.Generator().manual_seed(0)))

    many = torch.arange(8, dtype=torch.uint8).repeat(20_000, 3, 2, 1)  # every row 0 to 7: a mirrored one starts at 7
    mirrored = random_flip(many, torch.Generator().manual_seed(1))[:, 0, 0, 0] == 7
    share = mirrored.float().mean().item()
    assert abs(share - 0.5) < 0.02, (
        f"each image is mirrored with probability 1/2: of 20,000 images, expected 48% to 52% mirrored, got {share:.1%}")
    agree = (mirrored[1:] == mirrored[:-1]).float().mean().item()
    assert abs(agree - 0.5) < 0.02, (
        f"each image is decided on its own: neighbors should agree about half the time, they agreed {agree:.1%}")
    other = random_flip(many, torch.Generator().manual_seed(2))[:, 0, 0, 0] == 7
    assert not torch.equal(mirrored, other), "another seed, other flips"
    runs_on_meta(random_flip, images, torch.Generator().manual_seed(0))
