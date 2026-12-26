"""A stand-in for a model on a GPU, which the tests of train.py and generate share."""

import pytest
import torch


@pytest.fixture
def on_gpu():
    """A TinyGPT class that acts as a model on the Mac's GPU does, on any machine. Move it to "meta",
    PyTorch's device for tensors with a shape and no numbers, and it refuses tokens made anywhere else.
    It computes nothing: every logit is 0 and every loss 1."""
    from model import TinyGPT

    class OnGPU(TinyGPT):
        def forward(self, idx, targets=None, cache=None):
            tokens = {t.device.type for t in (idx, targets) if t is not None}
            weights = next(self.parameters()).device.type
            assert tokens == {weights} == {"meta"}, (
                "the experiments run on the Mac's GPU, and there the model and its tokens must be on one device: train "
                "moves the model and every batch to its device argument, and estimate_loss and generate put their tokens "
                "on next(model.parameters()).device. \"meta\" stands in for the GPU here: the model is on "
                f"{weights}, its tokens on {' and '.join(sorted(tokens))}")
            if cache is not None:
                length = cache.length + idx.shape[1]
                for layer in cache.layers:
                    layer["k"] = layer["v"] = torch.zeros(1, 1, length, 1)
            loss = None if targets is None else torch.ones(1, requires_grad=True).sum()
            return torch.zeros(*idx.shape, self.head.out_features), loss

    return OnGPU
