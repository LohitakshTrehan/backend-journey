# 50 · The ML workflow: data, features and evaluation

Most of the work of machine learning is around the model: deciding what to predict, splitting the data so the test stays honest, turning raw text into numbers, and choosing what "good" means before you look. You'll build a spam filter from scratch and with scikit-learn, then find three leaks in a pipeline that reports excellent numbers it hasn't earned.

## You already know the other end

You've shipped features behind measurements for years. Machine learning adds one rule to them: the data that decides a choice can't be the data that grades it.

| On the frontend | In machine learning |
| --- | --- |
| A test suite the code was never written against | The test set: messages the model never saw, measured once at the end |
| A perf budget tuned on the same three pages you then report | A threshold tuned on the test set: a score that only holds for those messages |
| Lighthouse in the lab, then real-user monitoring in the field | Offline metrics on held-out data, then online metrics on live traffic |
| A feature flag at 1%, watched before it ramps | Shadow mode, then an A/B test, before a model takes real actions |
| Normalizing a URL before using it as a cache key | Normalizing a message before deciding which side of the split it goes on |
| A form's honeypot field, which bots fill and people don't | A feature: a signal the model can learn from, such as "contains £" |
| Re-running a flaky test until it passes | Retrying splits or seeds until the number looks good |

## The workflow

Every *supervised* model, one that learns from examples labeled with the answer, goes through the same steps, and each has a way to go wrong:

1. **Frame the problem.** What's predicted, for whom, and what a mistake costs. Here: is a text message spam? Calling a friend's message spam is worse than letting one spam through, so the filter needs high *precision*, the share of flagged messages that really are spam.
2. **Look at the data** before modeling it: its size, its classes, its copies.
3. **Split it** into training, validation and test sets, so each later choice is checked on data it didn't see.
4. **Turn it into features**, numbers a model can use, learned from the training rows only.
5. **Train** a model, and tune its settings on the training and validation rows.
6. **Choose a threshold** on validation, from the cost of each kind of mistake: the score from which a message is called spam.
7. **Measure once on test**, and report that number.
8. **Ship carefully**, watching online metrics, and keep monitoring, because the world the model learned from keeps changing.

The lab follows these steps with three sets of messages, and nothing in the test set may reach the steps before it. When something does, that's a *leak*, and you can no longer trust the test's number. In many projects, validation also chooses the model's settings. This lab chooses them inside the training rows, with a method explained under "Cross-validation and the penalty", and keeps validation for the threshold. For now, read the picture with **No leak** chosen. The other buttons are three ways to break that rule, and "Three leaks", near the end of the lesson, comes back to them.

![The test set only receives: an arrow out of it is a leak](../images/ch50-workflow.png)

