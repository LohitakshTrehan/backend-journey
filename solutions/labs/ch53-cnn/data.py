"""Chapter 53's data: CIFAR-10, small made-up images for the tests, and the pipeline that feeds a model.

Images stay as uint8 tensors of shape (N, 3, H, W), as stored, until a batch reaches the model's
device: there they're augmented, turned into float32 and normalized. CIFAR-10's 50,000 training
images take 150 MB that way, small enough to keep in memory.
"""

import pathlib

import numpy as np
import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset

DATA = pathlib.Path(__file__).resolve().parent / "data"
CLASSES = ["airplane", "automobile", "bird", "cat", "deer", "dog", "frog", "horse", "ship", "truck"]


def load_cifar10(root=DATA):
    """CIFAR-10 as ((train_images, train_labels), (test_images, test_labels)), uint8 images of shape
    (N, 3, 32, 32) and int64 labels. Complete. Run `uv run python fetch.py` once first."""
    from torchvision.datasets import CIFAR10

    out = []
    for train in (True, False):
        try:
            ds = CIFAR10(str(root), train=train, download=False)
        except RuntimeError as e:
            raise SystemExit(f"{e}: run `uv run python fetch.py` first") from None
        images = torch.from_numpy(ds.data).permute(0, 3, 1, 2).contiguous()
        out.append((images, torch.tensor(ds.targets, dtype=torch.int64)))
    return tuple(out)


def split_validation(images, labels, n_val=5000, seed=0):
    """Holds n_val images out of the training set, chosen by a seeded shuffle. Complete.

    The validation images pick the epochs, the schedule and when to stop; the test set is touched
    once, at the end, as in Chapter 50.
    """
    order = torch.from_numpy(np.random.default_rng(seed).permutation(len(labels)))
    val, train = order[:n_val], order[n_val:]
    return (images[train], labels[train]), (images[val], labels[val])


