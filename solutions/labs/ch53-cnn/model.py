"""Chapter 53's convolutional network, in PyTorch."""

import torch
from torch import nn


def count_parameters(model):
    """How many weights the model trains. Complete."""
    return sum(p.numel() for p in model.parameters() if p.requires_grad)


def conv_block(c_in, c_out):
    """A 3-by-3 convolution with padding 1 and no bias, batch norm, then ReLU. Complete."""
    return nn.Sequential(
        nn.Conv2d(c_in, c_out, kernel_size=3, padding=1, bias=False),
        nn.BatchNorm2d(c_out),
        nn.ReLU(),
    )


class SmallCNN(nn.Module):
    """Three stages of two conv_blocks, each stage closed by a 2-by-2 max pool; then each channel's
    average over the positions left, dropout, and a linear layer to one logit per class.

    The stages have width, 2 * width and 4 * width channels. A 32-by-32 image is 16 by 16 after the
    first stage, 8 by 8 after the second and 4 by 4 after the third. The convolutions have no bias,
    since batch norm's shift does that job. With width 32 and 10 classes the network has 288,746
    weights.
    """

    def __init__(self, width=32, num_classes=10, dropout=0.2):
        """Builds the layers: self.features (the three stages, as one nn.Sequential) and
        self.head (nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Dropout(dropout) and the nn.Linear)."""
        super().__init__()
        w = width
        self.features = nn.Sequential(
            conv_block(3, w), conv_block(w, w), nn.MaxPool2d(2),
            conv_block(w, 2 * w), conv_block(2 * w, 2 * w), nn.MaxPool2d(2),
            conv_block(2 * w, 4 * w), conv_block(4 * w, 4 * w), nn.MaxPool2d(2),
        )
        self.head = nn.Sequential(
            nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Dropout(dropout), nn.Linear(4 * w, num_classes),
        )

    def forward(self, x):
        """x is a normalized float batch, (N, 3, H, W); returns logits, (N, num_classes)."""
        return self.head(self.features(x))
