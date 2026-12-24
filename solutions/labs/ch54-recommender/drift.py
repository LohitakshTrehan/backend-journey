"""Drift monitoring by the population stability index (Chapter 54).

Training saves each watched feature's bins and the share of training values in each; the service
compares the share of served values in the same bins. A missing value (nan, as for a user with no
ratings) has a bin of its own, so a surge of new users shows up too.
"""

import math

import numpy as np

WATCH, ACT = 0.1, 0.25
ENOUGH = 300  # with 100 values from the training distribution itself, PSI averages 0.13; with 20, over 1


def quantile_edges(values, bins=10):
    """The inner edges that cut the non-missing values into `bins` bins of about equal counts:
    the quantiles at 1/bins, 2/bins, ... (bins - 1)/bins. A value that several quantiles share (0 for
    a count, when most users have none) gets one edge at it and one just above it, so it has a bin of
    its own: with one edge, values that all moved up from it would stay in its bin, unseen. Complete."""
    present = np.asarray(values, dtype=np.float64)
    present = present[~np.isnan(present)]
    if len(present) == 0:
        return np.array([])
    edges, times = np.unique(np.quantile(present, np.arange(1, bins) / bins), return_counts=True)
    return np.unique(np.concatenate([edges, np.nextafter(edges[times > 1], math.inf)]))


def proportions(values, edges):
    """The share of values in each of len(edges) + 2 bins, as an array that sums to 1.

    Bin b, for b from 0 to len(edges), holds the values v with edges[b - 1] <= v < edges[b] (the
    first bin has no lower edge, the last none above): np.searchsorted(edges, v, side="right").
    The extra last bin holds the missing values (nan). An empty list gives all zeros.
    """
    values = np.asarray(values, dtype=np.float64)
    counts = np.zeros(len(edges) + 2)
    missing = np.isnan(values)
    np.add.at(counts, np.searchsorted(edges, values[~missing], side="right"), 1)
    counts[-1] = missing.sum()
    return counts / counts.sum() if counts.sum() else counts


def psi(expected, actual, eps=1e-4):
    """The population stability index: the sum over bins of (a - e) * ln(a / e), with every share
    below eps (0 included) raised to eps first, in both lists, so an empty bin can't divide by zero
    or take the log of 0. 0 means the same distribution; it grows as they part."""
    e = np.maximum(np.asarray(expected, dtype=np.float64), eps)
    a = np.maximum(np.asarray(actual, dtype=np.float64), eps)
    return float(np.sum((a - e) * np.log(a / e)))


def status(value):
    """"ok" below 0.1, "watch" from 0.1, "act" from 0.25: the usual rules of thumb. Complete."""
    return "ok" if value < WATCH else "watch" if value < ACT else "act"


def report(reference, served):
    """{feature: {"psi", "status", "n"}} for every feature in reference, from served, a dict of
    lists of values. With no values, psi is None (JSON's null: JSON has no nan) and status "no data";
    with fewer than ENOUGH, status is "too few", whatever the PSI: 20 values from the training
    distribution itself leave bins empty by chance, and score over 1. Complete."""
    out = {}
    for name, ref in reference.items():
        values = served.get(name, [])
        value = psi(ref["expected"], proportions(values, np.array(ref["edges"]))) if values else None
        verdict = "no data" if not values else "too few" if len(values) < ENOUGH else status(value)
        out[name] = {"psi": value, "status": verdict, "n": len(values)}
    return out