def synthetic(n, size=16, seed=0, flip=0.1):
    """Made-up images for the tests: (images, labels, clean_labels). Complete.

    Four classes, each a pattern a convolution can find wherever it is: 0 horizontal stripes, 1
    vertical stripes, 2 a bright square, 3 a checkerboard; each with random colors, a random phase
    or position, and noise. A share `flip` of the labels is replaced by another class, so a model
    can't score 100% on them and mix-ups between labels and predictions show.
    """
    rng = np.random.default_rng(seed)
    clean = rng.integers(0, 4, n)
    yy, xx = np.mgrid[0:size, 0:size]
    images = np.empty((n, 3, size, size), dtype=np.float64)
    for k, cls in enumerate(clean):
        period = rng.integers(3, 6)
        phase = rng.integers(0, period)
        if cls == 0:
            mask = ((yy + phase) // max(1, period // 2)) % 2 == 0
        elif cls == 1:
            mask = ((xx + phase) // max(1, period // 2)) % 2 == 0
        elif cls == 2:
            side = rng.integers(size // 4, size // 2 + 1)
            top, left = rng.integers(0, size - side + 1, 2)
            mask = (yy >= top) & (yy < top + side) & (xx >= left) & (xx < left + side)
        else:
            mask = ((yy // 2) + (xx // 2) + phase) % 2 == 0
        fg, bg = rng.uniform(0.55, 1.0, 3), rng.uniform(0.0, 0.45, 3)
        images[k] = np.where(mask, fg[:, None, None], bg[:, None, None])
    images += rng.normal(0, 0.12, images.shape)
    images = (np.clip(images, 0, 1) * 255).round().astype(np.uint8)
    labels = clean.copy()
    flipped = rng.random(n) < flip
    labels[flipped] = (clean[flipped] + rng.integers(1, 4, flipped.sum())) % 4
    return torch.from_numpy(images), torch.from_numpy(labels), torch.from_numpy(clean)


class ImageTensors(Dataset):
    """A Dataset over images and labels already in memory: item i is (images[i], labels[i])."""

    def __init__(self, images, labels):
        if len(images) != len(labels):
            raise ValueError(f"{len(images)} images but {len(labels)} labels")
        self.images, self.labels = images, labels

    def __len__(self):
        """How many items: a DataLoader asks, to know how many batches an epoch has."""
        return len(self.labels)

    def __getitem__(self, i):
        """Item i, as the tuple (image, label)."""
        return self.images[i], self.labels[i]


def make_loader(images, labels, batch_size, shuffle=False, seed=0, drop_last=False):
    """A DataLoader over ImageTensors(images, labels).

    With shuffle, the order comes from its own torch.Generator seeded with seed, never from torch's
    global random state, so the same seed gives the same order on every run, and a resumed run can
    repeat an epoch exactly. drop_last drops a last batch smaller than batch_size (for training:
    a batch of 3 makes batch norm's statistics noisy). Load in the main process (num_workers=0):
    the images are already in memory, and augmentation happens later, on the model's device.
    """
    generator = torch.Generator().manual_seed(seed) if shuffle else None
    return DataLoader(ImageTensors(images, labels), batch_size=batch_size, shuffle=shuffle,
                      generator=generator, drop_last=drop_last, num_workers=0)


def channel_stats(images):
    """Each channel's mean and standard deviation over every pixel of every image, on a 0-to-1 scale.

    images is uint8 (N, 3, H, W). Returns (mean, std), two lists of 3 floats. The standard deviation
    is the population's: divide by the count of pixels, not one less (correction=0 in torch.std).
    Compute them on the training images only, and save them with the model: they're part of it
    (Chapter 49).
    """
    x = images.to(torch.float64) / 255
    return x.mean(dim=(0, 2, 3)).tolist(), x.std(dim=(0, 2, 3), correction=0).tolist()


def normalize(images, mean, std):
    """uint8 images to float32: divide by 255, then subtract each channel's mean and divide by its
    standard deviation. mean and std are 3 numbers each. Works on any device: build the per-channel
    tensors on images.device, shaped (1, 3, 1, 1) so they broadcast."""
    mean = torch.tensor(mean, dtype=torch.float32, device=images.device).view(1, -1, 1, 1)
    std = torch.tensor(std, dtype=torch.float32, device=images.device).view(1, -1, 1, 1)
    return (images.to(torch.float32) / 255 - mean) / std


def random_crop(images, padding, generator):
    """Pads each side of every image with `padding` zeros, then cuts a window of the original size
    at a random offset, chosen separately for each image: rows and columns from 0 to 2 * padding.

    images is (N, C, H, W) on any device. Draw the N offsets from generator, a CPU torch.Generator,
    never from torch's global random state; then move them to images.device. Returns a new tensor
    of the same shape and dtype.
    """
    n, _, h, w = images.shape
    if padding == 0:
        return images.clone()
    padded = F.pad(images, (padding, padding, padding, padding))
    offsets = torch.randint(0, 2 * padding + 1, (n, 2), generator=generator).to(images.device)
    rows = offsets[:, 0, None] + torch.arange(h, device=images.device)  # (n, h)
    cols = offsets[:, 1, None] + torch.arange(w, device=images.device)  # (n, w)
    batch = torch.arange(n, device=images.device)[:, None, None]
    # padded[i, :, rows[i, r], cols[i, c]] for every r and c, gathered at once: (n, h, w, C).
    out = padded.permute(0, 2, 3, 1)[batch, rows[:, :, None], cols[:, None, :]]
    return out.permute(0, 3, 1, 2).contiguous()


def random_flip(images, generator):
    """Mirrors each image left to right with probability 1/2, decided separately for each image by
    one draw from generator (a CPU torch.Generator). Returns a new tensor of the same shape."""
    flip = (torch.rand(len(images), generator=generator) < 0.5).to(images.device)
    return torch.where(flip[:, None, None, None], images.flip(-1), images)


def augment(images, generator, padding=4):
    """A random crop with padding, then a random flip: the standard CIFAR-10 augmentation. Complete."""
    return random_flip(random_crop(images, padding, generator), generator)
