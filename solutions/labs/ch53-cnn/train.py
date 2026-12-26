"""Chapter 53's training loop: epochs, evaluation, early stopping and checkpoints you can resume."""

import dataclasses
import errno
import math
import os
import pathlib
import sys
import time

import torch
import torch.nn.functional as F

from data import augment, make_loader, normalize
from schedule import make_optimizer, make_scheduler


@dataclasses.dataclass
class Config:
    """Everything a run needs besides the model and the data. Complete.

    mean and std are the training images' channel statistics (data.channel_stats); they're saved in
    every checkpoint, because a model served with other statistics sees numbers it never trained on.
    """

    mean: list
    std: list
    epochs: int = 15
    batch_size: int = 128
    peak_lr: float = 0.1
    final_lr: float = 0.0
    warmup_epochs: float = 1.0
    momentum: float = 0.9
    weight_decay: float = 5e-4
    padding: int = 4
    augment: bool = True
    patience: int | None = None
    seed: int = 0


def pick_device():
    """The fastest device here: "cuda" (an NVIDIA GPU, as on Kaggle), else "mps" (Apple silicon's
    GPU), else "cpu". Complete."""
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def epoch_seed(seed, epoch):
    """The seed for one epoch's shuffle, augmentation and dropout. Complete. Seeding each epoch from
    the run's seed and its number makes epoch 3 the same whether the run started at epoch 1 or
    resumed at epoch 3."""
    return seed * 1000 + epoch


def train_epoch(model, loader, optimizer, scheduler, device, config, generator):
    """One pass over loader: returns (mean loss, accuracy), two Python floats, over the training
    images it saw.

    Put the model in training mode. For each batch of uint8 images and labels: move both to device;
    if config.augment, apply data.augment with generator and config.padding; normalize with
    config.mean and config.std; compute the cross-entropy of the model's logits; zero the gradients,
    backpropagate, step the optimizer, then step the scheduler (once per batch). If a loss isn't
    finite, raise FloatingPointError at once: the run has diverged, and every later step would be
    wasted. The mean loss weights each batch by its size.
    """
    model.train()
    total_loss, correct, seen = 0.0, 0, 0
    for images, labels in loader:
        images, labels = images.to(device), labels.to(device)
        if config.augment:
            images = augment(images, generator, config.padding)
        logits = model(normalize(images, config.mean, config.std))
        loss = F.cross_entropy(logits, labels)
        if not torch.isfinite(loss):
            raise FloatingPointError(f"the loss is {loss.item()}: training diverged")
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        scheduler.step()
        total_loss += loss.item() * len(labels)
        correct += (logits.argmax(1) == labels).sum().item()
        seen += len(labels)
    return total_loss / seen, correct / seen


def evaluate(model, loader, device, config):
    """(mean loss, accuracy), two Python floats, over every image in loader, with no augmentation
    and no gradients.

    Use evaluation mode (model.eval()), so batch norm uses its running statistics and dropout is off,
    and torch.no_grad(). Put the model back in the mode it was in before, so a caller in the middle
    of training isn't left in evaluation mode. The mean loss weights each batch by its size.
    """
    was_training = model.training
    model.eval()
    total_loss, correct, seen = 0.0, 0, 0
    with torch.no_grad():
        for images, labels in loader:
            images, labels = images.to(device), labels.to(device)
            logits = model(normalize(images, config.mean, config.std))
            total_loss += F.cross_entropy(logits, labels, reduction="sum").item()
            correct += (logits.argmax(1) == labels).sum().item()
            seen += len(labels)
    model.train(was_training)
    return total_loss / seen, correct / seen


