import numpy as np

from grad import numeric_grad, relative_error


def test_numeric_grad_matches_known_derivatives():
    x = np.array([3.0])
    g = numeric_grad(lambda v: np.exp(v[0]), x)
    assert g.shape == (1,)
    assert relative_error(g, [np.exp(3.0)]) < 1e-8, (
        f"d/dx e^x at 3 is {np.exp(3.0):.10f}, got {g[0]:.10f}: use central differences, "
        "(f(x + h) - f(x - h)) / 2h; the one-sided (f(x + h) - f(x)) / h is off by about h * f''(x) / 2"
    )
    g = numeric_grad(lambda v: np.sin(v[0]) * v[0] ** 3, np.array([0.7]))
    expected = np.cos(0.7) * 0.7**3 + np.sin(0.7) * 3 * 0.7**2
    assert relative_error(g, [expected]) < 1e-8, "d/dx sin(x) x^3 = cos(x) x^3 + 3 sin(x) x^2"
    g = numeric_grad(lambda v: v[0] ** 3, np.array([1.0]), h=0.1)
    assert abs(g[0] - 3.01) < 1e-12, (
        f"with h = 0.1, the central difference of x^3 at 1 is (1.1^3 - 0.9^3) / 0.2 = 3.01, got {g[0]!r}: "
        "use the h you're given"
    )


def test_numeric_grad_works_element_by_element_on_any_shape():
    f = lambda v: v[0] * v[1] + v[1] ** 2  # noqa: E731
    g = numeric_grad(f, np.array([2.0, 5.0]))
    assert relative_error(g, [5.0, 12.0]) < 1e-8, f"df/dx0 = x1 = 5, df/dx1 = x0 + 2 x1 = 12; got {g}"

    M = np.array([[1.0, -2.0, 0.5], [3.0, 0.0, -1.0]])
    g = numeric_grad(lambda m: np.sum(m**2) + m[1, 2] * m[0, 0], M)
    assert g.shape == (2, 3), "the gradient has the input's shape"
    expected = 2 * M
    expected[0, 0] += M[1, 2]
    expected[1, 2] += M[0, 0]
    assert relative_error(g, expected) < 1e-8, f"wrong gradient for a 2-by-3 input:\n{g}"

    g = numeric_grad(lambda v: v[0] * v[1] / 3, [3, 4])
    assert g.dtype == float and relative_error(g, [4 / 3, 1.0]) < 1e-8, (
        f"an integer input must be copied to floats first, and the gradient is a float array: "
        f"x[i] + h rounds back to x[i] in an int array, and an int gradient drops 4/3's fraction (got {g!r})"
    )


def test_numeric_grad_puts_each_element_back():
    x = np.array([1.5, -2.0, 4.0])
    before = x.copy()
    g = numeric_grad(lambda v: v[0] * v[1] * v[2], x)
    assert np.array_equal(x, before), "the caller's array must come back unchanged"
    assert relative_error(g, [-8.0, 6.0, -3.0]) < 1e-8, (
        f"df/dx0 = x1 x2 = -8, df/dx1 = x0 x2 = 6, df/dx2 = x0 x1 = -3; got {g}: "
        "restore each element before nudging the next"
    )
    w = np.array([1.0, 2.0])
    g = numeric_grad(lambda v: v @ w, w)
    assert relative_error(g, [1.0, 2.0]) < 1e-8, (
        f"the slope of v @ w at v = w is w, [1, 2]; got {g}: nudge a copy, because f may use the caller's array too"
    )
