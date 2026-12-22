"""Softmax and cross-entropy (Chapter 48): scores to probabilities, and the loss every classifier and
language model trains on.

Chapter 40 wrote softmax for one list of logits in JavaScript. Here it works on a whole batch at once:
logits is an array, or a list that np.asarray turns into one, whose last axis holds one score per
class, so a (n, k) array is n rows of k scores. Every row has at least one finite logit.
"""

import numpy as np


def logsumexp(z, axis=-1, keepdims=False):
    """log(sum(exp(z))) along axis, without overflow.

    exp(1000) is inf in float64. Subtract each row's largest value m first: log(sum(exp(z))) equals
    m + log(sum(exp(z - m))), and now the largest term is exp(0) = 1. A logit of -inf adds nothing.
    """
    raise NotImplementedError("logsumexp: not written yet (Step 6)")


def softmax(z, temperature=1.0, axis=-1):
    """Probabilities from logits: exp(z / temperature), each divided by its row's total.

    Compute it as exp(z / t - logsumexp(z / t)), which never overflows. A temperature of 0 or less is
    refused with ValueError: Chapter 40's sampler treats 0 as "take the largest" before it gets here.
    """
    raise NotImplementedError("softmax: not written yet (Step 6)")


def log_softmax(z, axis=-1):
    """log(softmax(z)), computed as z - logsumexp(z): exact even where softmax rounds to 0."""
    raise NotImplementedError("log_softmax: not written yet (Step 6)")


def cross_entropy(logits, labels):
    """The mean, over rows, of -log(the probability the row gave its true class).

    logits has shape (n, k); labels holds n class numbers. Use log_softmax: a row whose true class
    scored 1,000 below another has probability exp(-1000), which rounds to 0, so log(softmax) gives
    -inf and the loss inf; log_softmax gives -1000, and the loss 1000. Returns a float.
    """
    raise NotImplementedError("cross_entropy: not written yet (Step 6)")


def one_hot(labels, k):
    """An (n, k) array of zeros with a 1 in each row's label column. Complete."""
    out = np.zeros((len(labels), k))
    out[np.arange(len(labels)), labels] = 1.0
    return out


def cross_entropy_grad(logits, labels):
    """The gradient of cross_entropy with respect to the logits: (softmax(logits) - one_hot) / n.

    Each row pushes its true class's score up and every other score down, in proportion to how much
    probability the row gave it. Returns an array shaped like logits.
    """
    raise NotImplementedError("cross_entropy_grad: not written yet (Step 6)")


def softmax_loss_grad(X, y, W, b):
    """The loss and its gradients for a linear classifier: logits = X @ W + b, loss = cross_entropy.

    By the chain rule, with G = cross_entropy_grad(logits, y): dW = X.T @ G and db = G summed over
    rows. Returns (loss, dW, db): dW shaped like W (d, k), db like b (k,).
    """
    raise NotImplementedError("softmax_loss_grad: not written yet (Step 7)")


def fit_softmax(X, y, k, lr=0.5, epochs=200):
    """Trains a linear classifier with batch gradient descent, from W and b of zeros.

    Each epoch takes one step with softmax_loss_grad on all the rows. Returns (W, b, losses), where
    losses[e] is the loss before step e + 1 (so losses[0] is log(k)), with epochs + 1 entries: the
    last is the loss after the final step.
    """
    raise NotImplementedError("fit_softmax: not written yet (Step 7)")


def accuracy(X, y, W, b):
    """The share of rows whose largest logit is their true class. Complete."""
    return float(np.mean(np.argmax(X @ W + b, axis=1) == y))