*[Click here to play with this interaction](../assets/ch50-workflow/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#f4f5ec20-6b15).*

## The data

The lab's data is the UCI SMS Spam Collection (Almeida and Hidalgo, 2011, CC BY 4.0): 5,574 text messages, each labeled spam or ham (not spam), gathered mostly from a UK forum where people reported spam and a Singapore university's collection of ordinary texts. `fetch.py` downloads it and checks two SHA-256 hashes, the zip's and the file's, and `experiments.py look` describes it:

| Class | Messages | Median characters | Has a digit | Has £ | Says "free" |
| --- | --- | --- | --- | --- | --- |
| Ham | 4,827 (86.6%) | 52 | 15.7% | 0.1% | 1.2% |
| Spam | 747 (13.4%) | 149 | 94.8% | 33.9% | 22.8% |

Two things matter before any model. First, the classes are imbalanced: a filter that calls everything ham is 86.6% accurate, so accuracy can't be the measure. Second, the collection repeats itself. After lowercasing and squeezing whitespace, only 5,159 messages are distinct, and 415 rows are copies of an earlier one: "sorry, i'll call later" appears 30 times, one long spam 4 times. Copies decide how the data must be split.

## Splitting without leaks

The *training* set fits the model. The *validation* set chooses among models and settings. The *test* set is measured once, at the end, and is the number you report. Each later choice uses data the earlier ones didn't, so the final number estimates how the model will do on messages it has never seen.

If a message has copies, they must all land on one side. Otherwise the test set holds messages the model trained on, and its score can measure memory, not judgment. The lab splits by the message's normalized text, and decides the side with a hash rather than a shuffle:

| Way to split | Example | Pros | Cons |
| --- | --- | --- | --- |
| Random rows | `rng.permutation(n)`, cut at 60% and 80% | Simple; the default in tutorials | Copies, and rows about the same user or thread, land on both sides |
| By group | Every copy of a message, every message of a user, together | No copy leaks across | Needs the group key; sides vary in size |
| By hash of the key | The lab's `bucket`: SHA-256 of the normalized text, as a number from 0 to 1 | A group split that's stable: a message keeps its side as data grows, so last month's test set never moves into training | Sides are only roughly 60/20/20 |
| By time | Train on January to October, validate on November, test on December | Matches how a model is used: trained on the past, run on the future | Needs timestamps; seasons and trends make sides differ |
| Stratified | Each side gets the same share of spam | Steadier estimates for a rare class | Doesn't fix copies by itself; combine with groups |

The SMS data has no timestamps, so the lab uses the hash. A model you ship should usually be tested by time as well, because spam next month won't look like spam last month.

## Features: text to numbers

A model reads numbers. For text, the classic way is a *bag of words*: one column per word in the vocabulary, counting how often each message uses it, ignoring order. *TF-IDF* weights those counts: a word's count in the message (term frequency) times how rare the word is across training messages (inverse document frequency), so "the" counts for little and "prize" for a lot. They're the two ideas behind Chapter 35's BM25, in a simpler form. The lab's `Tfidf` uses scikit-learn's formula, so the two can be compared exactly:

```python
idf = ln((1 + n) / (1 + df)) + 1      # n training messages; df of them contain the term
value = count_in_message * idf        # then each row is scaled to length 1
```

With 3,000 training messages, a word in 1,500 of them gets an `idf` of 1.7, and a word in only 10 gets 6.6, so each use of the rare one counts almost four times as much. A row's *length* is the square root of the sum of its squares, and dividing by it makes that sum 1. Without that step, a long message, with more words and higher counts, would outweigh a short one.

The vocabulary keeps a word only if at least `min_df` training messages use it: the pipeline's `min_df=2` drops typos and one-off numbers, and cuts the training rows' 6,637 words to 3,120. Most entries are zero: a message uses 13 of the 3,120 words in the vocabulary, on average. So the matrix is stored *sparse*, in the *compressed sparse row* format (CSR) of SciPy, a library of scientific code built on NumPy. It keeps only the nonzero values, each with its column, plus where each row's values start. `X @ w` and `X.T @ r` work on it as on a NumPy array, in time proportional to the nonzeros.

| Features | Example | Pros | Cons |
| --- | --- | --- | --- |
| Bag of words counts | "free" appears twice: 2 | Simple; *interpretable*, so you can read which words made the score | Common words dominate; long messages have bigger counts |
| TF-IDF | The lab's `Tfidf` | Rare, telling words weigh more; rows comparable in length | Still ignores order: "not free" and "free" share a column |
| Word n-grams | "free prize" as one column | Captures short phrases | Many more columns, most of them rare |
| Character n-grams | "fre", "ree", "ee " | Survive misspellings and "fr33" tricks (Hard problem 4) | Ten times the columns; harder to read |
| Embeddings | Chapter 42's EmbeddingGemma vectors | Meaning, not spelling: "complimentary" near "free" | A model call per message; opaque; Chapter 42's cost |
| Hand-made signals | Has £, length, share of capitals | Cheap, explainable, robust | Someone has to think of them, and spammers read the same blogs |

The vocabulary and the weights are learned from the training rows only. Learn them from every row, and the test set has shaped the features: a small leak here, a large one with features that use the labels.

## Logistic regression

Chapter 49 ended with a classifier for k classes; with two, it's *logistic regression*. Each message gets a score `z = x @ w + b`, and the *sigmoid*, `1 / (1 + exp(-z))`, turns it into a probability of spam: 0 at the far left, 0.5 at `z = 0`, 1 at the far right. The loss is Chapter 49's cross-entropy for two classes, the *log loss*. A spam message costs `-log(p)`, and a ham message `-log(1 - p)`: a ham scored 0.1 costs 0.105, and one scored 0.9 costs 2.3. Training adds an *L2 penalty*, `lam * sum(w ** 2)`, that pulls weights toward 0, so the model can't lean hard on a word that happened to appear in three spam messages. Holding a model back like this is called *regularization*. L2 stands for the squares (an L1 penalty adds up absolute values), and `lam` is short for lambda, the usual name for a penalty's strength. The gradient is Chapter 49's, with `p - y` as its softmax minus one-hot, plus the penalty's:

```python
p = sigmoid(X @ w + b)
dw = X.T @ (p - y) / n + 2 * lam * w
db = mean(p - y)                      # the bias isn't penalized
```

Follow one message through it. Each word's value is its TF-IDF, and each weight is what the lab's model learned. Press **now**, and a friend's message crosses the line to spam. That line, 0.4909, is a threshold the lab chooses later in this chapter.

![Each word votes, and the sigmoid turns the total into a probability](../images/ch50-word-votes.png)

*[Click here to play with this interaction](../assets/ch50-word-votes/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#f4f5ec20-6b15).*

scikit-learn's `LogisticRegression` minimizes the same loss, written differently. Since version 1.10 its strength is `alpha`, the new name for `1 / C`, and it documents its loss as the mean log loss plus `alpha * sum(w ** 2) / (2 * n)`, for n rows; the lab's `sklearn_alpha` converts, `alpha = 2 * lam * n`. Older code and articles set `C` instead, where a larger value means a weaker penalty. On our features, both find the same weights. The table's last row is a separate run, on scikit-learn's own *tokenizer*, the rule that cuts a message into words, so its features differ a little. Recall is the share of the spam that's caught, and F1 is one number for precision and recall together; "Measuring a classifier", below, explains both. Fit times are from the sandbox's 4-core CPU, the range over three runs:

| Model | Fit seconds | Test precision | Test recall | Test F1 |
| --- | --- | --- | --- | --- |
| Always "ham" | - | 0% | 0% | 0% |
| From scratch, `lam` 1e-4, 4,000 epochs | 1.02 to 1.06 | 97.0% | 80.9% | 88.2% |
| From scratch, 8,000 epochs | 1.98 to 2.18 | 97.0% | 80.9% | 88.2% |
| scikit-learn, its own tokenizer | 0.013 to 0.016 | 95.7% | 81.5% | 88.0% |

After 8,000 epochs the weights were within 5.2e-4 of scikit-learn's, and the probabilities within 6e-5. The library was about 65 to 170 times faster. Its *solver*, the algorithm that searches for the best weights, is L-BFGS (what its default, `solver="auto"`, picks here). It estimates the loss's curvature from recent gradients and takes steps scaled to it, where plain gradient descent takes Chapter 49's careful steps below the edge. The always-ham *baseline*, the simplest answer a model has to beat, was 85.0% accurate on this test set, which is why the accuracy column was left out. You write the model from scratch to know what it does; you use the library to iterate.

The edge from Chapter 49 applies too. Here the curvature is `A.T @ A / n`, with `A` the features plus Chapter 49's column of ones, times the sigmoid's slope, `p * (1 - p)`. That's a quarter at the start, where every probability is 0.5, and less anywhere else, so the start is the worst case. For these features, 2 divided by the largest eigenvalue puts the edge at a learning rate of 7.8, and the lab uses 4. The penalty adds `2 * lam` to each weight's curvature. That's nothing at 1e-4, but from a `lam` of about 0.25 a rate of 4 is past the edge. `fit_logreg` has no `Diverged` guard, so it returns huge or `nan` weights and says nothing.

## Measuring a classifier

The *confusion matrix* counts the four outcomes. Every other measure is a ratio of them:

|  | Called spam | Called ham |
| --- | --- | --- |
| Really spam | True positive (tp) | False negative (fn): spam let through |
| Really ham | False positive (fp): a friend's message hidden | True negative (tn) |

| Measure | Formula | Answers | Use when | Watch out |
| --- | --- | --- | --- | --- |
| Accuracy | (tp + tn) / all | How often is it right? | Classes are balanced and mistakes cost the same | 86.6% for doing nothing here |
| Precision | tp / (tp + fp) | Of what it flags, how much is spam? | False alarms are costly: spam folders, fraud blocks | Flag one sure message and it's 100% |
| Recall | tp / (tp + fn) | Of the spam, how much is caught? | Misses are costly: disease screening | Flag everything and it's 100% |
| F1 | 2 p r / (p + r) | One number for both | Comparing models at their own thresholds | Weighs both mistakes the same, which is rarely true |
| ROC AUC | Area under true positive rate (recall) against false positive rate, fp / (fp + tn), the share of ham flagged, over every threshold | How well do scores rank spam above ham? | Comparing rankings, before picking a threshold | Looks great on imbalanced data even when precision is poor |
| Average precision | Area under precision against recall | Ranking quality, as precision sees it | Rare positive classes | Harder to explain than AUC |

Take the lab's model on its 1,119 validation messages, 129 of them spam, at the threshold the next section chooses. It flags 114: 112 spam (tp) and 2 ham (fp). It lets 17 spam through (fn), and leaves 988 ham alone (tn). Precision is 112 / 114, or 98.2%, and recall is 112 / 129, or 86.8%. Accuracy is 1,100 / 1,119, or 98.3%, which says nothing of the 17 missed.

F1 is the *harmonic mean* of precision and recall, a kind of average that stays near the lower one. Here it's 92.2%. A filter with 100% precision and 10% recall gets 18%, where a plain average would say 55%.

ROC AUC is the area under a curve. ROC is *receiver operating characteristic*, a name left over from wartime radar, and AUC is *area under the curve*. To draw it, lower the threshold from the top, and plot the share of spam caught against the share of ham flagged. A perfect ranking catches every spam before it flags any ham, and its area is 1. A random one gains both at the same pace, a diagonal with an area of 0.5.

AUC has a plain meaning: the probability that a random spam scores higher than a random ham. The pipeline's model, at `lam` 1e-4, scored 0.991; its average precision was 0.968. AUC can flatter when spam is rare, because the false positive rate divides by all the ham. Say there are 100,000 ham and 100 spam, and a filter catches every spam while flagging 1% of the ham. On the curve that's nearly perfect. But 1% is 1,000 messages from friends, so its precision is 9%.

## Choosing a threshold

A model gives scores; a product needs a yes or no. The default cutoff, 0.5, is the right one only when both mistakes cost the same and the scores are honest probabilities. Choose the threshold from what mistakes cost: here, the threshold that catches the most spam while precision on the validation set stays at 98% or more. The lab's `threshold_for_precision` tries each validation score as a threshold. Recall never rises as the threshold does, so the lowest one that reaches the target catches the most. When several thresholds share that recall, the lab takes the highest of them, because all it drops is ham.

The picture shows the scores of the lab's model, one dot for each message that scores 0.1 or more. Most ham scores lower. Move the **Threshold** and watch precision and recall pull against each other. Then set it back to 0.49 and press **Test**: 98% becomes 97%.

![A higher threshold hides fewer messages from friends, and misses more spam](../images/ch50-threshold.png)

*[Click here to play with this interaction](../assets/ch50-threshold/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#f4f5ec20-6b15).*

| Way | Example | Pros | Cons |
| --- | --- | --- | --- |
| 0.5 | `p >= 0.5` | No decision needed | Ignores costs; a penalized model's scores sit near the *base rate*, the share of spam among all messages |
| A target precision or recall | The lab's 98% precision | Says what the product promises | The promise holds only as well as validation resembles reality |
| Minimum expected cost | Hide a message when `p * cost_of_spam > (1 - p) * cost_of_false_alarm` | Uses the real costs: if a false alarm costs ten times a missed spam, hide only above 10 / 11, or 0.91 | Needs *calibrated* probabilities, where about 80% of the messages scored 0.8 really are spam (Hard problem 2), and agreed costs |
| Top k | Review the 100 highest scores a day | Matches a team's fixed capacity | The threshold moves daily |

On the lab's split, the threshold chosen for 98% on validation gave 97.0% precision on test: close, but under. Validation held only 129 spam messages, so its precision moves by almost a point for each one misjudged.

## Cross-validation and the penalty

`lam` is a *hyperparameter*: a setting the training doesn't learn. Too large, and the model can't fit the pattern (*underfitting*, or high *bias*, a second meaning of the word, unrelated to the bias weight `b`); too small, and it fits the noise of its training rows (*overfitting*, or high *variance*). Bias is the error that would stay whichever training rows you drew, because the model is held too stiff. Variance is how much the model would change if you drew others. To choose `lam` without touching the test set, *cross-validation* cuts the training rows into k parts of about the same size, called *folds*. It trains k times, each time on all the folds but one, measures on the one left out, and averages the k results. The lab's `group_folds` keeps every copy of a message in one fold, as the split does.

The lambda experiment ran 5 folds for each penalty, with scikit-learn's solver: ours would need tens of thousands of epochs to converge at small penalties, and an unconverged fit is itself a kind of penalty, called *early stopping*. Every weight starts at 0 and grows as training goes on, so stopping before they settle leaves them small, as a penalty would. scikit-learn's default tolerance stops early too, so the experiment sets `tol=1e-8`. At a `lam` of 1e-7, its solver then took up to 150 steps, where the default stopped after at most 23.

| lam | Log loss, folds by text | Log loss, folds by row | F1 at 0.5, by text |
| --- | --- | --- | --- |
| 1e-7 | 0.0786 | 0.0749 | 0.931 |
| 1e-6 | 0.0575 | 0.0539 | 0.942 |
| 3e-6 | 0.0554 | 0.0516 | 0.944 |
| 1e-5 | 0.0591 | 0.0551 | 0.945 |
| 3e-5 | 0.0713 | 0.0674 | 0.922 |
| 1e-4 | 0.1016 | 0.0981 | 0.896 |
| 1e-3 | 0.2383 | 0.2366 | 0.195 |

The loss falls as the penalty shrinks, then rises again below 3e-6: the classic U of bias against variance. Folds cut by row report a lower loss at every setting, because copies sit on both sides of a fold. At 1e-3, the F1 at 0.5 collapses to 0.195: the heavy penalty shrinks every score toward the base rate of 13%, so almost nothing reaches 0.5, though a lower threshold would still find spam. Refitted with the chosen `lam` of 3e-6, the model reached 91.8% F1 on test at its validated threshold, with 97.9% precision and 86.4% recall, against 88.2% for the lab's default of 1e-4.

The table, like `experiments.py lambda`, has only the loss on the rows held out. On the rows each model trained on, the same folds by text, run again on 2026-12-26, gave a loss of 0.0014 at 1e-7, 0.0047 at 1e-6, 0.0090 at 3e-6, 0.0197 at 1e-5, 0.0404 at 3e-5, 0.0815 at 1e-4 and 0.2333 at 1e-3. The picture draws both. Choose `lam` by the upper line, the loss on the rows held out. The gap down to the lower one shows how much the model memorized: at 1e-7, it's nearly perfect on what it trained on, and worse than at 3e-6 on what it didn't. At 1e-3 the gap almost closes, because the model is bad at both.

![Too light a penalty memorizes; too heavy a one can't learn](../images/ch50-penalty-loss.png)

## Three leaks

The starter's `pipeline.py` is complete, and runs, and leaks the test set into the model three ways. Step 5 finds and fixes them; here's what each one does. The picture of the three sets, near the start of this chapter, has a button for each one, and in all three, something leaves the test set.

**Copies on both sides.** The starter splits by row, so 110 of its 1,115 test rows have a copy in training: 108 byte for byte, and 2 more once case and spacing are evened out. With almost no penalty, the model got every one of those right, at a log loss of 0.005, against 98.3% and 0.069 on the test rows it had never seen. With the penalty of 1e-4, the copies were barely easier, 98.2% right against 97.2%, though at a higher log loss, which also counts how sure the model was, than the new rows (0.121 against 0.100): the penalty stopped it from memorizing. A leak doesn't always inflate a score, but nothing tells you when it does.

**Features fitted on every message.** The starter's *vectorizer*, the `Tfidf` that turns messages into rows of numbers, learns its vocabulary from all 5,574 messages: 4,267 words, against about 3,100 from the training rows alone. On this data the effect on test scores was small: over three seeds, the leak lowered precision by 0.1 to 2.7 points and moved recall by -2.1 to +3.1, and AUC by less than 0.001. Fitting a scaler or a vocabulary leaks little; anything that uses the labels, such as choosing the words most common in spam, leaks a lot.

**A threshold tuned on the test set.** Choose the threshold for 98% precision on the test rows themselves, and the test reports 98.4% to 99.2%: the target, met by construction. The validated threshold, on the same three seeds, reached 95.0% to 97.0% on test. That gap is what the promise was really worth.

## In production

The test set is where offline evaluation ends. Shipping a model starts a second kind:

- **Offline metrics don't measure outcomes.** Test precision counts labeled messages; users feel hidden messages from friends. Pick an online metric before launch, such as "not spam" clicks per thousand users, and a guardrail metric (not one of Chapter 47's guardrails), such as messages a day per user, that must not fall.
- **Shadow mode first.** Run the new model on live traffic, log its decisions, act on none, and compare them with the old model's. It finds training-serving skew, such as a tokenizer that lowercases on the server but not in the job that built the training set, before any user sees a mistake.
- **Then an A/B test.** Give the new model 1% of users, then more, with the old one as the *control*, the side it's compared with. A small change in a rare event needs many users: telling a false-alarm rate of 0.25% from 0.3% takes about 170,000 messages per side, at the usual settings. Those are a 5% chance of calling a difference real when there is none (*significance*), and an 80% chance of noticing a real one this size (*power*). That count treats messages as independent, and one user's messages aren't: randomize by user, and size the test in users, which takes more. Decide the sample size and the stopping rule before starting, or you'll stop the day the numbers look good. That 5% is for one look at the end, and every extra look is another chance for luck to pass for a difference: the threshold leak again, in a dashboard.
- **Labels arrive late, and from the model's own choices.** Spam that was filtered is never reported, and ham in the spam folder is rarely checked. Keep a small random slice of traffic unfiltered, or reviewed by people, so there's unbiased data to retrain and evaluate on.
- **Spam changes.** Spammers adapt to filters, as Hard problem 4's "fr33" shows. Monitor the share of messages flagged and the distribution of scores each day, and retrain on recent data on a schedule, testing by time. This slow change is called *drift*, and Chapter 55 builds monitoring for it.

## What the lab builds

The lab is `labs/ch50-workflow/`, in Python with NumPy and scikit-learn. You write the split by text and the folds, TF-IDF, logistic regression with its penalty and stable math, and the classification metrics and the threshold, each checked against scikit-learn. Then you find and fix the three leaks in a complete pipeline, and run the experiments behind this chapter's tables on the real data. It's two weeks, 12 to 16 hours: Steps 1 to 3 in the first, and Steps 4 to 6 and a Hard problem in the second.

## Read alongside

**Core, this week:**

- **Google's Machine Learning Crash Course:** [Logistic Regression](https://developers.google.com/machine-learning/crash-course/logistic-regression); [Classification](https://developers.google.com/machine-learning/crash-course/classification), with [Thresholds and the confusion matrix](https://developers.google.com/machine-learning/crash-course/classification/thresholding), [Accuracy, recall, precision, and related metrics](https://developers.google.com/machine-learning/crash-course/classification/accuracy-precision-recall) and [ROC and AUC](https://developers.google.com/machine-learning/crash-course/classification/roc-and-auc); and [Datasets: Dividing the original dataset](https://developers.google.com/machine-learning/crash-course/overfitting/dividing-datasets).
- **AlgoMaster ML System Design:** [Offline Model Evaluation and Data Leakage](https://algomaster.io/learn/ml-system-design/offline-evaluation), [ML Metrics: Precision, Recall, AUC, NDCG](https://algomaster.io/learn/ml-system-design/evaluation-metrics), [Feature Engineering for ML System Design](https://algomaster.io/learn/ml-system-design/feature-engineering) and [Bias-Variance Tradeoff](https://algomaster.io/learn/ml-system-design/bias-variance-tradeoff); and its animations of [Logistic Regression](https://algomaster.io/animations/ai-ml/ml-logistic-regression), the [Confusion Matrix](https://algomaster.io/animations/ai-ml/ml-confusion-matrix), the [Precision-Recall Curve](https://algomaster.io/animations/ai-ml/ml-precision-recall), [ROC / AUC](https://algomaster.io/animations/ai-ml/ml-roc-auc) and [Cross Validation](https://algomaster.io/animations/ai-ml/ml-cross-validation).
- **scikit-learn:** [Common pitfalls and recommended practices](https://scikit-learn.org/stable/common_pitfalls.html), on leakage, and [Tuning the decision threshold for class prediction](https://scikit-learn.org/stable/modules/classification_threshold.html).

**Go deeper:**

- **AlgoMaster ML System Design:** [Online Evaluation: Shadow Mode, Interleaving](https://algomaster.io/learn/ml-system-design/online-evaluation), [A/B Testing ML Models: Design and Pitfalls](https://algomaster.io/learn/ml-system-design/ab-testing-for-ml), [Handling Class Imbalance in ML](https://algomaster.io/learn/ml-system-design/handling-data-skew-and-imbalance) and [Data Validation for ML Pipelines](https://algomaster.io/learn/ml-system-design/data-validation-and-quality); animations of [Regularization](https://algomaster.io/animations/ai-ml/ml-regularization), [Naive Bayes](https://algomaster.io/animations/ai-ml/ml-naive-bayes) and [Training-Serving Skew](https://algomaster.io/animations/ai-ml/ml-training-serving-skew).
- **scikit-learn's user guide:** [Feature extraction](https://scikit-learn.org/stable/modules/feature_extraction.html), for TF-IDF and n-grams; [Cross-validation](https://scikit-learn.org/stable/modules/cross_validation.html), including group folds; and [Linear Models](https://scikit-learn.org/stable/modules/linear_model.html), for logistic regression and its solvers.
- **Kaggle Learn:** [Intro to Machine Learning](https://www.kaggle.com/learn/intro-to-machine-learning) and [Intermediate Machine Learning](https://www.kaggle.com/learn/intermediate-machine-learning), free courses in notebooks; the second has a lesson on data leakage.
- **The dataset:** the [SMS Spam Collection](https://archive.ics.uci.edu/dataset/228/sms+spam+collection) page at UCI.

## Lab

The lab is in `labs/ch50-workflow/`:

```bash
cd labs/ch50-workflow
uv sync
uv run pytest
```

`uv sync` installs NumPy 2.5.5, scikit-learn 1.10.0, SciPy 1.18.1 (for the sparse matrices) and pytest. The tests use small made-up messages from `data.py` and download nothing; the experiments need the real data, which Step 6 fetches. The starter has these files:

- `split.py`: `normalize`, `bucket`, `split_by_text` and `group_folds`, which you write
- `features.py`: `Tfidf.fit` and `Tfidf.transform`, which you write; `tokenize`, complete
- `logreg.py`: `sigmoid`, `log_loss`, `logreg_grad` and `fit_logreg`, which you write; `predict_proba` and `sklearn_alpha`, complete
- `metrics.py`: `confusion`, `precision_recall_f1`, `threshold_for_precision` and `roc_curve`, which you write; `auc`, complete
- `pipeline.py`: complete, with three leaks for Step 5
- `fetch.py`, `data.py` and `experiments.py`: complete
- five test files: 18 tests in all

All 18 tests fail at the start; after Steps 1 to 5, 4, 7, 11, 15 and 18 pass.

### Step 1: split by text

Write the four functions in `split.py`:

```python
def bucket(key, seed=0):
    """A number in [0, 1) that depends only on the key and the seed: the first 8 hex digits of the
    SHA-256 of f"{seed}:{key}" (UTF-8), as an integer, divided by 16**8.

    A hash, not a shuffle: a message keeps its side when new data arrives, so last month's test
    messages never leak into this month's training set.
    """
    raise NotImplementedError("bucket: not written yet (Step 1)")
```

```python
def split_by_text(texts, seed=0, shares=SHARES):
    """Row numbers for training, validation and test: (train, valid, test), three integer arrays in
    ascending order.

    A row goes to training when bucket(normalize(text), seed) < shares[0], to validation when it's
    below shares[0] + shares[1], and to test otherwise. Every copy of a message lands together.
    """
    raise NotImplementedError("split_by_text: not written yet (Step 1)")
```

```python
def group_folds(texts, k=5, seed=0):
    """k folds for cross-validation, with every copy of a message in the same fold.

    Take the distinct keys (normalize) in order of first appearance, shuffle them once with
    np.random.default_rng(seed).permutation, and give the key at shuffled position i fold i % k.
    Returns a list of k pairs (train, valid) of ascending integer arrays: fold f's rows are valid,
    the rest train.
    """
    raise NotImplementedError("group_folds: not written yet (Step 1)")
```

```bash
uv run pytest test_split.py
```

One test splits 1,000 messages, then 500 new ones plus the same 1,000, and requires every old message to keep its side.

<details><summary>Hint 1: a hash as a number</summary>

`hashlib.sha256(f"{seed}:{key}".encode("utf-8")).hexdigest()` is 64 hex digits. `int(digest[:8], 16)` reads the first 8 as a number from 0 to 16**8 - 1, so dividing by 16**8 gives a number in \[0, 1), from 0 up to but not including 1, that the same key always maps to.

</details>

<details><summary>Hint 2: masks</summary>

With `b` an array of every row's bucket, `b < 0.6` is a *mask*, an array of true and false with one entry per row, and `np.flatnonzero(b < 0.6)` is the row numbers of training, already in ascending order. `(b >= 0.6) & (b < 0.8)` combines two conditions; NumPy needs `&` and the parentheses, not `and`.

</details>

### Step 2: TF-IDF

Write `Tfidf.fit` and `Tfidf.transform` in `features.py`:

```python
    def fit(self, texts):
        """Learns the vocabulary and the weights from these messages, the training ones only.

        df is the number of messages that contain the term at least once. With n messages,
        idf = ln((1 + n) / (1 + df)) + 1, the "smoothed" form: as if one extra message held every
        term once, so no weight divides by zero. Returns self.
        """
        raise NotImplementedError("fit: not written yet (Step 2)")
```

```python
    def transform(self, texts):
        """A scipy.sparse CSR matrix, one row per message and one column per vocabulary term.

        Each entry is the term's count in the message times its idf; terms outside the vocabulary
        are ignored. Then each row is divided by its length (the square root of its sum of squares);
        a row with no known terms stays all zeros. Most entries are 0, so store only the others:
        build the matrix from (values, (rows, columns)).
        """
        raise NotImplementedError("transform: not written yet (Step 2)")
```

```bash
uv run pytest test_features.py
```

The tests compare your vocabulary, weights and matrices with scikit-learn's `TfidfVectorizer`, set up with the same tokenizer, to 12 decimal places. Two of the messages are smileys with no words in them, as two real ones are: they still count as messages in n.

<details><summary>Hint 1: counting messages, not words</summary>

`Counter` is Python's dictionary of counts. `Counter.update(set(tokenize(text)))` adds 1 for each distinct term in a message, however often it repeats there: that's document frequency. In `transform`, `Counter(tokenize(text))` counts every occurrence: that's term frequency.

</details>

<details><summary>Hint 2: building a sparse matrix</summary>

Collect three lists as you go: the row of each nonzero value, its column, and the value. `csr_matrix((values, (rows, cols)), shape=(len(texts), len(self.vocabulary_)))` builds the matrix. A message with no known terms adds nothing, and its row stays empty.

</details>

### Step 3: logistic regression

Write `sigmoid`, `log_loss`, `logreg_grad` and `fit_logreg` in `logreg.py`:

```python
def sigmoid(z):
    """1 / (1 + exp(-z)), without overflow: exp(1000) is inf.

    For z >= 0 use 1 / (1 + exp(-z)); for z < 0 use exp(z) / (1 + exp(z)), so the exponent is never
    positive. Works on arrays (np.where evaluates both branches: compute exp(-abs(z)) once).
    """
    raise NotImplementedError("sigmoid: not written yet (Step 3)")
```

```python
def logreg_grad(X, y, w, b, lam):
    """The penalized loss and its gradients: log_loss(y, X @ w + b) + lam * sum(w ** 2).

    With p = sigmoid(X @ w + b) and n rows: dw = X.T @ (p - y) / n + 2 * lam * w, and
    db = mean(p - y). The bias isn't penalized. X may be a NumPy array or a scipy.sparse matrix:
    X @ w and X.T @ v work on both. Returns (loss, dw, db).
    """
    raise NotImplementedError("logreg_grad: not written yet (Step 3)")
```

```bash
uv run pytest test_logreg.py
```

`log_loss` starts from the scores `z`, not from probabilities, for Chapter 49's reason: a probability that rounds to 0 has a log of minus infinity. NumPy's `logaddexp(0, z)` is a stable `log(1 + exp(z))`, Chapter 49's `logsumexp` for the two numbers 0 and z. That's exactly a ham message's loss, `-log(1 - p)`, and a spam message's, `-log(p)`, is the same minus `z`.

The sigmoid test runs inside `np.errstate(over="raise")`, so an overflow is an error, not a warning. The last test trains for 3,000 epochs and requires your weights to match scikit-learn's to 4 decimal places.

<details><summary>Hint: np.where computes both sides</summary>

`np.where(z >= 0, 1 / (1 + np.exp(-z)), ...)` still computes `np.exp(-z)` for every element, including z of -1000, which overflows before `where` discards it. Compute `e = np.exp(-np.abs(z))` once, never more than 1, and build both branches from it.

</details>

### Step 4: metrics and the threshold

Write `confusion`, `precision_recall_f1`, `threshold_for_precision` and `roc_curve` in `metrics.py`:

```python
def threshold_for_precision(y, scores, target):
    """The threshold with the most recall whose precision is at least target, on these rows.

    A message is called spam when its score is >= the threshold. Try every distinct score as the
    threshold. Recall never rises with it, so the lowest one whose precision reaches target has the
    most recall. When several thresholds share that recall, the answer is the highest of them, because
    all it drops is ham. Returns (threshold, precision, recall), or None when none reaches target.
    """
    raise NotImplementedError("threshold_for_precision: not written yet (Step 4)")
```

```python
def roc_curve(y, scores):
    """The ROC curve: (fpr, tpr), two arrays, one point per threshold.

    Start at (0, 0), with no message called spam. Then lower the threshold through each distinct
    score, from the highest, and add the point (false positives / all ham, true positives / all
    spam) for calling spam every message scored at least that high. The last point is (1, 1).
    Matches scikit-learn's roc_curve with drop_intermediate=False.
    """
    raise NotImplementedError("roc_curve: not written yet (Step 4)")
```

```bash
uv run pytest test_metrics.py
```

The ROC test rounds scores to one decimal place, so many tie: tied scores are one threshold and one point, as in scikit-learn.

<details><summary>Hint: the ROC curve in four lines</summary>

Sort by score, highest first (`np.argsort(-scores, kind="stable")`). The cumulative sum of the sorted labels is the true positives after each row. Keep only the last row of each run of equal scores (where `np.diff` of the sorted scores isn't 0, plus the final row): those are the thresholds. False positives are the rows so far minus the true positives.

</details>

### Step 5: find the three leaks

`pipeline.py` is complete, and runs:

```python
def run(texts, labels, seed=0, lam=1e-4, target_precision=0.98, min_df=2, epochs=4000):
    """Splits 60/20/20, trains on the training rows, picks the threshold that reaches
    target_precision, and measures the test rows. Returns a Report."""
    labels = np.asarray(labels)
    vectorizer = Tfidf(min_df=min_df).fit(texts)
    X = vectorizer.transform(texts)
    order = np.random.default_rng(seed).permutation(len(texts))
    cut1, cut2 = int(0.6 * len(texts)), int(0.8 * len(texts))
    train, valid, test = np.sort(order[:cut1]), np.sort(order[cut1:cut2]), np.sort(order[cut2:])
    model = fit_logreg(X[train], labels[train], lam=lam, epochs=epochs)
    valid_scores = predict_proba(X[valid], model)
    test_scores = predict_proba(X[test], model)
    found = threshold_for_precision(labels[test], test_scores, target_precision)
    threshold = found[0] if found else 0.5
    return Report(
        train, valid, test, vectorizer, model, threshold,
        evaluate(labels[valid], valid_scores, threshold),
        evaluate(labels[test], test_scores, threshold),
    )
```

```bash
uv run pytest test_pipeline.py
```

Three tests fail, each naming what leaked. Fix `run` until all four pass, using what you built in Steps 1 to 4, without changing its arguments or its `Report`. Know its fallback, too: when no threshold reaches the target, `run` uses 0.5 and says nothing, so read `valid_metrics` before you trust a threshold. A real service would flag nothing, and alert someone.

<details><summary>Hint: what each set is for</summary>

Split with `split_by_text`, not a shuffle of rows. Fit the vectorizer on the training rows' texts, then transform every message. Choose the threshold from the validation rows' labels and scores, and use the test rows only for the last `evaluate`.

</details>

### Step 6: the real data

```bash
uv run python fetch.py
uv run python experiments.py all
```

`fetch.py` downloads a 203 KB zip from UCI and unpacks its 478 KB `SMSSpamCollection` into `data/` (in `.gitignore`), checks two SHA-256 hashes, and stops if they don't match. The experiments take under a minute and print this chapter's tables: the data, the comparison with scikit-learn, the three leaks, the penalty by cross-validation, and the heaviest words and the test mistakes. Your numbers should match the chapter's, apart from times, or differ in the last digit: every split and fold is seeded or hashed, but another machine's math library can add numbers in another order.

## Break it

1. **Shuffle rows.** In `split_by_text`, give each row a random bucket, `np.random.default_rng(seed).random(len(texts))`, instead of hashing its text. Three tests fail, two in `test_split.py`: `123 messages have copies on two sides, such as 'free holiday for you! text win to 39897'`, and `a message must keep its side (train) when new messages arrive: hash it, don't shuffle`. The third, in `test_pipeline.py`, says `114 messages are in training and also in validation or test, such as 'thanks for the pizza, it was nice'`.
2. **Count words, not messages.** In `Tfidf.fit`, update the document frequencies with `tokenize(text)` instead of its `set`. Two tests fail. The hand-worked one says `idf = ln((1 + n) / (1 + df)) + 1, with df counting messages, not occurrences: got [1.69314718 1.28768207 1.28768207 1.28768207]`: "free" appeared twice in one message and counted as two. The comparison with scikit-learn fails with `idf, min_df=1`.
3. **The textbook sigmoid.** Write `sigmoid` as `1 / (1 + np.exp(-z))`. It gives the right numbers, with a warning, but the test turns warnings into errors: `FloatingPointError: overflow encountered in exp`, at z of -1000.
4. **Ship the leaks.** Run `uv run pytest test_pipeline.py` on the starter's pipeline, after Step 4. Three tests fail. The first says `111 messages are in training and also in validation or test, such as 'thanks for the pizza, it was nice'`. The second, `the vectorizer's vocabulary and weights must come from the training messages alone`. The third, `flipping every test label moved the threshold from 0.8665298975691393 to 0.5: it was tuned on the test set`. The fourth, checking the report's shape, passes: leaks don't crash.

## Check

**1. Your model is 96.8% accurate on test. Why isn't that good news on its own?**

<details><summary>Answer</summary>

Because 85% of the test messages are ham, a model that never flags anything is 85.0% accurate. Accuracy hides which mistakes the model makes. Report precision and recall (or the confusion matrix) at the threshold you'll ship, and say what each mistake costs.

</details>

**2. Why does the lab split by a hash of the normalized text, rather than shuffling rows?**

<details><summary>Answer</summary>

Shuffling rows puts copies of a message on both sides, so the test set measures memory: with a weak penalty, the model got every copied test row right. Grouping by text keeps copies together, and a hash, unlike a shuffle, gives each message the same side forever, so new data never moves an old test message into training.

</details>

**3. You fitted TF-IDF on all 5,574 messages before splitting. What leaked, and why did it barely change the scores here?**

<details><summary>Answer</summary>

The test messages chose part of the vocabulary and set every word's rarity, so the features were shaped by data the model shouldn't have seen. It changed little here because the vectorizer never looks at labels: it learned which words exist, not which ones mean spam. A step that uses labels, such as picking the words most common in spam, leaks far more, and a leak's size isn't known until it's measured, so the rule is to fit everything on the training rows.

</details>

**4. Cross-validation chose `lam` of 3e-6, while the lab's pipeline uses 1e-4. What does the penalty trade, and why does a heavy one wreck F1 at 0.5?**

<details><summary>Answer</summary>

The penalty trades fit for stability: a large one keeps weights small, so the model can't fit noise but also can't fit the pattern fully (bias); a small one fits both (variance). The best is in between, where the folds' loss is lowest. A heavy penalty shrinks every score toward the base rate, 13% spam, so few messages reach 0.5; the model still ranks well, and a lower threshold finds the spam.

</details>

**5. Your filter met 98% precision on validation and 97% on test. A teammate proposes moving the threshold until test shows 98% too. What do you say?**

<details><summary>Answer</summary>

That turns the test set into a second validation set, and the 98% it then shows is met by construction, not measured. The honest estimate is the 97%. If 98% matters, choose a stricter target on validation, collect more validation data, so one misjudged message moves precision less, or retrain; then measure on a fresh test set.

</details>

## Hard problems

**1. Naive Bayes.** The classic spam filter counts how often each word appears in spam and in ham, and scores a message by adding the logs of those frequencies, smoothed so an unseen word isn't impossible. (Multiplying hundreds of tiny numbers would round to 0; adding their logs doesn't.) Write multinomial Naive Bayes from scratch on word counts, test it against scikit-learn's `MultinomialNB`, and compare it with your logistic regression on the same split. (*Multinomial* is the version that uses how often each word appears, not only whether it does.) Done when your table gives both models' test precision, recall, F1 and AUC at validated thresholds, and their training times.

<details><summary>Answer</summary>

Naive Bayes trains in one pass, by counting, and needs no learning rate. It assumes the words are independent given the class (that among spam, seeing "claim" makes "prize" no likelier), which they aren't, so its probabilities pile up near 0 and 1. In the sandbox, scikit-learn's version on the same split reached 97.3% precision and 88.9% recall at its validated threshold (92.9% F1), close to the logistic regression tuned by cross-validation (`lam` 3e-6), but an AUC of 0.969 against its 0.994: it ranks the borderline messages worse.

</details>

**2. Calibration.** Bin the validation scores (0 to 0.2, 0.2 to 0.4, and so on), and compare each bin's mean score with its real share of spam. Do it for `lam` of 1e-4 and 3e-6. Done when your write-up has both tables and says which model's scores can be used as probabilities, for the minimum-cost threshold above.

<details><summary>Answer</summary>

A heavy penalty makes the scores timid: in the sandbox, at 1e-4, messages scored around 0.54 were 82% spam, and those around 0.71 all spam. At 3e-6, fitted with scikit-learn's solver at `tol=1e-8`, most messages sat in the end bins, where mean scores of 0.008 and 0.965 met shares of 0.5% and 100%. The three middle bins held only 22 messages between them, too few to measure a share closely. scikit-learn's `CalibratedClassifierCV` fixes timid or overconfident scores with a second, small model fitted on held-out data. Naive Bayes is the opposite case: its scores are overconfident.

</details>

**3. Kaggle: NLP with Disaster Tweets.** Kaggle's [Natural Language Processing with Disaster Tweets](https://www.kaggle.com/competitions/nlp-getting-started) asks which tweets are about real disasters, scored by F1. It needs a free Kaggle account and accepting the competition's rules to download its data. Run your workflow on it: look for repeated tweets, split by text, fit on training rows, choose the threshold for F1 on validation, and submit. Done when your write-up compares your validation F1 with the leaderboard's score for your submission, and explains the gap.

**4. Spam that misspells.** Copy the test set, and in each spam message replace e with 3, i with 1, o with 0 and a with 4, in either case. Compare word features with character n-grams (scikit-learn's `TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=2)`, which takes every run of 3 to 5 characters inside each word) on the clean and the disguised test sets. Done when your table shows recall on both for both, and your write-up says what a real filter would add.

<details><summary>Answer</summary>

Word features fail when the words change: in the sandbox, at `lam` 3e-6 with scikit-learn's solver at `tol=1e-8`, and each threshold chosen on validation, recall fell from 86% to 29%. Character n-grams kept the pieces with no vowel to swap, such as "txt", "www" and "150p", and fell from 87% to 58%, while flagging nothing wrongly. A real filter normalizes look-alike characters before tokenizing, adds signals spammers can't easily change (the sender, links, how many recipients got the same text), and retrains on recent spam.

</details>

**5. Design drill: a spam detection system.** Work through AlgoMaster's [Spam Detection ML System Design](https://algomaster.io/learn/ml-system-design/design-spam-detection-system) for a messaging app with 100 million users, with Chapter 39's design-doc kit. Done when your doc covers labels (user reports, delayed and biased), features (content, sender and network), a model that scores each message in under 50 ms, thresholds by action (warn, hide, block), shadow mode and an A/B test with a guardrail, and how you'll catch spammers adapting.

<details><summary>Answer</summary>

A strong design scores in stages: cheap rules and sender reputation first, a fast model next, and a heavier model or a person for the uncertain middle. It treats user reports as noisy labels, keeps a random unfiltered slice for unbiased evaluation, and chooses thresholds per action from their costs. It retrains on a schedule, tests by time, monitors the flagged share and the score distribution daily, and alerts on a sudden shift, which is often a new spam campaign.

</details>

## Write-up

In `notes/ch50.md`, write three things. First, the workflow's eight steps in your own words, with the mistake each one guards against. Second, your experiment tables, with one sentence under each on what surprised you. Third, the three leaks in the starter's pipeline: where each was, and a place one of them could hide in a feature you know.

## At work

Find a decision in your product made by a model or a threshold: ranking, spam, fraud, recommendations, or an alert.

1. Find how it was evaluated before launch: what was held out, and how the split was made.
2. Find the online metric it's judged by now, and whether anyone watches it.
3. Find how its threshold, or its equivalent, was chosen.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find an evaluation that tested on data the model trained on, raise it through your team's usual channel, never in this repo.
