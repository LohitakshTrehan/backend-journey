"""Shared test data: the made-up ratings, and the whole pipeline trained on them once per run."""

import functools

import pytest

from data import synthetic
from split import cutoff

SMALL = dict(dim=16, mf_epochs=30, lr=0.05, lam=0.01, tower_epochs=8, candidates=30)


@functools.cache
def made_up():
    data = synthetic(seed=0)
    return data, cutoff(data.time, 0.6), cutoff(data.time, 0.8)


@pytest.fixture(scope="session")
def trained():
    """(data, t_label, t_test, stage, ranker, rows): the pipeline on the made-up data."""
    import pipeline

    data, t_label, t_test = made_up()
    ranker, rows = pipeline.train_ranker(data, t_label, t_test, SMALL)
    stage = pipeline.fit_stage(data, t_test, SMALL)
    return data, t_label, t_test, stage, ranker, rows


@pytest.fixture(scope="session")
def saved(trained, tmp_path_factory):
    """The trained pipeline's serving artifacts, saved to a folder."""
    import pipeline

    _, _, _, stage, ranker, rows = trained
    path = tmp_path_factory.mktemp("artifacts")
    pipeline.save(stage, ranker, rows, path, "test", SMALL)
    return path