class EarlyStopping:
    """Stops training once the validation loss hasn't improved for `patience` epochs in a row.

    step(val_loss) records one epoch and returns True when it's a new best: lower than the best so far
    by more than min_delta. A loss that isn't a number (nan) never improves. should_stop is True once
    `patience` epochs in a row haven't improved; with patience None it never is. A patience below 1
    would stop before the first epoch, so making the stopper with one raises ValueError. state_dict()
    and load_state_dict() save and restore best and the count, as plain numbers.
    """

    def __init__(self, patience=None, min_delta=0.0):
        if patience is not None and patience < 1:
            raise ValueError(f"patience must be 1 or more epochs, or None; got {patience}")
        self.patience, self.min_delta = patience, min_delta
        self.best, self.bad_epochs = math.inf, 0

    def step(self, val_loss):
        """Records one epoch's validation loss; returns True when it's a new best."""
        if val_loss < self.best - self.min_delta:
            self.best, self.bad_epochs = val_loss, 0
            return True
        self.bad_epochs += 1
        return False

    @property
    def should_stop(self):
        """True once patience epochs in a row haven't improved."""
        return self.patience is not None and self.bad_epochs >= self.patience

    def state_dict(self):
        """best and bad_epochs, as a dict of plain numbers."""
        return {"best": self.best, "bad_epochs": self.bad_epochs}

    def load_state_dict(self, state):
        """Restores what state_dict saved."""
        self.best, self.bad_epochs = state["best"], state["bad_epochs"]


def to_disk(fd):
    """Makes the disk keep what was written to fd, an open file or folder. Complete.

    On a Mac, fsync stops at the drive's own cache, and a power cut can lose what's in it (Chapter
    16). F_FULLFSYNC goes on to the disk itself. A network share may not support it: fsync has to do.
    """
    os.fsync(fd)
    if sys.platform == "darwin":
        import fcntl
        try:
            fcntl.fcntl(fd, fcntl.F_FULLFSYNC)
        except OSError as e:
            if e.errno != errno.ENOTSUP:
                raise


