"""Chapter 54's training: next-token prediction on windows of text, with AdamW and a schedule."""

import dataclasses
import math
import time

import numpy as np
import torch


@dataclasses.dataclass
class Config:
    """A run's settings. Complete."""

    steps: int = 5000
    batch_size: int = 32
    peak_lr: float = 1e-3
    final_lr: float = 1e-4
    warmup_steps: int = 100
    weight_decay: float = 0.1
    clip: float = 1.0
    eval_every: int = 500
    eval_batches: int = 20
    seed: int = 0


def warmup_cosine(step, total_steps, warmup_steps, peak_lr, final_lr=0.0):
    """Chapter 53's schedule, copied: a linear warmup, then a cosine decay to final_lr. Raises
    ValueError unless 0 <= warmup_steps < total_steps. Complete."""
    if not 0 <= warmup_steps < total_steps:
        raise ValueError(f"need 0 <= warmup_steps < total_steps, got {warmup_steps} and {total_steps}")
    if step < warmup_steps:
        return peak_lr * (step + 1) / warmup_steps
    progress = min(1.0, (step - warmup_steps) / (total_steps - warmup_steps))
    return final_lr + (peak_lr - final_lr) * (1 + math.cos(math.pi * progress)) / 2


def get_batch(ids, block_size, batch_size, rng):
    """A batch of training windows: (x, y), two (batch_size, block_size) int64 tensors.

    ids is a 1-D array of token ids. Draw batch_size starts from rng.integers(0, len(ids) -
    block_size), so every window and its one-token shift fit; x is ids[s:s + block_size] for each
    start s, and y is ids[s + 1:s + block_size + 1]: at every position, the token that comes next.
    """
    starts = rng.integers(0, len(ids) - block_size, batch_size)
    x = np.stack([ids[s:s + block_size] for s in starts])
    y = np.stack([ids[s + 1:s + block_size + 1] for s in starts])
    return torch.from_numpy(x).long(), torch.from_numpy(y).long()


def estimate_loss(model, ids, batch_size, batches, seed=0):
    """The mean loss over `batches` batches of windows of model.block_size tokens, drawn by get_batch
    from np.random.default_rng(seed) and moved to the model's device, next(model.parameters()).device,
    in evaluation mode and without gradients; the model goes back to the mode it was in. Fixed draws
    make two estimates of the same model the same."""
    was_training = model.training
    model.eval()
    rng = np.random.default_rng(seed)
    device = next(model.parameters()).device
    losses = []
    with torch.no_grad():
        for _ in range(batches):
            x, y = get_batch(ids, model.block_size, batch_size, rng)
            losses.append(model(x.to(device), y.to(device))[1].item())
    model.train(was_training)
    return float(np.mean(losses))


def make_optimizer(model, config):
    """AdamW, with weight decay on matrices (two or more dimensions: the linear layers and the
    embeddings) and none on biases and layer norms. Complete."""
    params = [p for p in model.parameters() if p.requires_grad]
    decay = [p for p in params if p.ndim >= 2]
    no_decay = [p for p in params if p.ndim < 2]
    return torch.optim.AdamW([{"params": decay, "weight_decay": config.weight_decay},
                              {"params": no_decay, "weight_decay": 0.0}], lr=config.peak_lr)


def train(model, train_ids, val_ids, config, device="cpu", log=print):
    """Trains for config.steps steps; returns the history, a list of dicts.

    Move the model to device and put it in training mode; build the optimizer with
    make_optimizer(model, config); torch.manual_seed(config.seed), and draw batches from
    np.random.default_rng(config.seed), moving each to device. Each step: set every group's lr to
    warmup_cosine(step, config.steps, config.warmup_steps, config.peak_lr, config.final_lr); get a
    batch; compute the loss; zero the gradients; backpropagate; clip the gradients' total norm to
    config.clip with torch.nn.utils.clip_grad_norm_; step. After the steps that are multiples of
    config.eval_every, and after the last (once, when it's one of them), append {"step" (steps done),
    "lr", "train_loss", "val_loss", "seconds"}, with both losses from estimate_loss (config.batch_size,
    config.eval_batches), and log a line.
    """
    torch.manual_seed(config.seed)
    rng = np.random.default_rng(config.seed)
    model.to(device)
    model.train()
    optimizer = make_optimizer(model, config)
    history, began = [], time.perf_counter()
    for step in range(config.steps):
        lr = warmup_cosine(step, config.steps, config.warmup_steps, config.peak_lr, config.final_lr)
        for group in optimizer.param_groups:
            group["lr"] = lr
        x, y = get_batch(train_ids, model.block_size, config.batch_size, rng)
        _, loss = model(x.to(device), y.to(device))
        optimizer.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), config.clip)
        optimizer.step()
        done = step + 1
        if done % config.eval_every == 0 or done == config.steps:
            row = {"step": done, "lr": lr,
                   "train_loss": estimate_loss(model, train_ids, config.batch_size, config.eval_batches),
                   "val_loss": estimate_loss(model, val_ids, config.batch_size, config.eval_batches),
                   "seconds": time.perf_counter() - began}
            history.append(row)
            log(f"step {done}: train loss {row['train_loss']:.3f}, validation loss {row['val_loss']:.3f}, "
                f"{row['seconds']:.0f} s")
    return history
