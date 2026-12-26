# 51 · Classic models: regression, trees and boosting

For tables of numbers, the models that win are still trees: one tree is a readable list of questions, a forest averages away its mistakes, and boosting adds small trees that each fix what the others got wrong. You'll build a decision tree, gradient boosting on top of it and k-means clustering from scratch, match scikit-learn's to many decimal places, then use the libraries on 20,640 California neighborhoods.

## You already know the other end

| On the frontend | In machine learning |
| --- | --- |
| A feature flag's rules: if country is IN and plan is free, then variant B | A decision tree: questions about one feature at a time, ending in a leaf with an answer |
| CSS breakpoints: `@media (max-width: 768px)` | A split: "is MedInc, the median income, at most 5.04?", a threshold on one feature |
| Timing a page five times and taking the median | A random forest: many slightly different trees, averaged |
| A hotfix on top of last week's release, fixing what it got wrong | Boosting: each new tree fits what the trees before it still miss |
| Grouping sessions into cohorts by behavior, with no labels | Clustering: k-means finds groups of similar rows by itself |
| Which component made the bundle bigger? Remove it and measure | Permutation importance: shuffle one feature and measure how much worse the model gets |

## The data, and a baseline first

The lab's data is California housing: 20,640 block groups, the smallest areas for which the census published sample data, from the 1990 census, assembled by Pace and Barry and published in 1997. Each row has 8 features: the median income (`MedInc`, in tens of thousands of dollars), the median house age, average rooms, bedrooms and occupants per household, the population, and the latitude and longitude. The target is the median house value, in hundreds of thousands of dollars. `fetch.py` downloads the same archive scikit-learn's `fetch_california_housing` uses, and checks two SHA-256 hashes, the archive's and the data file's. The table's last column is each feature's *correlation* with the target, a number from -1 to +1 that says how closely the two follow a straight line. At +1 all the points lie on a rising line, at -1 on a falling one, and at 0 there's no straight-line pattern at all. It misses every other pattern: AveOccup, the average number of people per household, scores -0.02, yet the forest later in this chapter leans on it.

| Column | Min | Median | Max | Correlation with the value |
| --- | --- | --- | --- | --- |
| MedInc | 0.50 | 3.53 | 15.00 | +0.69 |
| HouseAge | 1 | 29 | 52 | +0.11 |
| AveRooms | 0.85 | 5.23 | 141.91 | +0.15 |
| AveOccup | 0.69 | 2.82 | 1,243.33 | -0.02 |
| Latitude | 32.54 | 34.26 | 41.95 | -0.14 |
| Value (target) | 0.15 | 1.80 | 5.00001 |  |

Two oddities matter. Some averages are absurd, such as 1,243 people per household, from block groups with few households, so a feature's maximum can be far from its typical value. And 965 block groups, 4.7%, have a value of exactly 5.00001: every value of $500,001 or more was recorded as $500,001 (27 more sit at exactly 5.0). That's a *censored* target, a ceiling, not a price, and no model trained on it will predict a house worth a million.

Before any model, measure the baselines. Predicting the training mean for every test row gives an RMSE (*root mean squared error*, a typical miss) of 1.129, or about $112,900, and Chapter 49's linear regression gets 0.727. Anything more complex has to beat those, or it isn't worth its cost. The table has three ways to say how good a model is. R squared, the last, compares the two baselines directly: `1 - 0.727**2 / 1.129**2 = 0.585`, so the line removes 58.5% of the squared error that guessing the mean leaves.

| Measure | Formula | Pros | Cons |
| --- | --- | --- | --- |
| RMSE | The square root of the mean squared error | In the target's units; lowest where the squared error, the loss most regression models train on, is lowest | A few big misses dominate it |
| MAE | The *mean absolute error*: the average miss, ignoring its sign | In the target's units; every miss counts by its size | Harder to train on directly: its slope is as steep for a tiny miss as for a huge one, and flips at 0, so gradient descent's steps don't shrink near the answer |
| R squared | 1 minus the squared error over the error of predicting the mean | Unitless: 0 is the mean, 1 is perfect | Says nothing about the size of a miss in dollars |

## Decision trees

A tree asks one question at each node, starting at the top one, its *root*: "is feature f at most t?" Rows that answer yes go left, the rest go right, until they reach a leaf, which predicts the mean target of the training rows that landed there. To grow one, try every feature and every threshold between two neighboring values, and keep the split that lowers the squared error the most. For a node with n rows summing to s, split into sides with `n_left`, `s_left` and `n_right`, `s_right` rows and sums, that reduction is:

```python
gain = s_left ** 2 / n_left + s_right ** 2 / n_right - s ** 2 / n
```

The formula comes from a shortcut. When rows predict their own mean, their squared errors add up to `sum(y ** 2) - s ** 2 / n`. A split changes no `y`, so `sum(y ** 2)` is the same before and after and cancels out. What's left is the three terms above.

Here is that search on one feature and eight neighborhoods. Slide the **Threshold** and watch the sticks, each point's distance from its side's mean: the gain is how much smaller the sum of their squares is than with no split, when all eight share one mean. A real tree tries every feature this way, and every gap between values; on the 16,512 training rows, the winner was income at 5.04.

![The best threshold is the one that leaves the smallest errors](../images/ch51-best-threshold.png)

*[Click here to play with this interaction](../assets/ch51-best-threshold/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7a0239c9-3e1d).*