def write_atomically(path, obj):
    """torch.save(obj) to path, so that a crash or a power cut partway leaves the old file whole.
    Complete.

    Write a temporary file beside path, flush it and sync it with to_disk, rename it over path, then
    sync the folder, so the rename itself survives a power cut too (Chapter 37's writeAtomically
    does the same). A rename alone is atomic if the process dies, but after a power cut the new name
    could point at data that never reached the disk. A failed write removes its temporary file.
    """
    path = pathlib.Path(path)
    tmp = path.with_name(path.name + ".tmp")
    try:
        with open(tmp, "wb") as f:
            torch.save(obj, f)
            f.flush()
            to_disk(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    folder = os.open(path.parent, os.O_RDONLY)
    try:
        to_disk(folder)
    finally:
        os.close(folder)


def save_checkpoint(path, model, optimizer, scheduler, stopper, epoch, history, config):
    """Saves everything a run needs to continue exactly, with torch.save, to path.

    One dict: "model", "optimizer", "scheduler" and "stopper" (each object's state_dict()), "epoch"
    (the last epoch finished), "history" and "config" (dataclasses.asdict(config)). Only tensors,
    numbers, strings, lists and dicts, so load_checkpoint can use torch.load's weights_only=True.
    Save it with write_atomically(path, state), so a crash or a power cut mid-write leaves the
    previous checkpoint whole.
    """
    path = pathlib.Path(path)
    state = {
        "model": model.state_dict(),
        "optimizer": optimizer.state_dict(),
        "scheduler": scheduler.state_dict(),
        "stopper": stopper.state_dict(),
        "epoch": epoch,
        "history": history,
        "config": dataclasses.asdict(config),
    }
    write_atomically(path, state)


def load_checkpoint(path, model, optimizer, scheduler, stopper, device="cpu"):
    """Loads a checkpoint saved by save_checkpoint into the objects given, and returns
    (epoch, history). Use torch.load with map_location=device and weights_only=True: a checkpoint
    from elsewhere may contain anything, and unpickling arbitrary objects can run code."""
    state = torch.load(path, map_location=device, weights_only=True)
    model.load_state_dict(state["model"])
    optimizer.load_state_dict(state["optimizer"])
    scheduler.load_state_dict(state["scheduler"])
    stopper.load_state_dict(state["stopper"])
    return state["epoch"], state["history"]


def fit(model, train, val, config, checkpoint_dir, device="cpu", resume=False, log=print):
    """Trains for config.epochs epochs; returns the history, a list with one dict per epoch.

    train and val are (images, labels) pairs. Make checkpoint_dir, with any missing parents. Move
    the model to device. Build the optimizer (make_optimizer with config.peak_lr, momentum and
    weight_decay), then the scheduler (make_scheduler over config.epochs * batches_per_epoch steps,
    with config.warmup_epochs * batches_per_epoch of warmup, rounded down), where batches_per_epoch =
    len(train labels) // config.batch_size, since training drops the last partial batch; then
    EarlyStopping(config.patience). With resume, and checkpoint_dir/last.pt there: if its "config"
    differs from dataclasses.asdict(config), raise ValueError naming the fields that differ (a
    resume continues the same run; a changed one would mix two schedules); otherwise load it, log
    `resumed after epoch N` (N the epoch it saved), and continue after that epoch; a run that had
    already stopped early trains no more. With resume and no last.pt, start from epoch 1. Without
    resume, delete a last.pt that an older run left, or a crash in the first epoch would resume that run.

    For each epoch e, counting from 1: seed = epoch_seed(config.seed, e); call torch.manual_seed(seed)
    (dropout draws from torch's global state); make the training loader with make_loader(...,
    shuffle=True, seed=seed, drop_last=True) and a torch.Generator().manual_seed(seed + 1) for the
    augmentation; run train_epoch; then evaluate(model, val loader, device, config), whose loader
    isn't shuffled. Append {"epoch", "lr" (the rate after the epoch), "train_loss", "train_acc",
    "val_loss", "val_acc", "seconds"} to the history, and log a line. If the stopper calls it a new
    best, save the model's state_dict to checkpoint_dir/best.pt with write_atomically; then
    save_checkpoint to checkpoint_dir/last.pt; then stop early if stopper.should_stop.

    At the end, load best.pt's weights into the model, so it holds the epoch with the lowest
    validation loss, not the last one. If the stopper has no best (its best is still infinite: every
    validation loss was nan), no epoch saved a best.pt: keep the last epoch's weights.
    """
    checkpoint_dir = pathlib.Path(checkpoint_dir)
    checkpoint_dir.mkdir(parents=True, exist_ok=True)
    model.to(device)
    batches = len(train[1]) // config.batch_size
    optimizer = make_optimizer(model, config.peak_lr, config.momentum, config.weight_decay)
    scheduler = make_scheduler(optimizer, config.epochs * batches, int(config.warmup_epochs * batches),
                               config.peak_lr, config.final_lr)
    stopper = EarlyStopping(config.patience)
    start, history = 0, []
    last, best = checkpoint_dir / "last.pt", checkpoint_dir / "best.pt"
    if resume and last.exists():
        saved = torch.load(last, map_location=device, weights_only=True)["config"]
        changed = sorted(k for k, v in dataclasses.asdict(config).items() if saved.get(k) != v)
        if changed:
            raise ValueError(f"{last} was saved by a run with other settings ({', '.join(changed)}): "
                             "resume only the same run, or use another checkpoint_dir")
        start, history = load_checkpoint(last, model, optimizer, scheduler, stopper, device)
        log(f"resumed after epoch {start}")
    if not resume:  # an old best.pt can stay: it's read only after this run has written its own over it
        last.unlink(missing_ok=True)
    val_loader = make_loader(*val, batch_size=512)
    for epoch in range(start + 1, config.epochs + 1):
        if stopper.should_stop:
            break
        began = time.perf_counter()
        seed = epoch_seed(config.seed, epoch)
        torch.manual_seed(seed)
        loader = make_loader(*train, config.batch_size, shuffle=True, seed=seed, drop_last=True)
        generator = torch.Generator().manual_seed(seed + 1)
        train_loss, train_acc = train_epoch(model, loader, optimizer, scheduler, device, config, generator)
        val_loss, val_acc = evaluate(model, val_loader, device, config)
        row = {"epoch": epoch, "lr": optimizer.param_groups[0]["lr"], "train_loss": train_loss,
               "train_acc": train_acc, "val_loss": val_loss, "val_acc": val_acc,
               "seconds": time.perf_counter() - began}
        history.append(row)
        log(f"epoch {epoch}: train loss {train_loss:.3f}, accuracy {train_acc:.3f}; "
            f"validation loss {val_loss:.3f}, accuracy {val_acc:.3f}; {row['seconds']:.1f} s")
        if stopper.step(val_loss):
            write_atomically(best, model.state_dict())
        save_checkpoint(last, model, optimizer, scheduler, stopper, epoch, history, config)
        if stopper.should_stop:
            log(f"no improvement for {config.patience} epochs: stopping")
            break
    if math.isfinite(stopper.best):
        model.load_state_dict(torch.load(best, map_location=device, weights_only=True))
    return history
