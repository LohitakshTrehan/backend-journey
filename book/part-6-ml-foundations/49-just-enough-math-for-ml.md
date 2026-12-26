# 49 · Just enough math for ML: gradients, least squares and softmax

Training a model means writing down a loss, a number that says how wrong the model is, and walking it downhill in small steps, against its gradient: the loss's slope for each of the model's weights. You'll build that loop from scratch in NumPy, check every derivative by machine, find the exact learning rate where it breaks, and train a classifier with the softmax and cross-entropy that Chapter 40's sampler and Chapter 45's fine-tune took for granted.

## You already know the other end

Part VI is optional. It opens the box Part V treated as given: what a model's weights are, and how training sets them. It starts with the little math everything after it rests on, and most of it has a frontend twin:

| On the frontend | In machine learning |
| --- | --- |
| `x += (target - x) * 0.2` in a `requestAnimationFrame` loop, easing an element toward its target | Gradient descent: each step moves the weights a fraction of the way downhill; 0.2 is the learning rate |
| A spring animation with too much stiffness, which overshoots and wobbles, or flies off | A learning rate near its limit, which zigzags, or past it, which diverges |
| `DOMMatrix.multiply()`, and CSS's `matrix(a, b, c, d, e, f)` | Matrix multiplication, `X @ w` in NumPy: every row of data times the weights at once |
| A `Float64Array`, a flat run of numbers | A NumPy array: a typed array with a shape, such as 1,000 rows by 3 columns |
| Mapping data to 0 to 1 before drawing a chart's axis | Scaling each *feature*, one column of the input data, to mean 0 and standard deviation 1 (its usual distance from the mean) before training |
| A slow, obviously correct reference implementation a test compares against | A numeric derivative that checks a gradient worked out by hand |
| Sending analytics events in batches of 32 instead of one request each | Mini-batches: a step per 32 examples instead of per example or per whole dataset |
| Chapter 40's `softmax` over one token's logits | The same softmax over a whole batch, and cross-entropy, the loss that trains it |

## Python and NumPy, for this part

Part VI's labs are in Python 3.12, because the tools of machine learning are: NumPy for arrays, scikit-learn for classic models, PyTorch for neural networks. Each lab is a folder with a `pyproject.toml` and a `uv.lock`, the same idea as `package.json` and `package-lock.json`, and `uv` plays npm's part. `uv sync` installs the pinned versions into a `.venv` folder beside the code, the way `npm ci` fills `node_modules`, and `uv run pytest` runs the tests inside it.

| JavaScript | Python with NumPy |
| --- | --- |
| `npm ci`, then `npm test` | `uv sync`, then `uv run pytest` |
| `const a = [1, 2, 3]` | `a = np.array([1.0, 2.0, 3.0])`, with `a.shape == (3,)` |
| `a.map((x) => x * 2)` | `a * 2`: arithmetic applies to every element, with no loop |
| `a.reduce((s, x) => s + x, 0)` | `a.sum()`, or `X.sum(axis=0)` for each column of a table |
| A loop of dot products over rows | `X @ w`: matrix times vector, in compiled code; `@` is Python's matrix-multiplication operator, the same as `np.matmul` |
| `rows.map((r) => r[2])` | `X[:, 2]`: column 2 of every row |
| `throw new Error(...)` | `raise ValueError(...)` |

Two habits matter more than any syntax. First, keep loops out of the arithmetic: NumPy runs `X @ w` in compiled code over the whole array, so one gradient step over 200,000 rows took about 6 ms in the lab's experiments, while 200,000 one-row steps from a Python loop took 1.4 to 1.6 seconds. Second, watch shapes. *Broadcasting* lets arrays of different shapes combine: a (1,000, 3) table minus a (3,) row of column means subtracts the means from every row. It's convenient, and it's the most common source of silent bugs, so print `.shape` whenever a result looks odd. The picture at the end of the refresher below shows such a bug.

Matrix multiplication is the operation everything here rests on, so do one by hand. Take a table `X` with the rows `[1, 2]`, `[3, 4]` and `[5, 6]`, and `w = [10, 1]`. Multiply each row by `w`, number by number, and add up: 1 × 10 + 2 × 1 = 12, then 34, then 56. Each of those is a *dot product* (Chapter 42), and `X @ w` is all three, `[12, 34, 56]`. When the right side is a table too, as in `X @ W`, each of its columns is done the same way and gives one column of the result. So shape (n, d) times (d, k) gives (n, k): the two inner sizes must match, and they disappear.

### Python notation, a refresher

Part VI's code uses this notation throughout. Each row gives the nearest JavaScript:

| Python | What it means | Nearest JavaScript |
| --- | --- | --- |
| `X @ w` | Matrix multiplication, the same as `np.matmul(X, w)`: each row of `X` times `w`, summed | A loop of dot products |
| `X.T` | `X` transposed: rows become columns, so shape (n, d) becomes (d, n) | No built-in |
| `x ** 2` | x to the power 2 | `x ** 2` |
| `X.shape`, `(3,)` | The array's size along each axis, as a tuple; `(3,)` is a tuple of one number, not a number in parentheses | No built-in |
| `X[2]`, `X[:, 2]` | Row 2; column 2 of every row (`:` alone means everything along that axis) | `X[2]`, `X.map((r) => r[2])` |
| `a[1:4]`, `a[:-1]`, `a[-1]` | A slice, from index 1 up to but not including 4; all but the last; the last | `a.slice(1, 4)`, `a.slice(0, -1)`, `a.at(-1)` |
| `X.sum(axis=0)`, `X.max(axis=-1)` | Sum down each column (axis 0, the rows, is collapsed); largest along each row (axis -1, the last) | `reduce` over rows or within each row |
| `keepdims=True` | Keep the collapsed axis with length 1, so the result still lines up with `X` for broadcasting | No built-in |
| `[f(x) for x in xs]` | A list comprehension: a new list from a loop | `xs.map(f)` |
| `for i, x in enumerate(xs):` | Each element with its index | `xs.forEach((x, i) => ...)` |
| `lambda v: v[0] * v[1]` | A one-line anonymous function | `(v) => v[0] * v[1]` |
| `def f(x, h=1e-5):` | A function with a default argument | `function f(x, h = 1e-5)` |
| `"""..."""` under a `def` | A docstring: the function's documentation, which the lab's steps quote | A JSDoc comment |
| `f"loss {loss:.3g}"` | An f-string; after the colon, a format: 3 significant digits | `` `loss ${loss.toPrecision(3)}` `` |
| `class Fit(NamedTuple):` | A small record with named fields: `fit.w`, or unpacked as `w, b, losses = fit` | A frozen object |
| `class Tfidf:`, then `def fit(self, texts):` | A class; each method takes the object first, as `self`, and `__init__` is the constructor | `class Tfidf { fit(texts) { ... } }`, with `this` |
| `def __mul__(self, other):` | Operator overloading: Python runs `a.__mul__(b)` for `a * b`, and `b.__rmul__(a)` when `a` is a plain number (Chapter 52 builds on it) | None: JavaScript can't redefine `*` |
| `@dataclass` on the line above a class or `def` | A decorator: it wraps what follows (`@dataclass` writes `__init__` from the fields); not the `@` of `X @ w` | A wrapper function, `f = wrap(f)` |
| `with np.errstate(over="ignore"):` | A block that sets something and undoes it when the block ends, even after an error: a *context manager* | `try` and `finally` |
| `raise ValueError("...")` | Throw an error | `throw new RangeError("...")` |
| `None`, `True`, `and`, `or`, `not` | No value, true, and the logic operators | `null`, `true`, `&&`, `\|\|`, `!` |
| `import numpy as np` | Import a module under a short name | `import * as np from 'numpy'` |

