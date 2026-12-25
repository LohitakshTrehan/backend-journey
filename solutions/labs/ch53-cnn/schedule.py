"""Chapter 53's optimizer and learning-rate schedule."""

import math

import torch


def make_optimizer(model, lr, momentum=0.9, weight_decay=5e-4):
    """SGD with Nesterov momentum, and weight decay on the weight matrices and kernels only.

    Two parameter groups: every parameter with more than one dimension (convolution kernels, the
    linear layer's weights) decays by weight_decay; the rest (batch norm's scales and shifts, the
    linear bias) get weight_decay 0, since shrinking them toward 0 only fights batch norm. Both groups
    use lr and momentum, with nesterov=True.
    """
    decay = [p for p in model.parameters() if p.ndim > 1]
    no_decay = [p for p in model.parameters() if p.ndim <= 1]
    return torch.optim.SGD(
        [{"params": decay, "weight_decay": weight_decay}, {"params": no_decay, "weight_decay": 0.0}],
        lr=lr, momentum=momentum, nesterov=True,
    )


def warmup_cosine(step, total_steps, warmup_steps, peak_lr, final_lr=0.0):
    """The learning rate for step (counting from 0): a linear warmup, then a cosine decay.

    During the warmup (step < warmup_steps) the rate climbs in equal parts to peak_lr:
    peak_lr * (step + 1) / warmup_steps. After it, with progress = (step - warmup_steps) /
    (total_steps - warmup_steps), no more than 1, the rate falls along half a cosine wave from
    peak_lr to final_lr: final_lr + (peak_lr - final_lr) * (1 + cos(pi * progress)) / 2.
    Raises ValueError unless 0 <= warmup_steps < total_steps.
    """
    if not 0 <= warmup_steps < total_steps:
        raise ValueError(f"need 0 <= warmup_steps < total_steps, got {warmup_steps} and {total_steps}")
    if step < warmup_steps:
        return peak_lr * (step + 1) / warmup_steps
    progress = min(1.0, (step - warmup_steps) / (total_steps - warmup_steps))
    return final_lr + (peak_lr - final_lr) * (1 + math.cos(math.pi * progress)) / 2


def make_scheduler(optimizer, total_steps, warmup_steps, peak_lr, final_lr=0.0):
    """A torch.optim.lr_scheduler.LambdaLR that makes every group's rate follow warmup_cosine.

    LambdaLR multiplies each group's starting lr by the function's value at the scheduler's step
    count: make the optimizer with lr=peak_lr, and return warmup_cosine(...) / peak_lr. Call
    scheduler.step() after every optimizer.step(), once per batch, not once per epoch.
    """
    return torch.optim.lr_scheduler.LambdaLR(
        optimizer, lambda step: warmup_cosine(step, total_steps, warmup_steps, peak_lr, final_lr) / peak_lr,
    )
