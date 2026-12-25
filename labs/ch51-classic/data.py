"""Loading the California housing data (Chapter 51). Complete."""

import pathlib

import numpy as np

from fetch import PATH

FEATURES = ["MedInc", "HouseAge", "AveRooms", "AveBedrms", "Population", "AveOccup", "Latitude", "Longitude"]


def load_housing(path=PATH):
    """Returns (X, y): 20,640 rows of the 8 FEATURES, and the median house value in units of
    $100,000, built from the raw columns the way scikit-learn's fetch_california_housing does.

    MedInc is the median income in tens of thousands of dollars; AveRooms, AveBedrms and AveOccup
    are per household. Values of 500,001 dollars and above were recorded as 500,001, so 5.00001 is
    a ceiling, not a price. Run fetch.py first.
    """
    path = pathlib.Path(path)
    if not path.exists():
        raise FileNotFoundError(f"{path} is missing: run `uv run python fetch.py` first")
    raw = np.loadtxt(path, delimiter=",")
    lon, lat, age, rooms, bedrooms, population, households, income, value = raw.T
    X = np.column_stack([
        income, age, rooms / households, bedrooms / households, population,
        population / households, lat, lon,
    ])
    return X, value / 100_000.0
