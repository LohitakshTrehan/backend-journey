import numpy as np
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from metrics import mae, r2, rmse


def test_regression_metrics_match_scikit_learn():
    rng = np.random.default_rng(1)
    y = rng.normal(2.0, 1.0, 200)
    pred = y + rng.normal(0.0, 0.5, 200)
    assert np.isclose(rmse(y, pred), np.sqrt(mean_squared_error(y, pred))), "the square root of the mean squared error"
    assert np.isclose(mae(y, pred), mean_absolute_error(y, pred))
    assert np.isclose(r2(y, pred), r2_score(y, pred))
    assert np.isclose(r2(y, np.full(200, y.mean())), 0.0), "predicting the mean scores 0"
    assert r2(y, -y) < 0, "worse than the mean is negative"
    assert rmse([1, 2], [1, 4]) == np.sqrt(2) and mae([1, 2], [1, 4]) == 1.0, "lists work too"
    assert np.isclose(r2([1, 2, 3], [1, 2, 4]), r2_score([1, 2, 3], [1, 2, 4])), "r2 takes lists too"