Sort the rows by a feature once, and running sums give every threshold's gain in one pass: moving the threshold past one more row only takes that row's target from `s_right` and adds it to `s_left`. Then split, and repeat on each side. The search is *greedy*: it takes the best split now, and never checks whether a worse one would allow two better ones below it, because trying every whole tree would take far too long. The clearest case is a target that's 1 only when two yes-or-no features differ. If every combination is equally common, neither question alone lowers the error, so the lab's tree stops at one leaf, though two questions would fit the target exactly. (scikit-learn's tree makes a split even when it gains nothing, so it gets there.)

For classes, the same search lowers *Gini impurity* instead: 1 minus the sum of each class's share squared, 0 for a node of one class. It's the chance that two random draws from the node, the first row put back before the second, differ in class. For 8 spam and 2 ham that's `1 - (0.8**2 + 0.2**2) = 0.32`, and for an even mix 0.5. A tree needs no scaling, since a threshold doesn't care about units, and it finds *interactions*, effects that need two features together, as long as its first question helps by itself: a split on income, then on location, is "rich and coastal".

Here is the same search on the 16,512 training rows, stopped at *depth* 2: no more than two questions on the way from the top to a leaf. The questions are in blue, and the first is the 5.04 from above.

![A depth-2 tree asks only about income, and predicts four price levels](../images/ch51-tree.png)

The depth-2 tree asked only about income, three times: it's the strongest single signal. Deeper trees keep splitting until each leaf is small, and that's where they go wrong. The depth experiment lets a leaf hold one row, so its depth-8 tree differs a little from the models experiment's, whose leaves need 5:

| `max_depth` | Leaves | Training RMSE | Test RMSE |
| --- | --- | --- | --- |
| 1 | 2 | 0.963 | 0.940 |
| 2 | 4 | 0.860 | 0.850 |
| 4 | 16 | 0.743 | 0.757 |
| 6 | 64 | 0.658 | 0.689 |
| 8 | 244 | 0.567 | 0.648 |
| 10 | 791 | 0.464 | 0.655 |
| 15 | 5,662 | 0.211 | 0.712 |
| No limit (depth 37) | 15,800 | 0.000 | 0.728 |

Training error falls forever; test error falls until depth 8, then rises. With no limit, the tree gives almost every training row its own leaf and memorizes it exactly. That's Chapter 50's bias and variance again, in one knob: a shallow tree can't fit the pattern (bias), and a deep one fits the noise too (variance). A depth limit (`max_depth`), or a minimum number of rows per leaf (`min_samples_leaf`), stops the memorizing.

The lab's tree matches scikit-learn's on the tests' data to 10 decimal places. On the housing data, the models experiment's depth-8 tree (`min_samples_leaf=5`) differs on 2 of 20,640 predictions: scikit-learn stores features as 32-bit floats, so its thresholds sit a hair away from ours, and a row on the edge lands on the other side. Round the features to 32 bits first, and none differ. Trees with one-row leaves differ more, 46 rows at depth 10: when two splits gain the same, scikit-learn keeps the first in a random order of the features, and ours the lower feature.

## Many trees: forests and boosting

One tree is unstable: change a few training rows and the top split can change, and everything below it. A model made of many smaller ones is an *ensemble*, and two ways of combining trees fix that from opposite sides:

| Model | How it works | Example | Pros | Cons |
| --- | --- | --- | --- | --- |
| One tree | Questions down to a leaf | The depth-2 tree above | Readable; fast; no scaling | High variance deep, high bias shallow |
| Random forest | Many deep trees, each on a bootstrap sample of the rows (drawn with replacement) and a random subset of features at each split; predictions averaged | `RandomForestRegressor(n_estimators=200, max_features="sqrt")` | Hard to get wrong; little tuning; trees train in parallel | Large to store; averaging can't fix a bias all trees share |
| Gradient boosting | Shallow trees in sequence, each fit to what the sum so far misses | The lab's `fit_boosting`, `GradientBoostingRegressor` | Usually the most accurate on tables | Sequential; needs a learning rate and a stopping point; can overfit |
| Histogram boosting | Boosting on features bucketed into bins, at most 255 or 256 by default | `HistGradientBoostingRegressor`, LightGBM, XGBoost | Tens of times faster on large data; handles missing values (each split learns which side they go) | Bucketing loses a little precision |
| Linear model | A weighted sum | Chapter 49's line | Fast; *extrapolates* (predicts beyond the values it trained on); easy to explain | Misses interactions and curves unless you build them as features |

A forest lowers variance: its trees overfit in different directions, and the average cancels much of it. Averaging only cancels mistakes the trees don't share, so a forest makes its trees differ, in two ways. First, each trains on a *bootstrap sample*: as many draws as there are rows, each from all of them, so some rows come up twice or more, and about 37% never do. That alone is *bagging*, short for bootstrap aggregating. Second, each split may choose only among a few features, picked at random.

Boosting lowers bias: start from the mean, fit a small tree to the *residuals* (the target minus the prediction so far), add a fraction of it (the learning rate), and repeat. For squared error, the residuals are the negative gradient of the loss, so each tree is a step of Chapter 49's gradient descent, taken in the space of functions instead of weights. To see it, take half the squared error of one row, `(y - F) ** 2 / 2`. Its slope with respect to the prediction F is `F - y`, so downhill is `y - F`: the residual. Chapter 49 moved weights downhill. Boosting has none, so it moves the predictions themselves, and each step is one small function, a tree. A tree answers for any row, so the step also carries over to rows it never trained on. That's the whole of the lab's `fit_boosting`:

```python
F = mean(y)
for each tree:
    tree = fit_tree(X, y - F, max_depth=3)
    F = F + learning_rate * predict(tree, X)
```

The picture runs that loop on the eight neighborhoods from the threshold picture. The blue steps are the next tree, fitted to the errors. Press **Add a tree**: half of each blue step is added to the line above, and the mean squared error falls, though a single point's error can grow. **Remove the last** takes it out again.

![Each new tree is fitted to the errors, not to the values](../images/ch51-boosting.png)

*[Click here to play with this interaction](../assets/ch51-boosting/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7a0239c9-3e1d).*

The models experiment ran each on the same random 80/20 split; fit seconds are the range over three runs on the sandbox's 4-core CPU:

| Model | Test RMSE | Test MAE | Test R squared | Fit seconds |
| --- | --- | --- | --- | --- |
| The training mean | 1.129 | 0.893 | 0.000 | 0.00 |
| Linear regression | 0.727 | 0.529 | 0.585 | 0.01 |
| Our tree, depth 8 | 0.644 | 0.445 | 0.674 | 0.13 |
| Bagging: 200 trees, every feature at every split | 0.502 | 0.325 | 0.802 | 3.9 to 4.2 |
| Random forest: 200 trees, 2 of the 8 features at each split | 0.490 | 0.327 | 0.812 | 1.3 to 1.4 |
| Our boosting, 300 trees of depth 3 | 0.484 | 0.330 | 0.816 | 11.0 to 12.0 |
| scikit-learn's `GradientBoostingRegressor`, the same | 0.484 | 0.330 | 0.816 | 9.3 to 9.6 |
| `HistGradientBoostingRegressor`, defaults | 0.470 | 0.314 | 0.827 | 0.24 to 0.25 |
| The same, up to 1,000 rounds with early stopping (172 used) | 0.458 | 0.304 | 0.835 | 0.32 to 0.49 |

The single trees used `min_samples_leaf=5`, the forests 2, and the boostings 1. scikit-learn's `RandomForestRegressor` considers every feature at every split unless told otherwise, which is plain bagging. With `max_features="sqrt"`, each split gets a random 2 of the 8 (the square root of 8, rounded down), which scored better and fit three times faster. The lab's boosting matched scikit-learn's to the last digit shown, and was only a little slower: both sort every feature at every node. The histogram version sorts nothing. It cuts each feature's values into at most 255 *bins* once, each a range of neighboring values, then counts per bin, which made it 20 to 40 times faster here, over several runs. It was also more accurate, with different settings: it grows each tree leaf by leaf, splitting the most useful leaf next, up to 31 leaves, where ours grew 8 leaves level by level. Its `early_stopping` holds out 10% of the training rows and stops adding trees once their error stops falling: the boosting version of Chapter 50's validation set. With more than 10,000 training rows it's on by default, so the defaults row held out 10% too, and used all 100 rounds it was allowed, one tree a round; the second row raised the cap to 1,000. On tables like this one, histogram boosting is the usual first choice, from scikit-learn or from a library of its own, [XGBoost](https://xgboost.readthedocs.io/en/stable/) or [LightGBM](https://lightgbm.readthedocs.io/en/stable/); a 2022 study found tree ensembles still beat deep learning on most such tables (Go deeper).

## Which features matter

A model that matters gets asked "why?" Two common answers disagree. *Impurity importance* adds up how much each feature's splits lowered the error during training. *Permutation importance* shuffles one feature's column in the test set and measures how much worse the model gets. The importance experiment trained 200 trees with scikit-learn's `RandomForestRegressor` at its defaults (every feature at every split, so bagging, with one-row leaves allowed), plus a ninth column of random numbers:

| Feature | Impurity importance (training) | Permutation importance (test R squared lost) |
| --- | --- | --- |
| MedInc | 0.521 | 0.808 |
| AveOccup | 0.136 | 0.209 |
| Latitude | 0.087 | 0.430 |
| Longitude | 0.085 | 0.333 |
| HouseAge | 0.053 | 0.069 |
| AveRooms | 0.044 | 0.022 |
| AveBedrms | 0.028 | 0.010 |
| Population | 0.028 | 0.011 |
| Noise (random) | 0.018 | -0.000 |

The first column is each feature's share of all the error the splits removed, so it adds up to 1. The second is how far R squared fell. The forest scored 0.80 on the test set, so losing 0.81 with MedInc shuffled left it no better than guessing the mean.

Impurity importance gave the random column 0.018, two thirds of what Population and AveBedrms got: deep trees split on noise to fit training rows, and get credit for it. Permutation importance, on held-out rows, gave the noise nothing. It also ranked location far higher: shuffle latitude and the model loses 0.43 of R squared. Two traps remain in both kinds. Correlated features share the credit (in Hard problem 5, a near-copy of MedInc cuts its permutation importance from about 0.8 to about 0.15), and importance says what the model uses, not what causes prices.

## A random split can still leak

Neighboring block groups are alike. With a random split, almost every test row has neighbors in training, so the model can rely on location like a lookup table. Holding out whole areas, cells of half a degree of latitude by half a degree of longitude, tests what a model would do somewhere new. The geography experiment did both with `HistGradientBoostingRegressor` and its defaults:

| Seed | Test set | Test RMSE | Test R squared |
| --- | --- | --- | --- |
| 0 | Random rows | 0.470 | 0.827 |
| 0 | Whole areas held out | 0.487 | 0.765 |
| 1 | Random rows | 0.475 | 0.833 |
| 1 | Whole areas held out | 0.566 | 0.786 |
| 2 | Random rows | 0.459 | 0.838 |
| 2 | Whole areas held out | 0.493 | 0.770 |

New areas were harder every time. R squared also depends on how spread out each test set's prices are, so it can rise between seeds while the error does too: from seed 0 to seed 1, the held-out areas' RMSE rose from 0.487 to 0.566, and their R squared from 0.765 to 0.786. This is Chapter 50's copies, in space: when rows are related, by user, by time or by place, split by the relation, or the test set flatters the model.

## Clustering with k-means

Everything so far learned from labels: *supervised* learning. *Clustering* finds groups without them, which is *unsupervised* learning. k-means picks k centers, assigns every row to its nearest center, moves each center to the mean of its rows, and repeats until no row changes center. That loop is *Lloyd's algorithm*, the lab's `lloyd`. It lowers the *inertia*, the total squared distance from rows to their centers, at every step. Assigning gives each row its nearest center, and the mean is the point with the smallest total squared distance to its rows, which is why a tree's leaf predicts it too. There are only so many ways to assign the rows, so it always stops, but only at a *local minimum* that depends on the start: a result neither step can improve, though a better one may exist. *k-means++* starts well: the first center is a random row, and each next one is drawn with probability proportional to its squared distance from the nearest center so far. A row three times as far is nine times as likely, so the centers spread out. Running several starts and keeping the lowest inertia does the rest.

The picture opens where **Start B** stopped, at a local minimum: neither assigning nor moving lowers the inertia any further, though better groups exist. Press **Start A** and step through it with **Next**, then do the same with **Start B**. The rules are the same, and only the first three centers differ.

![k-means always stops, but not always at the best groups](../images/ch51-k-means.png)

*[Click here to play with this interaction](../assets/ch51-k-means/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7a0239c9-3e1d).*

The clusters experiment ran it on each block group's latitude and longitude:

| k | Our inertia | scikit-learn's inertia |
| --- | --- | --- |
| 2 | 26,624 | 26,624 |
| 3 | 18,287 | 18,287 |
| 4 | 14,263 | 14,263 |
| 5 | 10,340 | 10,340 |
| 6 | 8,022 | 8,022 |
| 8 | 6,044 | 6,047 |
| 10 | 4,783 | 4,785 |

The two agree up to k of 6. Above that, scikit-learn's k-means++ draws 2 + int(ln k) candidates for each new center and keeps the one that lowers inertia most, so its starts, and sometimes its result, differ. Inertia always falls as k grows, so the lowest is no guide. One guide is the *elbow*, the k where adding a center stops paying much. Here the third center removed 8,337, the fourth 4,024, the fifth 3,923 and the sixth 2,318, and the next two about 989 each, so the bend is around 5 or 6, and a soft one. Another guide is the number of groups a product can use.

With 5, k-means found five regions, named here by their biggest cities, though the borders are rough. They are Los Angeles (8,973 block groups, centered at 34.02, -118.14), the Bay Area with Sacramento (6,765), San Diego with the inland desert (2,174), the Central Valley (1,716) and the north (1,012). Their mean values were 2.31, 2.25, 1.78, 1.11 and 0.95, though it never saw a price. All 8 features together need Chapter 49's scaling, because k-means compares distances: unscaled, with k of 4, it only cut the population, the feature with the largest numbers, into four ranges. Scaled to mean 0 and spread 1, the same algorithm put one block group in a cluster of its own, the one with 1,243 people per household: squared distance lets one outlier claim a center. That block group is 119 standard deviations from the average household size, and squaring turns that into about 14,000, nearly 9% of the squared distances from the mean of all 20,640 block groups, added up.

| Method | Example | Pros | Cons |
| --- | --- | --- | --- |
| k-means | Regions from latitude and longitude | Fast; simple; centers are easy to explain | You choose k; assumes round clusters of similar size; outliers pull centers |
| Hierarchical | Merge the two closest groups, again and again, into a tree of groups | No k up front; shows groups within groups | Slow beyond tens of thousands of rows |
| [DBSCAN](https://scikit-learn.org/stable/modules/clustering.html#dbscan) (density-based spatial clustering of applications with noise) | Dense regions are clusters; sparse points are noise | Any shape; finds outliers; no k | Needs one density setting (how many neighbors, within what distance) that suits every region |
| Gaussian mixture | Each cluster is a *Gaussian*, a bell curve in several dimensions: an oval cloud, densest at its center, with its own spread | Clusters of different shapes; a probability per cluster | Slower; can fail to converge |

## In production

- **Trees serve fast, and big.** A prediction walks one path per tree, a handful of nodes, cheap enough for a request path, but a few hundred trees of up to 31 leaves is a file to version and load. Many teams export them to a portable format such as ONNX, Chapter 43's file format for trained models (Chapter 55's Hard problem 1).
- **The same features, the same way.** "Average rooms per household" must be computed at serving time exactly as in training, from the same source and with the same handling of a household count of zero: training-serving skew again.
- **Trees don't extrapolate.** A tree predicts the mean of some training leaf, so it can't predict above the highest value it saw: here, never above $500,001, and neither can a forest, which averages trees. Boosting adds trees' outputs, so it can overshoot a little, but it can't follow a trend past the data either. A linear model extrapolates, often badly. Know which you have when inputs drift past the training range.
- **Watch the inputs.** Incomes rise every year, so a model trained on old data meets values it never saw, and its accuracy decays without any error. Monitor each feature's distribution against training, which Chapter 55 builds, and retrain on a schedule.
- **Explanations.** A single tree is its own explanation. For a forest or boosted trees, permutation importance explains the model as a whole; per-prediction explanations, such as [SHAP](https://shap.readthedocs.io/en/latest/) values, explain one decision, which regulated products often need. SHAP (SHapley Additive exPlanations) splits the gap between one prediction and the average prediction among the features. For a made-up house priced $60,000 above the average, income might add $75,000 and age take off $15,000.

## What the lab builds

The lab is `labs/ch51-classic/`, in Python with NumPy and scikit-learn. You write the regression metrics, the split search with Gini and squared error, a tree that grows and predicts, gradient boosting on that tree, and k-means with k-means++, each checked against scikit-learn; then six experiments print this chapter's tables from the real data. It's two weeks, 12 to 16 hours: Steps 1 to 3 in the first, and Steps 4 to 6 and a Hard problem in the second.

## Read alongside

**Core, this week:**

- **Google's Decision Forests course:** [Decision trees](https://developers.google.com/machine-learning/decision-forests/decision-trees), [Random forests](https://developers.google.com/machine-learning/decision-forests/random-forests) and [Gradient Boosted Decision Trees](https://developers.google.com/machine-learning/decision-forests/intro-to-gbdt); and the Clustering course's [Introduction to clustering](https://developers.google.com/machine-learning/clustering) and [Advantages and disadvantages of k-means](https://developers.google.com/machine-learning/clustering/kmeans/advantages-disadvantages).
- **AlgoMaster ML System Design:** [Common ML Algorithms and When to Use Each](https://algomaster.io/learn/ml-system-design/common-ml-algorithms) and [Ensembles: Bagging, Boosting and Stacking](https://algomaster.io/learn/ml-system-design/ensemble-methods); and the animations of a [Decision Tree](https://algomaster.io/animations/ai-ml/ml-decision-tree), a [Random Forest](https://algomaster.io/animations/ai-ml/ml-random-forest), [Gradient Boosting](https://algomaster.io/animations/ai-ml/ml-gradient-boosting) and [K-Means](https://algomaster.io/animations/ai-ml/ml-kmeans).
- **StatQuest** (Josh Starmer): [Decision and Classification Trees, Clearly Explained](https://www.youtube.com/watch?v=_L39rN6gz7Y), [Gradient Boost Part 1: Regression Main Ideas](https://www.youtube.com/watch?v=3CC4N4z3GJc) and [K-means clustering](https://www.youtube.com/watch?v=4b5d3muPQmA).

**Go deeper:**

- **scikit-learn's user guide:** [Decision Trees](https://scikit-learn.org/stable/modules/tree.html), [Ensembles](https://scikit-learn.org/stable/modules/ensemble.html), [Clustering](https://scikit-learn.org/stable/modules/clustering.html) and [Permutation feature importance](https://scikit-learn.org/stable/modules/permutation_importance.html).
- **AlgoMaster:** the [Ensemble](https://algomaster.io/animations/ai-ml/ml-ensemble) and [Bias Variance](https://algomaster.io/animations/ai-ml/ml-bias-variance) animations.
- **StatQuest:** [Random Forests Part 1](https://www.youtube.com/watch?v=J4Wdy0Wc_xQ).
- **Free books:** [*An Introduction to Statistical Learning*](https://www.statlearning.com/), chapter 8 on trees and chapter 12 on clustering, and its harder sibling, [*The Elements of Statistical Learning*](https://hastie.su.domains/ElemStatLearn/).
- **Papers:** Breiman's [Random Forests](https://link.springer.com/article/10.1023/A:1010933404324) (2001); [XGBoost: A Scalable Tree Boosting System](https://arxiv.org/abs/1603.02754); Arthur and Vassilvitskii's [k-means++: The Advantages of Careful Seeding](https://theory.stanford.edu/~sergei/papers/kMeansPP-soda.pdf); and [Why do tree-based models still outperform deep learning on tabular data?](https://arxiv.org/abs/2207.08815)

## Lab

The lab is in `labs/ch51-classic/`:

```bash
cd labs/ch51-classic
uv sync
uv run pytest
```

`uv sync` installs NumPy 2.5.5, scikit-learn 1.10.0 and pytest. The tests use scikit-learn's generated data (`make_friedman1`, `make_classification`, `make_blobs`) and download nothing. The starter has these files:

- `metrics.py`: `rmse`, `mae` and `r2`, which you write
- `tree.py`: `gini`, `best_split`, `fit_tree` and `predict`, which you write; `Node`, `Split`, `leaf_value`, `depth_of` and `leaves`, complete
- `boost.py`: `fit_boosting` and `predict_boosting`, which you write
- `kmeans.py`: `kmeans_plus_plus`, `assign` and `lloyd`, which you write; `squared_distances`, `inertia` and `kmeans`, complete
- `fetch.py`, `data.py` and `experiments.py`: complete
- four test files: 15 tests in all

All 15 tests fail at the start; after Steps 1 to 5, 1, 3, 9, 11 and 15 pass.

### Step 1: regression metrics

Write `rmse`, `mae` and `r2` in `metrics.py`, each a line or two of NumPy.

```bash
uv run pytest test_metrics.py
```

### Step 2: the best split

Write `gini` and `best_split` in `tree.py`:

```python
def best_split(X, y, min_samples_leaf=1, n_classes=None):
    """The best question for these rows, as a Split, or None when no question is allowed.

    For each feature, sort the rows by it, and consider splitting between every two neighbors whose
    values differ, with at least min_samples_leaf rows on each side. The threshold is the midpoint,
    computed as a / 2 + b / 2, which can't overflow; rows with the feature at most the threshold go
    left. Two floats can be so close that their midpoint rounds to the larger one, b, which would send
    b left too: then use a as the threshold.

    The gain is how much the split lowers the node's impurity, summed over rows:
    - regression (n_classes None): the squared error. With s and n each side's sum of y and row
      count, the gain is s_left ** 2 / n_left + s_right ** 2 / n_right - s ** 2 / n. Make y floats
      first: with whole numbers, such as prices in cents, a squared sum can overflow 64 bits, and
      NumPy gives a wrong number without an error.
    - classification (n_classes classes, y holding 0 to n_classes - 1): n * gini(node) minus
      n_left * gini(left) and n_right * gini(right).

    Pick the largest gain. On a tie, keep the lower feature, then the lower threshold: replace the
    best only when a gain is strictly larger. Return None when no split has a gain above 0.
    Running sums (np.cumsum) make each feature one pass after its sort.
    """
    raise NotImplementedError("best_split: not written yet (Step 2)")
```

```bash
uv run pytest test_tree.py -k "gini or by_hand"
```

<details><summary>Hint 1: every threshold at once</summary>

For one feature, `order = np.argsort(X[:, f], kind="stable")` sorts the rows. Then `np.cumsum(y[order])[:-1]` is the left side's sum for a split after each row, and `left_n = np.arange(1, n)` its count; the right side's are the totals minus those. Compute every gain as an array, set the gains of positions you can't split at to `-np.inf`, and take `np.argmax`.

</details>

<details><summary>Hint 2: where you can't split</summary>

Between two equal values there's no threshold that separates them: allow position i only where `xs[i] < xs[i + 1]`. And both sides need at least `min_samples_leaf` rows. For classes, `np.eye(n_classes)[y]` turns labels into rows of one-hot counts, and its cumulative sum gives each side's class counts.

</details>

### Step 3: grow a tree

Write `fit_tree` and `predict`:

```python
def fit_tree(X, y, max_depth=None, min_samples_leaf=1, n_classes=None, depth=0):
    """Grows a tree from these rows and returns its root Node.

    Stop, and make a leaf, when depth has reached max_depth (None means no limit), when every row
    has exactly the same target (5.0 and 5.00001 differ), or when best_split finds nothing.
    (Rounding can give a split of equal targets a tiny gain, such as 3e-14, so check the targets
    themselves.) Otherwise split, and grow each side with depth + 1. Every node, leaf or not,
    records leaf_value of its rows and their count.
    """
    raise NotImplementedError("fit_tree: not written yet (Step 3)")
```

```bash
uv run pytest test_tree.py
```

The tests grow trees at four settings of depth and leaf size, and require your predictions to match scikit-learn's `DecisionTreeRegressor` to 10 decimal places, and your class shares its `DecisionTreeClassifier`'s.

<details><summary>Hint: predicting a whole array</summary>

Recursion on masks is shorter than a loop per row: at a split, `go_left = X[:, node.feature] <= node.threshold`, then fill `out[go_left]` from the left child and `out[~go_left]` from the right. At a leaf, repeat its value once per row: `np.repeat(np.asarray(node.value, dtype=float)[None], len(X), axis=0)` works for a number and for an array of class shares.

</details>

### Step 4: boosting

Write `fit_boosting` and `predict_boosting` in `boost.py`:

```python
def fit_boosting(X, y, n_trees=100, learning_rate=0.1, max_depth=3, min_samples_leaf=1):
    """Fits n_trees regression trees in sequence.

    F starts as the mean of y everywhere, an array of floats even if y holds whole numbers. For each
    tree: fit_tree on (X, y - F) with max_depth and min_samples_leaf, then
    F += learning_rate * predict(tree, X). Record mean((y - F) ** 2) before the first tree and after
    each. Returns Boosted.
    """
    raise NotImplementedError("fit_boosting: not written yet (Step 4)")
```

```bash
uv run pytest test_boost.py
```

One test requires your 25 trees to predict what scikit-learn's `GradientBoostingRegressor` does with the same settings, to 9 decimal places, and the first 10 to match its `staged_predict`, which gives the predictions after one tree, after two, and so on.

### Step 5: k-means

Write `kmeans_plus_plus`, `assign` and `lloyd` in `kmeans.py`:

```python
def kmeans_plus_plus(X, k, rng):
    """k starting centers, spread out, chosen from the rows.

    The first is X[rng.integers(len(X))]. Each next one is a row drawn with
    rng.choice(len(X), p=d2 / d2.sum()), where d2 is each row's squared distance to its nearest
    center chosen so far: far rows are likely, rows already at a center never are. Returns a
    (k, d) array, a copy of those rows. With fewer distinct rows than k, every distance reaches 0
    and rng.choice raises ValueError: pick a smaller k.
    """
    raise NotImplementedError("kmeans_plus_plus: not written yet (Step 5)")
```

```python
def lloyd(X, centers, max_iter=300):
    """Runs k-means from these centers (Lloyd's algorithm).

    Work on a copy of centers, as floats: the caller's array must not change, and a mean must not be
    cut to a whole number. Each iteration: assign every row, then move each center to the mean of
    its rows; a center with no rows stays where it is. Stop after the first iteration whose
    assignment is the same as the previous one's, or after max_iter. Returns Clustering with the
    final centers, the assignment to them, its inertia, and the number of iterations run.
    """
    raise NotImplementedError("lloyd: not written yet (Step 5)")
```

```bash
uv run pytest
```

All 15 tests pass. One starts your `lloyd` and scikit-learn's `KMeans` from the same centers, and requires the same centers, labels and inertia at the end.

<details><summary>Hint: every distance at once</summary>

`squared_distances` is complete: `X[:, None, :] - centers[None, :, :]` broadcasts to an (n, k, d) array of differences, one per row and center. `np.argmin(..., axis=1)` picks each row's nearest center, the lowest number on a tie.

</details>

### Step 6: the real data

```bash
uv run python fetch.py
uv run python experiments.py all
```

`fetch.py` downloads 442 KB from figshare into `data/`, the archive scikit-learn uses, and checks two SHA-256 hashes. The experiments take about a minute in the cloud machine's sandbox, mostly the two 300-tree boostings, and print this chapter's tables. Expect the same errors and inertias, apart from times, or a difference in the last digit: another machine's math library can add numbers in another order.

## Break it

1. **Trust the midpoint.** In `best_split`, drop the check that turns a midpoint equal to the larger value back into the smaller one. Two neighboring floats such as 1.0000000000000002 and 1.0000000000000004 have a midpoint that rounds to the larger, so both rows go left. The hand-worked test fails with `a / 2 + b / 2 rounds to b here (np.float64(1.0000000000000004)): use a, or b goes left with it`, and the next with `RecursionError: maximum recursion depth exceeded`: `fit_tree` splits the same two rows forever.
2. **Boost the target, not the residuals.** In `fit_boosting`, fit each tree to `y` instead of `y - F`. The comparison fails with `start at the mean, fit each tree to y - F, add learning_rate times its prediction`, and the other test with `training error falls with every tree`: every tree adds the same correction again, and the error grows.
3. **Start anywhere.** In `kmeans_plus_plus`, pick each center with `rng.integers(len(X))`. The test fails with `first rng.integers(n), then rng.choice(n, p=d2 / d2.sum()) for each next center`. The algorithm still runs; it just finds worse clusters more often.
4. **Let a tree grow.** Fit a tree with no depth limit on the housing data:

   ```bash
   uv run python -c "
   import numpy as np
   from data import load_housing
   from metrics import rmse
   from tree import fit_tree, predict
   X, y = load_housing()
   order = np.random.default_rng(0).permutation(len(y))
   train, test = np.sort(order[:16512]), np.sort(order[16512:])
   tree = fit_tree(X[train], y[train])
   print(f'training RMSE {rmse(y[train], predict(tree, X[train])):.3f}, test RMSE {rmse(y[test], predict(tree, X[test])):.3f}')
   "
   ```

   It prints `training RMSE 0.000, test RMSE 0.728`: perfect on what it memorized, and worse than a depth-8 tree on everything else.

## Check

**1. Why does a decision tree need no feature scaling, while Chapter 49's gradient descent did?**

<details><summary>Answer</summary>

A split asks whether a value is above a threshold, and multiplying a feature by 1,000 moves the threshold by the same factor without changing which rows go where. Gradient descent's steps depend on each feature's scale, through the loss's curvature. Trees are also unbothered by skewed features and outliers in the inputs, though not in the target.

</details>

**2. Training RMSE fell to 0.000 with no depth limit, while test RMSE rose to 0.728. What happened, and which two settings prevent it?**

<details><summary>Answer</summary>

The tree kept splitting until nearly every training row had its own leaf, so it predicted each training value exactly, noise included: overfitting, high variance. `max_depth` limits how many questions it asks, and `min_samples_leaf` makes every leaf average several rows. Choose them on validation data or by cross-validation, as Chapter 50 chose its penalty.

</details>

**3. A random forest and gradient boosting both combine many trees. What does each fix?**

<details><summary>Answer</summary>

A forest averages many deep trees, each trained on a bootstrap sample and, with `max_features`, random features, so their separate overfitting largely cancels: it lowers variance. Boosting adds shallow, high-bias trees in sequence, each fitting what the sum still misses: it lowers bias, and needs a learning rate and early stopping to keep from overfitting in turn. That's why forests are hard to get wrong, and boosting usually scores best once tuned.

</details>

**4. Impurity importance gave a column of random numbers two thirds of the credit Population got. Why, and what would you report instead?**

<details><summary>Answer</summary>

Impurity importance adds up error reductions during training, and deep trees fit noise there, so a random column earns credit for splits that only help on training rows. Permutation importance, measured on held-out rows, gives a column credit only if shuffling it hurts predictions on data the model didn't train on: the noise got 0. Report permutation importance on test or validation data, and say that correlated features share credit.

</details>

**5. Your model scored R squared 0.83 on a random split and 0.77 to 0.79 on held-out areas. Which do you tell your manager, and why?**

<details><summary>Answer</summary>

The one that matches how the model will be used. If it will price homes in the same neighborhoods it trained on, the random split is fair; if it will be used in new places, the area split is the honest estimate, because a random split lets neighbors in training stand in for the test rows. When unsure, report the harder number and explain the difference.

</details>

## Hard problems

**1. A forest from your tree.** Build a random forest on `fit_tree`: each tree trains on a bootstrap sample of the training rows (drawn with replacement, as many as there are), and the predictions are averaged. Then add a random subset of features at each split, `max_features`. Done when your table shows test RMSE for 1, 10 and 30 trees, with and without feature subsets, beside scikit-learn's forest.

<details><summary>Answer</summary>

Bagging alone helps most: in the sandbox, with `min_samples_leaf=2` and no depth limit, one tree on a bootstrap sample scored 0.732, ten averaged 0.534, and thirty 0.516, against 0.502 for scikit-learn's 200 trees on every feature, and 0.490 with 2 of 8 features at each split. Random feature subsets make the trees disagree more, so averaging cancels more; they matter most when one feature, like income here, would otherwise top every tree. The lab's tree, grown node by node from Python, takes about 1.6 seconds each on this data, which is why libraries grow trees in compiled code, in parallel.

</details>

**2. Kaggle: House Prices.** Kaggle's [House Prices - Advanced Regression Techniques](https://www.kaggle.com/competitions/house-prices-advanced-regression-techniques) has 79 features per house, many of them *categorical* (a name from a list, such as a neighborhood, instead of a number) and many missing. It needs a free Kaggle account, and the competition's rules accepted, to download. `HistGradientBoostingRegressor` can split on names without turning them into numbers first. It reads them from the category columns of [pandas](https://pandas.pydata.org/), Python's library for tables with named columns, so `uv add pandas` first. Read its evaluation page for the metric, then train `HistGradientBoostingRegressor` with its categorical support and early stopping, using cross-validation to choose the learning rate and number of leaves, and submit. Done when your write-up compares your cross-validated score with your leaderboard score, and lists the five features your permutation importance ranks highest.

**3. Histogram splits.** Make your boosting fast: bucket each feature into at most 255 bins by its training *quantiles*, once. (They're cut points like Chapter 1's percentiles, which put about as many rows in each bin.) Then in `best_split`, count each bin's rows and sum of residuals with `np.bincount`, and take running sums over bins instead of sorted rows. Done when 300 trees train at least 5 times faster than your exact version, with test RMSE within 0.01 of it.

<details><summary>Answer</summary>

Sorting costs n log n per feature per node; counting into bins costs n, and the search then runs over 255 bins, not n rows. It's what `HistGradientBoostingRegressor`, LightGBM and XGBoost's `hist` method do. A further trick halves the work: a child's histogram is its parent's minus its sibling's, so only the smaller child is counted. In the sandbox, by CPU time, 300 trees built as the problem describes took about a ninth of the exact version's time, for a test RMSE of 0.482 against 0.484. With that trick, and one `np.bincount` over all 8 features at once, they took about a seventeenth. Quantile bins lose little: a threshold can only fall between bins, and with 255 of them the best one is rarely far from the exact best.

</details>

**4. Early stopping for your boosting.** Hold out 10% of the training rows. Record their RMSE after each tree, and stop when it hasn't improved for 20 trees, keeping the best count. Done when your write-up compares the number of trees chosen, and the test RMSE, with a fixed 300 and with scikit-learn's histogram version, which stopped at 172 rounds here.

<details><summary>Answer</summary>

Validation error falls quickly, flattens, then creeps up as later trees fit noise. Stopping at its lowest point chooses the number of trees from data, as Chapter 50 chose its penalty. Patience, the 20 trees without improvement, keeps a noisy flat stretch from stopping too soon; the learning rate trades against the count: half the rate needs about twice the trees, and usually ends slightly better.

</details>

**5. Two copies of one feature.** Add a column that's `MedInc` plus a little noise (spread 0.01), train a random forest, and compute both importances again. Done when your table shows how the credit moved, and your write-up says how you'd report importance for features you know are correlated.

<details><summary>Answer</summary>

The copy steals credit. In the sandbox, `MedInc`'s permutation importance fell from about 0.80 alone to 0.13 to 0.16, with the copy at 0.25 to 0.29: shuffling one copy hurts little, because the model leans on the other. Impurity importance split too, to about 0.2 and 0.3. The exact numbers move with the noise in the copy and the seeds. Shuffle correlated features together, as a group, and report the group's importance; or drop all but one before reading importances.

</details>

## Write-up

In `notes/ch51.md`, write three things. First, how a tree chooses a split, a forest averages, and boosting adds, in your own words, with one sentence on what each trades. Second, your experiment tables, with one sentence under each on what surprised you. Third, a feature in a product you know that a tree could predict, and which split you'd expect at its root.

## At work

Find a model in your product that works on table data: ranking signals, fraud scores, an estimate of time or cost.

1. Find what kind of model it is, and whether it was compared against a simple baseline.
2. Find how its features are computed for training and at serving time, and whether one piece of code does both.
3. Find how anyone would know its inputs have drifted.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find features computed two different ways, raise it through your team's usual channel, never in this repo.