Here is the silent bug that a shape can cause. Take a row's own mean off each of its numbers, and what's left has to add up to 0. Press the two **Row means** buttons: both subtract the same three numbers, and only one shape does what was meant.

![The shape decides which numbers meet, not what you meant](../images/ch49-numpy-shapes.png)

*[Click here to play with this interaction](../assets/ch49-numpy-shapes/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5cd8f4d4-8e44).*

## Derivatives, and how to check one

A *derivative* is a slope: how fast a function's output changes when its input moves a tiny bit. For `f(x) = x**2`, the slope at `x` is `2 * x`: at 3, nudging `x` up by 0.001 raises `f` by about 0.006. A few rules give most derivatives you'll need: the slope of `x**k` is `k * x**(k - 1)`, the slope of a sum is the sum of the slopes, and the *chain rule* says the slope of `f(g(x))` is `f'(g(x)) * g'(x)`. (`f'` is math's short way to write the slope of `f`.) Take `(3 * x + 1)**2` at x = 1, where the inside is 4. The inside grows 3 times as fast as x, and a square at 4 grows 2 × 4 = 8 times as fast as what's squared. So the whole grows 3 × 8 = 24 times as fast as x. The chain rule is the one machine learning lives on: a model is functions inside functions, and Chapter 52 automates it as backpropagation.

A function of many inputs has a *partial derivative* for each: its slope when only that input moves. Together they form the *gradient*, a vector the same shape as the inputs, which points in the direction the function rises fastest. For `x**2 + 3 * y` at x = 2 and y = 5, it's `[4, 3]`: a tiny nudge to x raises the result by 4 times the nudge, and one to y by 3 times. Walking the opposite way lowers the function fastest, for a short distance. That's the whole idea of training.

A gradient worked out by hand is easy to get subtly wrong, and wrong gradients don't crash: training just goes worse. So check each one against a *numeric derivative*: nudge one input by a small `h` each way, and divide the change in output by the distance.

```python
slope ≈ (f(x + h) - f(x - h)) / (2 * h)
```

| Way | Formula | Error | Pros | Cons |
| --- | --- | --- | --- | --- |
| Forward difference | `(f(x + h) - f(x)) / h` | About `h * f''(x) / 2`: with `h` of 1e-5, a *relative error* (the error divided by the true slope) near 1e-5 | One extra call per input | Too inaccurate to tell a small mistake from noise |
| Central difference | `(f(x + h) - f(x - h)) / (2 * h)` | About `h**2 * f'''(x) / 6`: with `h` of 1e-5, near 1e-11 | Accurate enough to check gradients to 7 digits | Two calls per input: fine for a test, far too slow to train with |
| By hand, or by *automatic differentiation*, code that applies the chain rule for you (Chapter 52 writes it) | The formula itself | Rounding only | One pass gives every partial at once | Can be wrong without any sign, so it needs the numeric check |

In the table, `f''` is the slope of the slope, how fast `f` bends, and `f'''` is the slope of that. A forward difference is off because `f` bends on the way to `x + h`. A central difference looks equally far both ways: the bend moves both outputs by almost the same amount, so subtracting one from the other cancels it. For `x**3` at 1, where the slope is 3, an `h` of 0.1 gives 3.31 looking one way and 3.01 looking both ways.

`h` can't simply shrink forever. A float64, the kind of number JavaScript's `Number` is, holds about 16 significant digits, so `f(x + h) - f(x - h)` loses digits as `h` gets small: at 1e-12, the two outputs agree in about their first 12 digits, and subtracting leaves only the last 4. For `sin` at 1, the central difference's relative error was 2e-11 with an `h` of 1e-5, 2e-5 with 1e-12, and 3e-2 with 1e-15, where rounding swamps the slope. With central differences, an `h` near 1e-5 balances the two errors. The lab's `numeric_grad` does this for every element of an array, and its `relative_error` compares two gradients: below about 1e-7 they agree, and above 1e-2 one is wrong.

## A line through the data

The simplest model predicts a number as a weighted sum of features. For a house: price ≈ w1 × rooms + w2 × age + b. The *weights*, `w1` and `w2`, say how much each feature adds, and the *bias*, `b`, is where the price starts before any feature counts. With weights of 50,000 and -1,000 and a bias of 100,000, a house of 4 rooms that's 20 years old comes to 280,000. The real price, the number to predict, is the *target*. With *n* examples of *d* features as the rows of a table `X`, shaped (n, d), all the predictions at once are one matrix product:

```python
predictions = X @ w + b        # w has shape (d,), b is a number
```

The *loss* measures how wrong the predictions are. For numbers, the usual one is the *mean squared error*: the average of (prediction - target) squared. Squaring makes every error count as positive and punishes big misses more than small ones; the price is that a few wild outliers can dominate it (Hard problem 4 tries a loss that resists them).

Its gradient follows from the chain rule. Call each row's error `r = prediction - target`, the *residual*. The loss is `mean(r**2)`, so a change in `r` changes the loss by `2 * r / n` per row, and a change in weight `j` changes each row's `r` by that row's feature `j`. Summing over rows:

```python
r = X @ w + b - y
dw = (2 / n) * X.T @ r         # one slope per weight: each feature times the residuals, summed
db = (2 / n) * r.sum()         # the bias's feature is always 1
```

`dw` is the code's short name for the loss's gradient *with respect to* `w`: how fast the loss changes as each weight moves, with everything else held still. `X.T` is `X` transposed, turned on its side to shape (d, n), so `X.T @ r` sums each feature's values times the residuals in one product. The lab's `mse_grad` is these three lines, and its test compares them with `numeric_grad`.

The picture does that sum for four rows, one weight and no bias. The line lives among the data. The U-shaped curve lives among the weights, with one point for each value of `w`. Move **w** and compare the products under the left chart. An error counts for more the larger its feature: being 1 off at x = 4 adds four times as much as at x = 1. Then **Take a step**, which moves `w` downhill.

![The slope adds up every error, times its feature](../images/ch49-loss-slope.png)

*[Click here to play with this interaction](../assets/ch49-loss-slope/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5cd8f4d4-8e44).*

## Least squares in one step

Fitting a line to have the smallest squared errors is called *least squares*. For this loss, you don't have to walk anywhere: the lowest point is where every slope is zero, and setting the gradient to zero gives a system of linear equations, one per unknown weight: the *normal equations*. An answer you can compute directly like this, with no steps to repeat, is a *closed form*.

Add a column of ones to `X` for the bias, and call the result `A`. Put the weights and the bias in one list, `theta`, a common name for all the numbers a model learns. The residuals are then `A @ theta - y`, and the gradient is `(2 / n) * A.T @ (A @ theta - y)`. Multiply that out, and it's zero when:

```python
(A.T @ A) @ theta = A.T @ y
```

Try it on the four rows in the picture above, with one weight and no bias, where each product shrinks to a single number. Their features are 1, 2, 3 and 4, and their targets 3, 3, 7 and 7.5. So `A.T @ A` is 1 + 4 + 9 + 16 = 30, and `A.T @ y` is 3 + 6 + 21 + 30 = 60. The best `w` is 60 / 30 = 2, the bottom of the picture's curve.

There are three ways to get those weights, and two of them are the same answer computed differently:

| Way | Example | Pros | Cons |
| --- | --- | --- | --- |
| Normal equations, solved with `np.linalg.solve` | The lab's `fit_closed_form` | Exact in one step; fast while d is small (it builds a d by d matrix) | `A.T @ A` squares the problem's *condition number*, how much it magnifies rounding errors, so nearly duplicate features lose about twice as many digits; d of a million means a matrix of a trillion entries |
| Least squares on `A` itself, `np.linalg.lstsq` | The lab's `fit_lstsq` (complete) | Works from `A` with a singular value decomposition, or SVD (a way to write `A` as a product of simpler matrices, without ever forming `A.T @ A`), so it keeps the digits the normal equations lose | Slower per solve; still needs all of `X` in memory |
| Gradient descent | The lab's `gradient_descent` | Works for any loss with a gradient, on data of any size, a batch at a time; it's how every neural network trains | Many steps, and a learning rate to choose |

`np.linalg.solve(M, v)` finds the `theta` for which `M @ theta` equals `v`, by eliminating one unknown at a time, as you'd solve two equations by hand. A textbook formula uses the *inverse* instead: the matrix that undoes `A.T @ A`, as multiplying by 1/30 undoes multiplying by 30. Never invert the matrix: `np.linalg.inv(A.T @ A) @ A.T @ y` computes the same thing with more rounding and more work than `solve`.

The *condition number* measures how much a problem magnifies small errors: an input known to 16 digits, through a problem with condition number 10^8, gives an answer good to about 8. Features that nearly repeat each other make it large, because many combinations of their weights fit about equally well. With a house's size in square feet and again in square meters, the data can't say which one earned the price, so a little rounding can move a big weight from one to the other. The lab's conditioning experiment makes two features that differ only by a little noise, `eps`, with targets `y = x1 + x2 + 1` exactly, so the right weights are 1, 1 and 1:

| eps | Condition number of A | Of A.T @ A | Error, normal equations | Error, lstsq |
| --- | --- | --- | --- | --- |
| 1e-2 | 2.1e2 | 4.4e4 | 8.9e-12 | 2.0e-15 |
| 1e-4 | 2.1e4 | 4.4e8 | 2.1e-7 | 2.9e-12 |
| 1e-6 | 2.1e6 | 4.4e12 | 3.9e-4 | 6.4e-11 |
| 1e-8 | 2.1e8 | 5.4e15 | 4.7e-1 | 1.3e-9 |

At `eps` 1e-8 the normal equations miss by 0.47, and `lstsq` by about a billionth. That row's 5.4e15 isn't the square of 2.1e8: near 1e16, a float64 can't measure a condition number any larger. The number is the most the matrix stretches any direction, divided by the least it does. Here the least, its smallest eigenvalue (a word the learning-rate section explains), is lost in rounding. Real features repeat each other often: a price in dollars and in euros, a count and a log of the count. Hard problem 3 adds a small penalty on the weights, *ridge regression*, which fixes this from the other side.

## Gradient descent: walking downhill

For most models there's no closed form: no equation gives the best weights of a neural network. So training walks. Start with all weights at 0, compute the gradient, take a step against it, and repeat:

```python
w = w - lr * dw
b = b - lr * db
```

`lr`, the *learning rate*, sets the step's size. One pass over the whole dataset is an *epoch*. How much data each step looks at is the other choice:

| Way | Each step uses | Example | Pros | Cons |
| --- | --- | --- | --- | --- |
| Batch | Every row | `batch_size=None` | The true gradient; smooth, predictable progress; easy to *vectorize*, to run as one array operation with no loop | A whole pass over the data per step; data must fit in memory |
| Mini-batch | A shuffled slice, such as 64 rows | `batch_size=64` | Many steps per epoch, each cheap; the noise even helps a network out of poor spots; fits on a GPU | The gradient is an estimate, so the loss jitters and stalls a little above the best |
| Stochastic (SGD) | One row | `batch_size=1` | The cheapest step; learns from a stream | The noisiest; one step per row means a slow Python loop, and one row at a time on a processor built to work on many numbers at once |

Each epoch, shuffle the rows and cut them into batches, so every row is used once and the order differs each time. Without shuffling, data sorted by date or by label sends a run of similar batches, and the weights swing toward whatever the last run favored.

*Stochastic* means random: each step's rows are drawn by chance, so its gradient is a noisy estimate. SGD is stochastic gradient descent, and people now use the name for mini-batches too. The noise can even help. This line's loss is one smooth bowl, but a network's has dips and nearly flat stretches, where the true gradient is about 0 and a full-batch step barely moves. A noisy step keeps moving, and can wander out.

The lab's batches experiment ran all three on 200,000 rows of 10 features, on this book's 4-core cloud machine; each epoch's time is the range over three runs:

| Way | lr | Steps an epoch | Seconds an epoch | Rows read to get within 1% of the best loss | Loss after 3 epochs |
| --- | --- | --- | --- | --- | --- |
| Batch | 0.5 | 1 | 0.006 | 200,000 | 0.9979, the best |
| Mini-batch of 64 | 0.05 | 3,125 | 0.035 to 0.038 | 2,304 | 1.0064, 0.86% above |
| Stochastic | 0.001 | 200,000 | 1.40 to 1.61 | 2,124 | 1.0076, 0.98% above |

The noisy ways got within 1% after reading about 1% of the data: the rows repeat each other's lesson, and a step every 64 rows learns it sooner than a step every 200,000. But at a fixed learning rate they then bounce around the bottom instead of settling, because each batch's gradient points a little off. Shrinking the learning rate as training goes on, a *schedule*, lets them settle (Hard problem 2). On this small, clean problem, where a whole pass takes 6 ms, batch descent wins outright; on a network with millions of weights and a dataset that doesn't fit in memory, mini-batches are the only option, and Chapter 45's fine-tune used batches of 4.

## The learning rate, and the edge of divergence

The frontend line `x += (target - x) * 0.2` is gradient descent with a learning rate of 0.2, on the loss `(x - target)**2 / 2`, whose slope is `x - target`. Each frame multiplies the distance left by `1 - 0.2 = 0.8`. At a rate of 1, it lands in one step. At 1.5 the factor is -0.5: it overshoots and wobbles in. At 2 it's -1, and it bounces forever between two points. Below 2 it *converges*, closing in on the target. Past 2 it *diverges*: the distance grows each frame, and it flies off. The edge is 2 divided by the loss's *curvature*, how fast its slope changes, and that curvature is 1 here. With a curvature of c, each step multiplies the distance by `1 - lr * c`, which passes -1 when `lr` passes 2 / c.

The picture starts three rates from the same place: one below 1, one between 1 and 2, and one past 2.

![Past a learning rate of 2, every step lands farther from the bottom](../images/ch49-learning-rate.png)

A model with many weights has a curvature for every direction you can move them. For the mean squared error, they're the *eigenvalues* of one matrix, `H = (2 / n) * A.T @ A`. `H` says how the slopes change: move the weights by `v`, and the gradient changes by `H @ v`. Each eigenvalue belongs to a special direction, its *eigenvector*, along which `H` only stretches, by that eigenvalue.

Take the matrix with the rows `[2, 1]` and `[1, 2]`. It turns `[1, 0]` into `[2, 1]`, which points somewhere else, so `[1, 0]` is no eigenvector. But it turns `[1, 1]` into `[3, 3]`: an eigenvector, with eigenvalue 3. And it leaves `[1, -1]` as it is: another, with eigenvalue 1.

Along each eigenvector, a step multiplies the remaining error, the distance to the best weights, by `1 - lr * eigenvalue`, as the easing did. So batch gradient descent converges only while the learning rate is below 2 divided by the largest eigenvalue (2 / 3 for that matrix), and the lab's `max_stable_lr` computes that edge. Past it, the steepest direction grows a little every step, however flat the others are.

Two weights are enough to see it. Of the two made-up losses in the picture, the valley is 25 times as steep one way as the other, and the bowl is as steep every way. Change the **Learning rate**, and see which direction of the valley is the slow one.

![One learning rate has to suit the steep direction and the flat one](../images/ch49-narrow-valley.png)

*[Click here to play with this interaction](../assets/ch49-narrow-valley/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5cd8f4d4-8e44).*

The rates experiment ran batch descent at fractions of the edge, on 1,000 rows:

| Share of the edge | Loss after 10 epochs | Epochs to within 0.01% of the best |
| --- | --- | --- |
| 0.01 | 121.5 | Not in 5,000 |
| 0.10 | 6.33 | 1,283 |
| 0.50 | 1.22 | 255 |
| 0.90 | 2.73 | 141 |
| 0.99 | 115.5 | 390 |
| 1.01 | Diverged at epoch 350 | Never |
| 1.10 | Diverged at epoch 38 | Never |

Too small wastes time. Near the edge, the steepest direction overshoots and flips sign every step, shrinking only slowly: the weights zigzag while the loss falls slowly (at 0.99, it was still 115 after 10 epochs). Just past the edge, the loss rose every epoch from the first: at 1.01, by 2 to 4% an epoch, though the lab's guard, a millionfold rise, took 350 epochs to trip. That's the shape Chapter 45's pilot showed, where a rate of 1e-2 took validation loss from 3.56 to 17.7 in 10 steps. For a network, no one computes the eigenvalues: you try rates a factor of 10 apart on a short run, and keep the largest that falls steadily.

## Scaling the features

Features rarely share a scale: a price in thousands, a rating from 1 to 5. A column's *standard deviation* is the typical distance of its values from their mean, its spread. To compute it, square each value's distance from the mean, average the squares, and take the square root. For 2, 4, 4 and 6, the mean is 4, the squares are 4, 0, 0 and 4, their average is 2, and its square root is about 1.41. (That's the *population* standard deviation, NumPy's default. The *sample* one divides the sum by one less than the count.)

A large feature makes its direction steep. The curvature along one weight is twice the average of its feature's squares, so a feature 1,000 times as large makes its direction a million times as steep. The edge is set by the steepest direction, and every other one crawls at that edge's tiny rate. A feature far from 0 adds a flat direction: a price that always sits near 2,000 is nearly a multiple of the bias's column of ones, so raising the bias while lowering the price's weight barely changes a prediction. The ratio of the largest curvature to the smallest says how badly they disagree. The scaling experiment fitted a price around 2,000 (spread 500) and a feature around 0 (spread 1):

| Features | Edge of divergence | Largest over smallest curvature | Epochs to within 1% of the best, at 0.9 of the edge |
| --- | --- | --- | --- |
| Raw | 2.3e-7 | 7.7e7 | Not in 20,000 |
| Scaled to mean 0 and spread 1 | 0.96 | 1.09 | 19 |

The same data, refit after subtracting each column's mean and dividing by its standard deviation, went from hopeless to 19 epochs: a valley far narrower than the one pictured above became an almost round bowl. Each half fixes one problem: subtracting the mean removes the near-copy of the bias, and dividing by the standard deviation evens out the steepness. Either one alone left a ratio of about 250,000 (the mean only) or 351 (the standard deviation only). Scaling changes the weights, not the predictions: the lab's `unscale` turns weights learned on scaled features back into weights for the raw ones, by multiplying out `(x - mean) / std`.

| Scaling | Example | Pros | Cons |
| --- | --- | --- | --- |
| Standardize: `(x - mean) / std` | Prices, ages, counts | The default for gradient descent and linear models | Pulled around by extreme values |
| Min-max: `(x - min) / (max - min)` | Pixel values, 0 to 255, to 0 to 1 | A fixed range | One extreme value squeezes everything else |
| Log first, then standardize | Followers, incomes, file sizes | Tames values spread over many orders of magnitude (powers of 10): the logs of 100, 10,000 and 1,000,000 are 4.6, 9.2 and 13.8 | Needs values above 0 (`log1p`, the log of 1 + x, for counts that can be 0) |
| None | Tree models (Chapter 51) | Trees split on thresholds, and don't care about scale | Gradient descent crawls |

The means and standard deviations come from the training rows only, and become part of the model: Chapter 50 shows what goes wrong otherwise.

## Softmax and cross-entropy

Chapter 40 turned a language model's logits into probabilities with softmax: raise e to each score and divide by the total. A *classifier*, a model that picks one of k classes, such as spam or not spam, ends the same way: one logit, a raw score, per class. The lab's `softmax` works on a whole batch: each row of an (n, k) array is one example's k scores.

`np.exp(1000)` is infinite in float64, and `np.exp(-1000)` is 0, so a naive softmax returns `nan` for perfectly reasonable logits. The fix, which Chapter 40's JavaScript used too: adding the same number to every logit changes nothing, because it multiplies every `exp` and their total by the same factor. So subtract each row's largest first. Its building block, `logsumexp`, computes the log of the total, `log(sum(exp(z)))`, the same way. Subtracting that log inside `exp` divides by the total, because `exp(a - b)` is `exp(a) / exp(b)`:

```python
m = z.max()
logsumexp = m + log(sum(exp(z - m)))      # the largest term is now exp(0) = 1
softmax = exp(z - logsumexp)
```

| Logits | `exp(z) / sum` | `exp(z - max) / sum` |
| --- | --- | --- |
| 1, 2, 3 | 0.09, 0.2447, 0.6652 | 0.09, 0.2447, 0.6652 |
| 1000, 1001, 1002 | nan, nan, nan | 0.09, 0.2447, 0.6652 |
| -1000, -1001, -1002 | nan, nan, nan | 0.6652, 0.2447, 0.09 |

Temperature, from Chapter 40, is the same function on `z / temperature`.

The loss a classifier trains on is *cross-entropy*: the average, over examples, of `-log(the probability given to the true class)`. It's the model's surprise. `log` here, as in NumPy, is the natural logarithm: the power that e, about 2.718, is raised to. For a probability below 1 it's negative, and it falls without limit as the probability nears 0. The minus sign turns that into a cost, higher the less likely the model thought the truth was. A model that gave the right class 0.9 pays 0.105; one that gave it 0.5 pays 0.693; 0.01 costs 4.6, and one in a million 13.8. A model that knows nothing, giving each of k classes 1/k, pays `log(k)`, so that's where training starts. Chapter 45's "loss" was exactly this, averaged over the tokens of the answers, with a vocabulary of 262,144 classes; `exp(loss)` is the *perplexity*, the number of equally likely tokens the model is as unsure as. A loss of 2.3 is a perplexity of about 10: as unsure as a pick among 10 tokens.

Compute it with `log_softmax`, `z - logsumexp(z)`, never `log(softmax(z))`: a true class scored 1,000 below the winner has probability `exp(-1000)`, which rounds to 0, and its log is minus infinity. `log_softmax` gives -1000, and the loss stays finite.

The gradient of cross-entropy with respect to the logits is one of the cleanest results in the field:

```python
dlogits = (softmax(logits) - one_hot(labels)) / n
```

Here `one_hot(labels)` is an array of zeros with a 1 in each row's true class. The formula comes from two slopes. One row's loss is `logsumexp(z)` minus the true class's logit. The slope of `logsumexp` along each logit is that class's softmax probability, and the second part takes away 1 for the true class only. The division by n comes from averaging the rows. Each row pushes its true class's score up by how much probability was missing, and every other score down by how much it took. A *linear classifier* scores each class as the line scored the price, with that class's own weights. `W` is a table of shape (d, k), one column of weights per class, and `b` holds one bias per class. It computes `logits = X @ W + b`, and the chain rule gives `dW = X.T @ dlogits`, the same shape as the line's gradient. Step 7 trains one on three clusters of points.

Here is one row, with scores of 1, 2 and 3 for the classes A, B and C. A push is the gradient with its sign flipped, because a step goes against the gradient. Change the **True class** and watch which arrow points up. Then **Take a step**, which adds each push to its score, as a learning rate of 1 would. In training, the step changes `W` and `b`, and the scores move with them.

![The true class is pushed up by as much as the others are pushed down](../images/ch49-class-pushes.png)

*[Click here to play with this interaction](../assets/ch49-class-pushes/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5cd8f4d4-8e44).*

## From a line to a billion weights

Chapter 45's fine-tune was this chapter's loop, scaled up:

| This chapter | Chapter 45's LoRA |
| --- | --- |
| A line's 3 weights and a bias | About 4 million adapter weights, in thin matrices beside the model's own |
| Mean squared error, or cross-entropy over 3 classes | Cross-entropy over a 262,144-token vocabulary, at every token of each answer |
| A gradient by hand | A gradient by backpropagation, the chain rule automated (Chapter 52) |
| Plain gradient descent | Adam, which keeps two running averages per weight (of the gradient and of its square) and scales each weight's step by them (Hard problem 1) |
| Batches of 64 rows | Batches of 4 conversations |
| The edge of divergence, from an eigenvalue | A pilot of short runs at learning rates 10 times apart |
| Loss on all the rows | Validation loss on held-out examples, to catch memorizing (Chapter 50) |

## In production

The math is the easy part to get right in a lab and the easy part to get wrong in a service:

- **The scaling statistics are part of the model.** Fit them on the training rows, save them beside the weights, and apply the same code at serving time. A service that recomputes the mean from each request's batch, or a pipeline that scales in SQL for training and in JavaScript for serving, feeds the model numbers it never trained on. This is *training-serving skew*, and Chapter 55 monitors for it.
- **Training jobs diverge.** A loss of `nan` at step 40,000 wastes the run unless the job checks the loss as it goes (the lab's `Diverged` checks after every epoch), stops, and keeps the last good *checkpoint*, a saved copy of the weights. Teams also watch the gradient's length (the square root of the sum of its squares), and *clip* it, shrinking one that's too long to a set maximum, so one bad batch can't throw the weights far.
- **Stable math in every place probabilities are computed**, including a browser that scores on the device: a softmax without the max subtracted works in every test with small logits, and returns `nan` for the first user whose logits are large.
- **Repeatable runs.** Seed every random choice (the shuffles, the starting weights), and record the seeds and library versions with the model. Even then, float sums can differ in the last digits on other hardware, as Chapter 40 explained for hosted models.
- **Gradient checks are unit tests.** A custom loss or layer gets the lab's numeric check in its test suite, on small inputs, before any training run.

## What the lab builds

The lab is the first Python lab: `labs/ch49-math/`, with NumPy and pytest only. You write a numeric gradient, the line's gradient and its closed form, feature scaling, batch, mini-batch and stochastic gradient descent, the edge of divergence, a stable softmax and cross-entropy with their gradient, and a classifier trained with them; then five experiments print the tables above. It's two weeks, 12 to 16 hours: Steps 1 to 5 in the first, and Steps 6 to 8 and a Hard problem in the second.

## Read alongside

**Core, this week:**

- **3Blue1Brown:** from *Essence of linear algebra*, [Vectors](https://www.youtube.com/watch?v=fNk_zzaMoSs), [Linear transformations and matrices](https://www.youtube.com/watch?v=kYB8IZa5AuE) and [Matrix multiplication as composition](https://www.youtube.com/watch?v=XkY2DOUCWMU); from *Essence of calculus*, [The paradox of the derivative](https://www.youtube.com/watch?v=9vKqVkMQHKk) and [Visualizing the chain rule and product rule](https://www.youtube.com/watch?v=YG15m2VwSjA); and [Gradient descent, how neural networks learn](https://www.youtube.com/watch?v=IHZwWFHWa-w).
- **Google's Machine Learning Crash Course:** [Linear regression](https://developers.google.com/machine-learning/crash-course/linear-regression), with its pages on [loss](https://developers.google.com/machine-learning/crash-course/linear-regression/loss), [gradient descent](https://developers.google.com/machine-learning/crash-course/linear-regression/gradient-descent) and [hyperparameters](https://developers.google.com/machine-learning/crash-course/linear-regression/hyperparameters) (settings you choose, such as the learning rate, rather than numbers training learns), and [Normalization](https://developers.google.com/machine-learning/crash-course/numerical-data/normalization).
- **AlgoMaster:** its Python course's [NumPy Basics](https://algomaster.io/learn/python/numpy-basics), [NumPy Arrays](https://algomaster.io/learn/python/numpy-arrays) and [NumPy Operations](https://algomaster.io/learn/python/numpy-operations); ML System Design's [ML Loss Functions: Cross-Entropy vs MSE](https://algomaster.io/learn/ml-system-design/loss-functions-and-optimization); and its animations of [Gradient Descent](https://algomaster.io/animations/ai-ml/ml-gradient-descent), [Linear Regression](https://algomaster.io/animations/ai-ml/ml-linear-regression) and [Feature Scaling](https://algomaster.io/animations/ai-ml/ml-feature-scaling).
- **NumPy:** [the absolute basics for beginners](https://numpy.org/doc/stable/user/absolute_beginners.html) and [Broadcasting](https://numpy.org/doc/stable/user/basics.broadcasting.html).

**Go deeper:**

- **3Blue1Brown:** [Eigenvectors and eigenvalues](https://www.youtube.com/watch?v=PFDu9oVAE-g), and the whole [Essence of linear algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab) and [Essence of calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr) series.
- **AlgoMaster:** the [Optimizers](https://algomaster.io/animations/ai-ml/ml-optimizers) animation, and ML System Design's [What is Machine Learning?](https://algomaster.io/learn/ml-system-design/what-is-machine-learning).
- **Free books and notes:** *Deep Learning* (Goodfellow, Bengio and Courville), chapter 4, [Numerical Computation](https://www.deeplearningbook.org/contents/numerical.html), on overflow in softmax, conditioning and gradient descent. [*Mathematics for Machine Learning*](https://mml-book.github.io/) (Deisenroth, Faisal and Ong), a free book for whichever topic you want more of. Stanford's [CS229 lecture notes](https://cs229.stanford.edu/main_notes.pdf), section 1, which derives the normal equations. Sebastian Ruder's [An overview of gradient descent optimization algorithms](https://arxiv.org/abs/1609.04747), for momentum and Adam.
- **Tools:** [uv's documentation](https://docs.astral.sh/uv/), [pytest's getting started](https://docs.pytest.org/en/stable/getting-started.html) and [numpy.linalg.lstsq](https://numpy.org/doc/stable/reference/generated/numpy.linalg.lstsq.html).

## Lab

The lab is in `labs/ch49-math/`. Start here's Lab setup installs Python 3.12 and `uv`; then:

```bash
cd labs/ch49-math
uv sync
uv run pytest
```

`uv sync` creates `.venv/` and installs NumPy 2.5.5 and pytest 9.2.0 from `uv.lock`. The starter has these files:

- `grad.py`: `numeric_grad`, which you write; `relative_error`, complete
- `linreg.py`: `mse_grad`, `fit_closed_form`, `fit_scaler`, `unscale`, `batches`, `gradient_descent` and `max_stable_lr`, which you write; `predict`, `mse`, `with_bias`, `fit_lstsq`, `scale`, `Diverged` and `Fit`, complete
- `softmax.py`: `logsumexp`, `softmax`, `log_softmax`, `cross_entropy`, `cross_entropy_grad`, `softmax_loss_grad` and `fit_softmax`, which you write; `one_hot` and `accuracy`, complete
- `data.py`: synthetic data with known answers, complete
- `experiments.py`: complete
- three test files: 22 tests in all

All 22 tests fail at the start; after Steps 1 to 7, 3, 5, 7, 14, 15, 20 and 22 of them pass. Each step names the tests to run; `uv run pytest` runs them all.

### Step 1: a numeric gradient

Write `numeric_grad` in `grad.py`:

```python
def numeric_grad(f, x, h=1e-5):
    """The gradient of f at x by central differences.

    f takes a float array shaped like x and returns one number. For each element x[i], the slope is
    (f(x with x[i] + h) - f(x with x[i] - h)) / (2 * h). Returns a float array of x's shape.

    Work on a float copy of x: an integer array would round x[i] + h back to x[i], and the caller's
    array must come back unchanged. Put each element back before nudging the next one.
    """
    raise NotImplementedError("numeric_grad: not written yet (Step 1)")
```

```bash
uv run pytest test_grad.py
```

The first test checks the slope of `e**x` at 3 to eight digits, which a one-sided difference can't reach, and that you use the `h` you're given: with `h` of 0.1, the slope of `x**3` at 1 comes out as 3.01, the central difference's own error.

<details><summary>Hint 1: one element at a time</summary>

`np.ndindex(x.shape)` yields every index of an array of any shape, as a tuple: `(0,)`, `(1,)` for a vector, `(0, 0)`, `(0, 1)` for a table. Save `old = x[i]`, set `x[i] = old + h`, call `f`, set `x[i] = old - h`, call `f` again, then set `x[i] = old` before moving on.

</details>

<details><summary>Hint 2: copies and floats</summary>

`np.array(x, dtype=float)` makes a new float array, so the caller's array is never touched, and an integer input such as `[1, 2]` becomes `[1.0, 2.0]`. `np.asarray` wouldn't copy a float array, and when `f` uses the caller's array too, one nudge would move both. An integer array would round `old + h` back to `old`.

</details>

### Step 2: the line's gradient and its closed form

Write `mse_grad` and `fit_closed_form` in `linreg.py`:

```python
def mse_grad(X, y, w, b):
    """The gradient of mse with respect to w and b, worked out by hand.

    With r = X @ w + b - y (the residuals) and n rows: dw = (2 / n) * X.T @ r, and db = (2 / n) * the
    sum of r. Returns (dw, db): dw shaped like w, db a float.
    """
    raise NotImplementedError("mse_grad: not written yet (Step 2)")
```

```python
def fit_closed_form(X, y):
    """The least-squares weights in one step, from the normal equations.

    With A = with_bias(X), the best (w, b) solve (A.T @ A) theta = A.T @ y. Solve that system with
    np.linalg.solve (never invert the matrix), and split theta into w (all but the last) and b (the last).
    Returns (w, b), b a float.
    """
    raise NotImplementedError("fit_closed_form: not written yet (Step 2)")
```

```bash
uv run pytest test_linreg.py -k "mse_grad or closed_form"
```

The gradient test checks a 3-row example worked by hand, then compares yours with `numeric_grad` on 40 random rows. The closed-form test watches `np.linalg.solve`: it must be handed `A.T @ A` and `A.T @ y` themselves, not a QR or SVD route and no small ridge added for safety, because the conditioning experiment measures the digits these equations lose. (QR, like the SVD, writes `A` as a product of simpler matrices and avoids `A.T @ A`. Ridge is the penalty of Hard problem 3.)

<details><summary>Hint: splitting theta</summary>

`theta[:-1]` is every element but the last, and `theta[-1]` the last. Return `float(theta[-1])`, so the bias is a plain number rather than a NumPy scalar.

</details>

### Step 3: scaling

Write `fit_scaler` and `unscale`:

```python
def fit_scaler(X):
    """Each column's mean and standard deviation, from the rows given (the training rows only).

    Use the population standard deviation (np.std's default). A column that holds one value only
    (its max equals its min) gets a standard deviation of 1, so scaling it gives zeros, not a division
    by zero. Returns (mean, std), each an array with one value per column.
    """
    raise NotImplementedError("fit_scaler: not written yet (Step 3)")
```

```python
def unscale(w, b, mean, std):
    """Turns weights learned on scaled features into weights for the raw ones.

    A model trained on (X - mean) / std predicts sum(w * (x - mean) / std) + b. Multiply it out:
    the raw weights are w / std, and the raw bias is b - sum(w * mean / std). Returns (w, b).
    """
    raise NotImplementedError("unscale: not written yet (Step 3)")
```

```bash
uv run pytest test_linreg.py -k "scale"
```

<details><summary>Hint: a column of one value</summary>

In the test, `X.std(axis=0)` on a column of 200 copies of 0.1 gives about 7e-17, not 0, because the column's mean doesn't come out as exactly 0.1; on 200 copies of 2000.3 it gives about 7e-12. The same values as a 1-D array round differently, because NumPy adds up a 1-D array in pairs and a table's columns row by row: `np.std` gives exactly 0 for the 0.1s, but 4.5e-13 for the 2000.3s. No small threshold is safe, so test for a column of one value with `np.ptp(X, axis=0) == 0` (the max minus the min, which is exactly 0), and `np.where` to pick 1 there.

</details>

### Step 4: gradient descent

Write `batches` and `gradient_descent`:

```python
def batches(n, batch_size, rng):
    """The row numbers of one epoch's batches.

    batch_size None (or n or more) means one batch of every row, in order, drawing nothing from rng:
    batch gradient descent. Otherwise shuffle once with rng.permutation(n) and cut the shuffled order
    into consecutive slices of batch_size; the last may be shorter. Every row appears exactly once.
    Returns a list of integer arrays.
    """
    raise NotImplementedError("batches: not written yet (Step 4)")
```

```python
def gradient_descent(X, y, lr, epochs, batch_size=None, seed=0):
    """Fits (w, b) by gradient descent from w = zeros and b = 0.

    Make one rng = np.random.default_rng(seed) for the whole run. Each epoch, for each batch from
    batches(n, batch_size, rng), take one step: w -= lr * dw and b -= lr * db, with mse_grad on that
    batch's rows. losses starts with mse on all the rows at w = 0, b = 0; after each epoch, counting
    from 1, append mse on all the rows. If that loss isn't finite, or is more than a million times
    losses[0], raise Diverged(epoch, loss). Returns Fit(w, b, losses).
    """
    raise NotImplementedError("gradient_descent: not written yet (Step 4)")
```

```bash
uv run pytest test_linreg.py -k "batches or descent or exactly or noisy or diverged"
```

`rng` is NumPy's random-number generator: two made from the same seed draw the same shuffles. One test runs an independent gradient descent, written from these docstrings, and requires yours to land on the same weights to 12 decimal places, for batches of 32, 1 and 5: the same shuffles, the same slices, the same steps.

<details><summary>Hint 1: cutting the shuffled order</summary>

`order = rng.permutation(n)` gives the row numbers in a random order. `[order[s:s + batch_size] for s in range(0, n, batch_size)]` cuts it into slices; the last is shorter when `batch_size` doesn't divide `n`.

</details>

<details><summary>Hint 2: overflow warnings</summary>

When the loss blows up, NumPy warns `overflow encountered` before the loss becomes `inf`. Wrap the loop in `with np.errstate(over="ignore", invalid="ignore"):` to silence them: `Diverged` says it better.

</details>

### Step 5: the edge

Write `max_stable_lr`:

```python
def max_stable_lr(X):
    """The learning rate above which batch gradient descent on mse diverges, for these features.

    The loss's curvature is the matrix H = (2 / n) * A.T @ A, with A = with_bias(X). Each step
    multiplies the error along H's eigenvector of eigenvalue lam by (1 - lr * lam), so every
    direction shrinks only while lr < 2 / lam for the largest lam. Return 2 / that largest eigenvalue
    (np.linalg.eigvalsh returns them in ascending order).
    """
    raise NotImplementedError("max_stable_lr: not written yet (Step 5)")
```

```bash
uv run pytest test_linreg.py
```

`lam` is short for lambda, the Greek letter that usually stands for an eigenvalue. The test runs gradient descent at 95% of your edge, where it must converge, and at 105%, where it must raise `Diverged`.

### Step 6: softmax and cross-entropy

Write `logsumexp`, `softmax`, `log_softmax`, `cross_entropy` and `cross_entropy_grad` in `softmax.py`:

```python
def logsumexp(z, axis=-1, keepdims=False):
    """log(sum(exp(z))) along axis, without overflow.

    exp(1000) is inf in float64. Subtract each row's largest value m first: log(sum(exp(z))) equals
    m + log(sum(exp(z - m))), and now the largest term is exp(0) = 1. A logit of -inf adds nothing.
    """
    raise NotImplementedError("logsumexp: not written yet (Step 6)")
```

```python
def cross_entropy_grad(logits, labels):
    """The gradient of cross_entropy with respect to the logits: (softmax(logits) - one_hot) / n.

    Each row pushes its true class's score up and every other score down, in proportion to how much
    probability the row gave it. Returns an array shaped like logits.
    """
    raise NotImplementedError("cross_entropy_grad: not written yet (Step 6)")
```

```bash
uv run pytest test_softmax.py -k "not chain_rule and not clusters"
```

<details><summary>Hint 1: axis and keepdims</summary>

`np.max(z, axis=-1, keepdims=True)` takes each row's largest value and keeps it as a column, shape (n, 1), so `z - m` subtracts each row's own maximum by broadcasting. Without `keepdims`, the shape is (n,), and NumPy would line it up against the columns instead. To drop the kept axis at the end, `np.squeeze(out, axis=axis)`.

</details>

<details><summary>Hint 2: picking each row's true class</summary>

`logp[np.arange(n), labels]` picks one element per row: row i, column `labels[i]`. It's NumPy's *fancy indexing*, and `one_hot` uses it too.

</details>

### Step 7: a classifier

Write `softmax_loss_grad` and `fit_softmax`:

```python
def softmax_loss_grad(X, y, W, b):
    """The loss and its gradients for a linear classifier: logits = X @ W + b, loss = cross_entropy.

    By the chain rule, with G = cross_entropy_grad(logits, y): dW = X.T @ G and db = G summed over
    rows. Returns (loss, dW, db): dW shaped like W (d, k), db like b (k,).
    """
    raise NotImplementedError("softmax_loss_grad: not written yet (Step 7)")
```

```python
def fit_softmax(X, y, k, lr=0.5, epochs=200):
    """Trains a linear classifier with batch gradient descent, from W and b of zeros.

    Each epoch takes one step with softmax_loss_grad on all the rows. Returns (W, b, losses), where
    losses[e] is the loss before step e + 1 (so losses[0] is log(k)), with epochs + 1 entries: the
    last is the loss after the final step.
    """
    raise NotImplementedError("fit_softmax: not written yet (Step 7)")
```

```bash
uv run pytest
```

All 22 tests pass. The last trains on 300 points in three clusters, and needs 95% of them classified correctly.

### Step 8: run the experiments

```bash
uv run python experiments.py all
```

It prints seven tables in about 8 seconds: the learning rates, the three ways of batching, raw against scaled features, the conditioning table, softmax done both ways, softmax's temperature, and the loss for five probabilities of the true class. Copy them into `notes/ch49.md`, and compare the first five with this chapter's. Your times will differ from the cloud machine's; your losses and epoch counts shouldn't, since every random choice is seeded. The conditioning table's errors are pure rounding, so they depend on your machine's math library (on a Mac, Apple's own, Accelerate, which rounds differently): expect the same pattern, not the same digits.

## Break it

1. **Difference one way.** In `numeric_grad`, compute `(f(x + h) - f(x)) / h`. Five tests fail: two that check `numeric_grad` itself, and three that check a gradient against it. The first fails with a relative error of 5e-6 against the 1e-8 it allows. Its message: `d/dx e^x at 3 is 20.0855369232, got 20.0856373514: use central differences, (f(x + h) - f(x - h)) / 2h; the one-sided (f(x + h) - f(x)) / h is off by about h * f''(x) / 2`.
2. **Forget the max.** In `logsumexp`, compute `np.log(np.sum(np.exp(z), ...))` without subtracting the largest value. Three tests fail. `test_logsumexp_never_overflows` says `exp(1000) is inf: subtract the largest value first`; the softmax test fails with `huge logits`, because `softmax` returned `[0., 0.]` for logits of 1000 and 1001; and the cross-entropy test says `a confident wrong answer costs 1000, not inf or nan; got inf`.
3. **Step past the edge.** With your finished code, run gradient descent at 1% past the edge, on the rates experiment's data:

   ```bash
   uv run python -c "
   from data import make_line
   from linreg import gradient_descent, max_stable_lr
   X, y = make_line(1000, [2.0, -3.0, 0.5], 4.0, noise=0.5, seed=0, offset=[1.0, -2.0, 0.5], scale=[1.0, 2.0, 0.5])
   gradient_descent(X, y, lr=1.01 * max_stable_lr(X), epochs=1000)
   "
   ```

   It ends with `linreg.Diverged: diverged at epoch 350: loss 1.8e+08; lower the learning rate`. The loss rose every epoch from the first, by 2 to 4%; the guard, a millionfold rise, took 350 epochs to notice. Plot `fit.losses` from a run that stops at 100 epochs, and the climb is plain from the start.
4. **Skip the scaling.** Fit the scaling experiment's raw features at a rate that's tiny for scaled ones:

   ```bash
   uv run python -c "
   from data import make_line
   from linreg import gradient_descent
   X, y = make_line(1000, [0.003, 2.0], 5.0, noise=0.5, seed=3, offset=[2000.0, 0.0], scale=[500.0, 1.0])
   gradient_descent(X, y, lr=0.01, epochs=100)
   "
   ```

   It fails at once: `linreg.Diverged: diverged at epoch 1: loss 9.35e+11; lower the learning rate`. The price column's curvature puts the edge at 2.3e-7.

## Check

**1. Why does a numeric gradient need central differences and an `h` near 1e-5, rather than the smallest `h` possible?**

<details><summary>Answer</summary>

Two errors pull in opposite directions. The formula's own error shrinks with `h`: about `h` for a one-sided difference and `h` squared for a central one. But float64 keeps about 16 digits, so subtracting two nearly equal outputs loses digits, and that rounding error grows as `h` shrinks, like 1e-16 divided by `h`. With central differences, an `h` near 1e-5 keeps both near 1e-11.

</details>

**2. The normal equations and `lstsq` give the same answer in exact arithmetic. Why prefer `lstsq`, and when is gradient descent the better choice for a line?**

<details><summary>Answer</summary>

Forming `A.T @ A` squares the condition number, so features that nearly repeat each other lose twice as many digits: at a condition number of 2e8, the normal equations missed by 0.47 and `lstsq` by 1e-9. Gradient descent wins when there are too many features for a d by d matrix, when the data doesn't fit in memory and arrives in batches, or when the loss isn't squared error, so there's no closed form at all.

</details>

**3. Your training loss falls for 300 steps, then jumps to `nan`. What happened, and what do you try first?**

<details><summary>Answer</summary>

Most likely the learning rate is just past the edge for a steep direction that started with almost none of the error. It grows by a small factor each step, hidden while the other directions shrink, until it overwhelms them. On the rates experiment's data at 1.01 of the edge, a start with almost no error along the steepest direction fell for hundreds of epochs (about 200 to 600 in the sandbox, the fewer the more error it began with there), then climbed. In a network the curvature also changes as the weights move, so a rate that was safe early can be past the edge later. Lower the rate, by a factor of 2 or 10. Check for unscaled features, which make one direction steep, and for a bad batch, such as a row with a huge value. Clip the gradient's length, and keep checkpoints so the run can resume from before the jump.

</details>

**4. Why does training a classifier start at a loss of `log(k)`, and what would a loss of 0 mean?**

<details><summary>Answer</summary>

With all weights at 0, every logit is 0, softmax gives each of the k classes 1/k, and the loss is `-log(1/k) = log(k)`: 1.099 for 3 classes. A loss of 0 means probability 1 on the true class of every training example, which on real data usually means memorizing, not learning: the validation loss tells which.

</details>

**5. A teammate scales features with the mean and standard deviation of each day's batch, in both training and serving. What goes wrong?**

<details><summary>Answer</summary>

The model learns weights for features measured against the training data's statistics. On a day whose mean differs, the same raw value scales to a different number, so the model sees a shifted input and its predictions move, though nothing about the case changed. Small batches make it worse, and a batch of one has a standard deviation of 0. Fit the statistics once on the training rows, save them with the model, and use those everywhere.

</details>

## Hard problems

**1. Momentum and Adam.** Add two options to a copy of `gradient_descent`. `momentum` keeps a running sum, `v = 0.9 * v + gradient`, and steps by `lr * v`. `adam` keeps running averages of the gradient, `m = 0.9 * m + 0.1 * gradient`, and of its square, `s = 0.999 * s + 0.001 * gradient**2`. Both start at 0, so early on they're too small: at step t, counting from 1, use `m / (1 - 0.9**t)` and `s / (1 - 0.999**t)` instead. Then step by `lr` times the first, divided by the square root of the second plus 1e-8, which avoids dividing by 0. Run plain descent, momentum and Adam on the scaling experiment's features three ways: raw, divided by their standard deviation only, and fully scaled. Done when your write-up has a table of each one's epochs to within 1% of the best loss, at its best rate, and says which problem each one fixes.

<details><summary>Answer</summary>

Momentum builds up speed along a direction that keeps pointing the same way, and cancels along one that zigzags, so it helps when the curvatures differ moderately. On the features divided by their standard deviation only, where the largest curvature is 351 times the smallest, it took about 60 epochs in the sandbox, against plain descent's 533.

Adam divides each weight's step by the size of its own recent gradients, so a steep weight and a flat one take similar steps. On the raw features, where neither of the others got within 1% in 20,000 epochs, it got there in about 3,800, at a rate of 0.01. Adam evens out each weight's scale, but not the strong correlation between the bias and a feature centered at 2,000.

Scaling beat them both: on the fully scaled features, plain descent took 2 epochs, at half the edge. Momentum took 38 and Adam 60, at the best rates tried, because a nearly round bowl leaves them nothing to fix, and they overshoot.

</details>

**2. A schedule.** Give `gradient_descent` a schedule: the rate at step t is `lr / (1 + t / tau)`. Done when, on the batches experiment's data, mini-batches of 64 end 5 epochs within 0.1% of the best loss, and your write-up shows the constant rate failing to, with both curves.

<details><summary>Answer</summary>

Each mini-batch's gradient is the true one plus noise, and a constant rate keeps taking full-size steps in the noise's direction, so the weights wander in a region around the best ones. A falling rate shrinks the wandering. In the sandbox, at 0.05, the constant rate ended its five epochs between 0.5% and 1.9% above the best, and `0.05 / (1 + t / 1000)` ended 0.03% above. Large models use a *warmup*, a rate that climbs from near 0 over the first steps, then a slow decay, for the same reason, plus stability at the start.

</details>

**3. Ridge regression.** Add an *L2 penalty*, a cost on the sum of the weights' squares (an L1 penalty would add up their absolute values): minimize `mse + lam * sum(w**2)`, not penalizing the bias. Derive the new gradient and closed form, check the gradient numerically, and rerun the conditioning experiment. Done when your table shows the error at `eps` 1e-8 with `lam` of 1e-6, and your write-up says what the penalty does to two identical columns.

<details><summary>Answer</summary>

The gradient gains `2 * lam * w`, and the normal equations become `(A.T @ A / n + lam * I) @ theta = A.T @ y / n`, with the identity's corner for the bias set to 0. (The *identity*, `I`, is the matrix with ones on its diagonal and zeros elsewhere.) Adding `lam` to the diagonal lifts the smallest eigenvalue, so the condition number can't explode: in the sandbox it fell from 5.4e15 to 2.1e6, and the weights came out within 5e-7 of 1, 1 and 1. With two identical columns, any pair of weights adding to 2 fits equally well; the penalty picks the pair with the smallest squares, an equal split. Chapter 50 uses the same penalty on logistic regression, where it fights overfitting.

</details>

**4. A loss that resists outliers.** Write the *Huber* loss: half the squared residual up to `delta`, and a straight line beyond it. Work out its gradient, check it with `numeric_grad`, and fit a line by gradient descent to data where 5% of the targets are 40 too high. Done when your table compares the weights from squared error and from Huber with the true ones.

<details><summary>Answer</summary>

The squared error's gradient grows with the residual, so a target 40 off pulls 40 times as hard as one 1 off, and 5% of such rows drag the line toward them. Huber's gradient is the residual clipped to between `-delta` and `delta`, so an outlier pulls no harder than a moderate miss. In the sandbox, on 1,000 rows with `x` drawn from a standard normal (the bell curve with mean 0 and standard deviation 1), noise of 0.5 and true weights 2 and 1 (seed 0), each target was raised by 40 with probability 0.05, drawn last. Squared error fitted 2.20 and 3.05, and Huber with `delta` of 1 fitted 2.04 and 1.05. Which rows are raised decides where squared error's line lands: other picks of 5% gave slopes from 1.4 to 2.6, while Huber's stayed within 0.06 of 2.

</details>

**5. Two classes.** Logistic regression, Chapter 50's model, predicts `p = sigmoid(z) = 1 / (1 + exp(-z))` for one logit `z`, with the loss `-(y * log(p) + (1 - y) * log(1 - p))`. Show, in a test, that it equals your `cross_entropy` on the logits `[0, z]` with label `y`, and that its gradient with respect to `z` is `p - y`. Done when the test passes for `z` from -800 to 800 without warnings.

<details><summary>Answer</summary>

Softmax of `[0, z]` gives class 1 the probability `exp(z) / (1 + exp(z))`, which is `sigmoid(z)`: two-class softmax is the sigmoid, and its cross-entropy is the logistic loss. The gradient with respect to `z` is softmax minus the one-hot label, `p - y`. The trap is `log(sigmoid(z))` at `z` of -800: `sigmoid` rounds to 0, and its log is minus infinity. Write it as `-logaddexp(0, -z)` (NumPy's stable `log(exp(a) + exp(b))`), which is the log-sum-exp trick again. The sigmoid itself needs the same care: `1 / (1 + np.exp(-z))` at `z` of -800 computes `exp(800)`, which overflows with a warning, while `np.exp(-np.logaddexp(0, -z))` doesn't.

</details>

## Write-up

In `notes/ch49.md`, write three things. First, the training loop in your own words, as a numbered list: loss, gradient, step, epoch, and where the learning rate's edge comes from. Second, your experiment tables, with one sentence under each on what surprised you. Third, one place in your own frontend work where an easing, a spring or a batching loop behaves like gradient descent, and what its learning rate is.

## At work

Find a model your product uses: ranking, spam, suggestions, autocomplete, or a hosted language model.

1. Find what it predicts, and the loss it was trained on.
2. Find where its input features are scaled or normalized, and whether training and serving run the same code to do it.
3. If you can, find its training job's monitoring: does a `nan` loss stop the job and alert someone?

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find training and serving computing a feature differently, raise it through your team's usual channel, never in this repo.
