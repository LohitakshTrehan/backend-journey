import numpy as np
import pytest
import torch
import torch.nn.functional as F
from torchvision.transforms import v2

from data import ImageTensors, channel_stats, make_loader, normalize, random_crop, random_flip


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
    assert global_state_unchanged(lambda: order_of(make_loader(images, labels, 32, shuffle=True, seed=1))), (
        "shuffle with the loader's own generator, not torch's global random state")
    batches = list(make_loader(images, labels, 32, shuffle=True, drop_last=True))
    assert [len(b[1]) for b in batches] == [32, 32], "drop_last drops the last 6"
    assert batches[0][0].shape == (32, 3, 8, 8) and batches[0][0].dtype == torch.uint8


def test_channel_stats_and_normalize():
    images = random_images(20)
    images[:, 1] //= 2
    mean, std = channel_stats(images)
    x = images.numpy() / 255
    assert np.allclose(mean, x.mean(axis=(0, 2, 3)), atol=1e-12)
    assert np.allclose(std, x.std(axis=(0, 2, 3)), atol=1e-12)
    assert len(mean) == 3 and len(std) == 3

    out = normalize(images, mean, std)
    ref = v2.Compose([v2.ToDtype(torch.float32, scale=True), v2.Normalize(mean, std)])(images)
    assert out.dtype == torch.float32 and out.shape == images.shape
    assert torch.allclose(out, ref, atol=1e-6), "torchvision's ToDtype(scale=True) then Normalize"
    assert torch.allclose(out.mean(dim=(0, 2, 3)), torch.zeros(3), atol=1e-5), "normalized by its own stats, each channel's mean is 0"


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
    again = random_crop(images, 2, torch.Generator().manual_seed(0))
    assert torch.equal(out, again), "the same generator seed, the same crops"
    assert global_state_unchanged(lambda: random_crop(images, 2, torch.Generator().manual_seed(0))), (
        "draw from the generator, not torch's global random state")
    assert torch.equal(random_crop(images, 0, torch.Generator()), images)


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
