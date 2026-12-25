# Part VI: where a picture would help (Chapters 48 to 54)

Read on 2026-12-25, all seven chapters start to end. Line numbers are those of `book/part-6-ml-foundations/` that day. `ref` means `/tmp/claude-0/s/213344947923/scratchpad/refsol/solutions/labs/`. `work` means `/tmp/claude-0/s/213344947923/scratchpad/find/part-6-work/`, which holds my small runs of the reference code. Every "made up" number below was computed with the reference functions, and the quiet line says it's made up.

## Table

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 48.1 | "Broadcasting lets arrays of different shapes combine" (34) | Interactive | Three subtractions from one table, one silently wrong | NumPy's broadcasting rules; computed | 3 | M |
| 48.2 | "Its gradient follows from the chain rule" (95) | Interactive | A line's errors on the left, the loss's slope on the right | `mse`, `mse_grad` | 3 | M |
| 48.3 | "A model with many weights has a curvature for every direction" (167) | Interactive | A path down a narrow valley, by learning rate and scaling | Lines 165 to 194; computed | 3 | M |
| 48.4 | "Each row pushes its true class's score up" (235) | Interactive | Probabilities minus the label, as pushes on three scores | `softmax`, `cross_entropy_grad` | 2 | M |
| 49.1 | "Each message gets a score `z = x @ w + b`" (85) | Interactive | One message, word by word, to a probability of spam | The lab's trained model | 3 | M |
| 49.2 | "A model gives scores; a product needs a yes or no" (128) | Interactive | A threshold sliding over real scores, trading precision for recall | The lab's validation and test scores | 3 | M |
| 49.3 | "the classic U of bias against variance" (155) | Chart | Training loss against held-out loss, by penalty | Table at 145; training loss measured | 2 | S |
| 49.4 | "Three leaks" (159) | Interactive, in the existing picture | Where each leak crosses from the test set | Lines 161 to 165 | 2 | M |
| 50.1 | "keep the split that lowers the squared error the most" (41) | Interactive | A threshold sliding over eight points, and each gain | `best_split` | 3 | M |
| 50.2 | "fit a small tree to the *residuals*" (80) | Interactive | Boosting tree by tree: what's left, and what's added | `fit_boosting` | 3 | M |
| 50.3 | "k-means picks k centers" (140) | Interactive | Assign, move, repeat, and one start that gets stuck | `assign`, `lloyd`, `inertia` | 2 | L |
| 51.1 | "The activation is what makes depth worth anything" (20) | Interactive | ReLUs adding bends until they follow a curve | Computed | 3 | M |
| 51.2 | "applying the chain rule at each node" (31) | Interactive, in the existing picture | The backward pass, one node and one local slope at a time | `scalar.py` | 2 | M |
| 51.3 | "Two rules make it correct" (35) | Interactive | A value used twice: right, too early, and overwritten | `Value.backward` | 3 | M |
| 51.4 | "the outputs shrank a thousandfold or more by layer 9" (102) | Chart | Signal and gradient at each of nine layers | `experiments.py depth` | 2 | S |
| 52.1 | "Slide it one pixel and repeat" (46) | Interactive | A 3 by 3 kernel over an edge, with padding and stride | `conv2d`, `out_size` | 3 | M |
| 52.2 | "each unit depends on a 32-by-32 region" (90) | Static | How far each layer sees in the image | `SmallCNN`; computed | 2 | S |
| 52.3 | "an image's answer depends on which other images share its batch" (111) | Interactive | One image, two batches, two modes | Line 107; PyTorch's `BatchNorm2d` | 2 | M |
| 52.4 | "In practice the rate changes during training" (161) | Chart | Four learning-rate schedules and what each scored | `warmup_cosine`; table at 177 | 2 | S |
| 53.1 | "Attention lets each position gather information" (24) | Interactive | One query, its scores, weights and blend, by position | `attention`, `causal_mask` | 3 | M |
| 53.2 | "A *causal mask* sets the score of every later position" (37) | Interactive | Who sees what, and the token each must predict | Lines 18 and 37 | 2 | S |
| 53.3 | "Run naively, each step recomputes every earlier position" (154) | Interactive | Generation with and without a KV cache, past the window | `generate` | 3 | M |
| 53.4 | "**Reshape straight to heads.**" (419) | Static | A right split and a wrong one, number by number | `split_heads` | 2 | S |
| 54.1 | "So the lab splits by time, … into three windows" (22) | Static | What trains on which window, twice | `pipeline.py` | 3 | S |
| 54.2 | "Picture the ratings as a table" (58) | Static | Two thin tables giving every cell a score | Line 58's numbers | 2 | S |
| 54.3 | "In-batch negatives, corrected" (77) | Interactive | One row of a batch: raw, divided by 0.1, corrected | `in_batch_loss` | 3 | M |
| 54.4 | "The *population stability index* (PSI)" (200) | Interactive | Shares moving between bins, and what each adds | `psi`, `status` | 2 | M |
| Map | The part page | Static | The recommender, and the chapter behind each piece | The chapters | 2 | S |

20 interactive, 5 static, 3 charts. 14 of rank 3, 14 of rank 2. If time is short, build 53.1, 53.3, 50.1, 50.2 and 49.2 first.

## Existing pictures

Every one except `ch48` and `ch51` also lacks the quiet line under its title. In the six with connectors (all but `ch48`), the arrows are in the faint axis grey; the house style now asks for `--cds-text-secondary`.

| File | Verdict | Fix |
| --- | --- | --- |
| `ch48-learning-rate.png` | Right: I measured the steps against factors 0.5, -0.5 and -1.2. It sits after the eigenvalue paragraph (167), but it draws the easing paragraph (165). | Move it up, to follow line 165. 48.3 then takes its place. |
| `ch49-workflow.png` | Right. Its red line of "leaks to avoid" is a list, not a picture. | Upgrade in place: 49.4. |
| `ch50-tree.png` | Right: a rerun gave the same thresholds (5.037, 3.126, 6.818), counts and means. | None beyond the connectors and the quiet line. |
| `ch51-graph.png` | The numbers are right. `∂L/∂x` appears in all six boxes, and the book never defines the sign: no chapter of Part VI's text contains "∂". The rule at the bottom is easy to miss. | Upgrade in place: 51.2. At least add to the quiet line: "∂L/∂x is how fast L changes with x." |
| `ch52-im2col.png` | Right, readable, next to its words. | None beyond the connectors and the quiet line. |
| `ch53-block.png` | Right against `model.py`. The two layer norms are grey like the block behind them, and grey now means "waiting". | White fill for the two layer norms. |
| `ch54-stages.png` | Two faults. The batch pipeline "trains the sources", with one arrow, to Two towers; it also trains the factorization and the ranker (`pipeline.py`, `fit_stage` and `train_ranker`). And "seen, counts" enters Union, though the counts are Popularity's score (`recommend_for`'s docstring in `serve.py`). | Box text: "trains both models and the ranker, and builds the store". Label that arrow "seen movies" only, and add an arrow "counts" from the store to Popularity. |

## Chapter 48

### 48.1 · NumPy lines shapes up from the right (rank 3, interactive, M)

- **Where:** "Python and NumPy, for this part", after "Two habits matter more than any syntax." (34).
- **Why words struggle:** `axis`, `keepdims` and shapes such as `(3,)` arrive as table rows, and the text calls broadcasting "the most common source of silent bugs" without showing one. Likely mistake: subtracting one number per row from the columns.
- **Title:** "A row of three numbers is subtracted from every row, whatever you meant". **Quiet line:** "NumPy matches shapes from the right. The table is made up."
- **What it shows:** the 3 by 3 table `[[1,2,3],[0,5,1],[5,5,8]]`, the thing subtracted (drawn as a row or a column, repeated faintly to fill 3 by 3), and the result. Three buttons:
  1. **Column means, (3,):** 2, 4, 4 as a row. Result `[[-1,-2,-1],[-2,1,-3],[3,1,4]]`. "Right: each column loses its own mean."
  2. **Row maxes, (3,):** 3, 5, 8 lie as a row. Result `[[-2,-3,-5],[-3,0,-7],[2,0,0]]`. Red word "wrong": the 2 shows it, since nothing should be above 0. "No error."
  3. **Row maxes, (3, 1):** 3, 5, 8 stand as a column. Result `[[-2,-1,0],[-5,0,-4],[-3,-3,0]]`. "`keepdims=True`: each row's largest becomes 0."
- **First state:** button 2.
- **Facts:** lines 34, 48 and 49; NumPy's broadcasting page (linked at 272). Computed in `work/b1.py`.
- **Beside it:** "Press the two **Row maxes** buttons: the numbers subtracted are the same, and only one shape does what was meant."
- **Leave out:** `logsumexp` itself (Step 6). Name no function; the table is just numbers.

### 48.2 · Every error, times its feature, adds up to the slope (rank 3, interactive, M)

- **Where:** "A line through the data", after "Its gradient follows from the chain rule." and its code block (95 to 103).
- **Why words struggle:** `X.T @ r` hides the sum, and the text moves from houses to a curve of loss without saying they're different planes. Likely mistake: reading the U in the next picture as the data.
- **Title:** "Every error, times its feature, adds up to the slope". **Quiet line:** "Left: four made-up rows and the line y = w × x. Right: the loss at every w."
- **What it shows:** left, points (1, 3), (2, 3), (3, 7), (4, 7.5), the line, and a vertical stick from each point to it. Under each stick, feature × error. Right, the loss curve against w, a dot, and its tangent. Controls: a **w** slider, 0 to 3.5; **Take a step** (learning rate 0.05); **Reset**.
  - w = 1: errors -2, -1, -4, -3.5; products -2, -2, -12, -14; sum -30; times 2/4 gives slope -15; loss 8.31.
  - Steps from 1: 1.75, 1.94, 1.98. At w = 2: slope 0, loss 0.81, and the errors are still there.
- **First state:** w = 1. Bold line: "-30 × 2/4: slope -15, so w goes up".
- **Facts:** `mse` and `mse_grad` in `ref/ch48-math/linreg.py`, with b fixed at 0; table in `work/a48.py`. Loss = 7.5w² - 30w + 30.8125.
- **Beside it:** "The line lives among the data; the U lives among the weights. Move **w** and watch the far points: their errors count most, because each is multiplied by its feature."
- **Leave out:** the two-weight case, and the lab's 3-row test example.

### 48.3 · The steep direction sets the limit, and the flat one crawls (rank 3, interactive, M)

- **Where:** "The learning rate, and the edge of divergence", after "A model with many weights has a curvature for every direction you can move them." (167). The existing picture moves up one paragraph. "Scaling the features" (187) then points back to it.
- **Why words struggle:** eigenvalues, a zigzag and a ratio of curvatures are one shape, a narrow valley, told across three passages. Likely mistake: thinking a smaller rate fixes unscaled features.
- **Title:** "The steep direction sets the limit, and the flat one crawls". **Quiet line:** "Rings join points of equal loss. Two weights, made up. The best is at the center."
- **What it shows:** elliptical rings, a path from (1, 1), a dot per step. Buttons for the shape: **Raw: 25 to 1**, **Scaled: 1 to 1**. Buttons for the **Rate**, as a share of the edge: 0.1, 0.5, 0.9, 0.99, 1.05.
- **Steps until both weights are within 1% of the way:** at 25 to 1: 574, 113, 62, 228, never. At 1 to 1: 21, 1, 21, 228, never. At 1.05 the path leaves the frame, in red, "diverges".
- **First state:** 25 to 1 at 0.9, the first 20 steps drawn. Bold: "62 steps".
- **Facts:** each step multiplies a direction by `1 - lr * curvature` (165, 167): steep `1 - 2s`, flat `1 - 2s / ratio`; steps = ceil(ln 0.01 / ln of the larger size). Real ratios are 7.7e7 and 1.09 (191, 192), so say that 25 is drawn because 77 million can't be. Checked in `work/b1.py`.
- **Beside it:** "Press **Scaled** and the valley becomes a bowl: the same rate now suits both directions."
- **Leave out:** momentum and Adam (Hard problem 1), and a start with almost no steep error (Check 3's answer).

### 48.4 · What the true class gains, the others give up (rank 2, interactive, M)

- **Where:** "Softmax and cross-entropy", after "Here `one_hot(labels)` is an array of zeros with a 1 in each row's true class." (235).
- **Why words struggle:** the formula is short, but three lists (scores, probabilities, label) meet in it, and the loss is a fourth number.
- **Title:** "What the true class gains, the others give up". **Quiet line:** "One example, three classes. Arrows show the push on each score."
- **What it shows:** three columns, A, B and C, with scores 1, 2, 3, probability bars 0.090, 0.245, 0.665, and a push arrow on each. Buttons: **True class** A, B, C; **Take a step** (rate 1); **Reset**.
  - A true: pushes +0.910, -0.245, -0.665; loss 2.41. B true: loss 1.41. C true: pushes -0.090, -0.245, +0.335; loss 0.41.
  - Steps with A true: loss 2.41, 1.22, 0.59, 0.34, 0.24.
- **First state:** A true. Bold: "Loss 2.41. The three pushes add up to 0".
- **Facts:** `softmax`, `cross_entropy` and `cross_entropy_grad` in `ref/ch48-math/softmax.py`; the scores 1, 2, 3 are the table's (219). A push is minus the gradient. Changing the true class resets the scores.
- **Beside it:** "Change the **True class** and watch which arrow points up."
- **Leave out:** temperature (Chapter 40's), and the loss of a model that knows nothing (Check 4).

## Chapter 49

### 49.1 · One message, word by word, to a probability (rank 3, interactive, M)

- **Where:** "Logistic regression", after "Chapter 48 ended with a classifier for k classes; with two, it's *logistic regression*." and its code block (85 to 91).
- **Why words struggle:** TF-IDF, a weighted sum and the sigmoid come from two sections and three formulas, with no single message followed through. Likely mistake: thinking one word such as "free" decides.
- **Title:** "Each word votes, and the sigmoid turns the total into a probability". **Quiet line:** "Weights from the lab's model at `lam` 1e-4. Right votes for spam, left for ham."
- **What it shows:** eight word buttons: call, me, when, you, are, free, now, prize. Each chosen word gets a row, "0.49 × 3.23 = +1.60", and a bar. Below, bias -2.64 plus the votes gives z, marked on a small sigmoid curve with p and the threshold 0.49.
- **First state:** "call me when you are free": z -0.61, p 0.35, "ham". Adding **now** gives 0.53, "spam". Only call and free: 0.94.
- **Facts:** `Tfidf.transform`, `sigmoid` and `predict_proba` in `ref/ch49-workflow/`; the eight idf values, weights and the bias are in `work/ch49-message.json`, from `run(texts, labels)`. Value = idf ÷ the row's length, so every vote changes when a word joins. Check against: call + free 0.943; none chosen, 0.067. Threshold 0.4909.
- **Beside it:** "Press **now** and a friend's message crosses the line. The order of the words changes nothing."
- **Leave out:** the ranked list of heaviest words (Step 6 prints it), and misspelled words (Hard problem 4).

### 49.2 · Slide the threshold: precision against recall (rank 3, interactive, M)

- **Where:** "Choosing a threshold", after "A model gives scores; a product needs a yes or no." (128).
- **Why words struggle:** precision, recall, threshold and two sets of data move together. Likely mistake: expecting precision to rise steadily with the threshold (it dips), or expecting 98% to hold on new messages.
- **Title:** "A higher threshold hides fewer friends and misses more spam". **Quiet line:** "Real scores from the lab. Up: spam. Down: ham. Scores under 0.1 aren't drawn."
- **What it shows:** bars per 0.05 of score from 0.1 to 1, spam above the axis, ham below; a movable threshold line; right of it, blue spam caught and red ham "hidden by mistake". Controls: a **Threshold** slider, 0.10 to 0.95; buttons **Validation**, **Test**.
  - Validation: 0.30: 120 spam, 7 ham, 94.5% and 93.0%. 0.45: 112 and 3, 97.4% and 86.8%. 0.49: 112 and 2, 98.2% and 86.8%. 0.51: 111 and 0, 100% and 86.0%.
  - Test at 0.49: 131 and 4, 97.0% and 80.9%, as the chapter's table says.
- **First state:** Validation at 0.49, the lowest to reach 98%.
- **Facts:** bins and counts at every 0.01 in `work/ch49-thresholds.json`; under 0.1 lie 915 ham and 2 spam (validation), 826 and 6 (test). Functions: `confusion`, `precision_recall_f1`. The numbers match lines 98 and 137.
- **Beside it:** "Set the **Threshold** on Validation, then press **Test** without moving it: 98% becomes 97%."
- **Leave out:** advice on moving the threshold to make Test show 98% (Check 5).

### 49.3 · Too light a penalty memorizes, too heavy a one can't learn (rank 2, chart, S)

- **Where:** "Cross-validation and the penalty", after "The loss falls as the penalty shrinks, then rises again below 3e-6" (155).
- **Why words struggle:** the table has only held-out loss, so "fits the noise of its training rows" has nothing to show it. This is the book's first overfitting.
- **Title:** "Too light a penalty memorizes; too heavy a one can't learn". **Quiet line:** "Average of 5 folds by text. Lower is better."
- **What it shows:** two lines over seven penalties on a log axis, light on the left. Held-out loss in blue, training loss in grey. The gap at the left is labeled "memorizing", the joined ends at the right "both bad", the lowest blue point "3e-6".

| Penalty | 1e-7 | 1e-6 | 3e-6 | 1e-5 | 3e-5 | 1e-4 | 1e-3 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Training | 0.0039 | 0.0056 | 0.0102 | 0.0202 | 0.0403 | 0.0815 | 0.2333 |
| Held out | 0.0729 | 0.0574 | 0.0554 | 0.0591 | 0.0711 | 0.1014 | 0.2383 |

- **Facts:** held out is line 145's table. Training isn't in the book: I measured it with the same folds and solver (`work/a49b.py`), and the held-out column came back identical. The sentence beside it must say so, or `lambda` in `experiments.py` should print it.
- **Beside it:** "Read the gap between the lines, not only the lower one: at 1e-7 the model is nearly perfect on what it trained on."
- **Leave out:** the folds by row, and F1.

### 49.4 · Where each leak crosses (rank 2, interactive, in the existing picture, M)

- **Where:** the existing widget at line 32. "Three leaks" (159) gets a sentence that points back to it.
- **Why words struggle:** all three leaks are the same event, information crossing from the test set, but each is told with different numbers.
- **Title and quiet line:** keep the title. Quiet line: "Press a leak to see what crosses from the test set."
- **What it shows:** the present drawing, plus four buttons replacing the red list. Each leak draws one red arrow labeled "leak", and the bold line gives its cost:
  1. **No leak:** as now.
  2. **Copies:** Training to Test. "110 of 1,115 test rows have a copy in training"; the top box says "split by row".
  3. **Features:** Test to "Learns the vocabulary". "4,267 words from every message, against about 3,100".
  4. **Threshold:** Test to the threshold. "98.4% to 99.2% reported; 95.0% to 97.0% when chosen on validation".
- **First state:** **No leak**.
- **Facts:** lines 161 to 165; the starter's `run` (400 to 419).
- **Beside it (at 159):** "Go back to the picture of the three sets and press each leak: every one is an arrow that shouldn't exist."
- **Leave out:** which lines of `pipeline.py` to change (Step 5).

## Chapter 50

### 50.1 · One question: try every threshold, keep the best (rank 3, interactive, M)

- **Where:** "Decision trees", after "A tree asks one question at each node" and its `gain` line (41 to 45).
- **Why words struggle:** `s_left ** 2 / n_left + ...` doesn't look like squared error, and the search over thresholds is one clause. The existing picture shows the finished tree, not how a question is chosen.
- **Title:** "The best threshold is the one that leaves the smallest errors". **Quiet line:** "Eight made-up neighborhoods. Each side predicts its own mean."
- **What it shows:** above, points at income 1.5, 2, 2.5, 3.5, 4.5, 5.5, 6.5, 8 with values 1.0, 1.4, 1.2, 1.8, 2.0, 3.4, 3.0, 4.2; a movable threshold; each side's mean as a level line, with a stick from each point. Below, seven gain bars, the current one blue. Control: **Threshold** slider with seven stops.

| Threshold | 1.75 | 2.25 | 3 | 4 | 5 | 6 | 7.25 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Gain | 1.79 | 2.94 | 5.29 | 6.48 | 7.91 | 4.86 | 4.35 |

- **First state:** 5: means 1.48 and 3.53. Bold: "Squared error 9.34, down to 1.43: gain 7.91". Small line: "7.4²/5 + 10.6²/3 - 18²/8".
- **Facts:** `best_split` in `ref/ch50-classic/tree.py` returns threshold 5.0 and gain 7.905; table in `work/a50.py`.
- **Beside it:** "Slide the **Threshold**. A real tree does this for every feature and every gap between values; on the 16,512 training rows, the winner was income at 5.04."
- **Leave out:** running sums (Hint 1), and ties and rounding (Break it 1).

### 50.2 · Boosting: each tree fits what's left (rank 3, interactive, M)

- **Where:** "Many trees: forests and boosting", after "A forest lowers variance" and the pseudocode (80 to 87).
- **Why words struggle:** "a step of gradient descent, taken in the space of functions" is the hardest sentence in the chapter, and four lines of code carry the whole loop. Likely mistake: thinking each tree predicts the price.
- **Title:** "Each new tree is fitted to the errors, not to the values". **Quiet line:** "The same eight points. One-question trees, learning rate 0.5, to keep it visible."
- **What it shows:** above, the points and the model's stepped line F. Below, the errors `y - F` as bars from 0, with the next tree's two levels drawn through them. Buttons: **Add a tree**, **Remove it**, from 0 to 6 trees.
- **Values:** mean squared error 1.17, 0.43, 0.23, 0.10, 0.05, 0.04, 0.02. Tree 1 splits at 5, levels -0.77 and +1.28; tree 2 at 3, -0.67 and +0.40; tree 3 at 7.25, -0.16 and +1.11.
- **First state:** 1 tree added, tree 2 drawn over the errors. Bold: "Mean squared error: 1.17, now 0.43".
- **Facts:** `fit_boosting(X, y, learning_rate=0.5, max_depth=1)` in `ref/ch50-classic/boost.py`; steps in `work/a50.py`. The lab uses depth 3 and rate 0.1 (85, 86): the quiet line must keep the difference.
- **Beside it:** "Press **Add a tree**: half of the lower steps moves up into the line, and the errors shrink."
- **Leave out:** a validation curve or a stopping point (Hard problem 4), and fitting trees to `y` (Break it 2).

### 50.3 · k-means stops, but where depends on the start (rank 2, interactive, L)

- **Where:** "Clustering with k-means", after "Everything so far learned from labels: *supervised* learning." (140).
- **Why words struggle:** six ideas in one paragraph: assign, move, inertia, local minimum, k-means++ and several starts. Likely mistake: expecting the same groups from any start.
- **Title:** "k-means always stops, but not always at the best groups". **Quiet line:** "Ten made-up points, three centers. A line joins each point to its center."
- **What it shows:** points in three clear groups, and three centers (blue squares). Buttons: **Start A**, **Start B**, **Back**, **Next**. Next alternates "assign" and "move".
  - Start A: inertia 28.74 (assign), 15.64 (move), 9.86, 3.66, then nothing changes: stop.
  - Start B: 45.86, 19.84, stop: two centers share one group, and one covers two.
- **First state:** Start B, stopped. Bold: "Inertia 19.84; Start A reaches 3.66".
- **Facts:** points `(1,1) (1.6,1.8) (2.1,1) (1.2,4.6) (2,5.2) (1.9,4.1) (6.8,2.9) (7.4,2.2) (7.9,3.1) (7.2,3.6)`; A starts at points 1, 2 and 7, B at 1, 7 and 10. Port `assign`, the move and `inertia` from `ref/ch50-classic/kmeans.py`; traces in `work/a50b.py`. Edge: a center with no rows stays put (neither start needs it).
- **Beside it:** "Step through **Start A**, then **Start B**: the rules are the same, and only the first three centers differ."
- **Leave out:** the k-means++ draw's code (Step 5).

## Chapter 51

### 51.1 · Each ReLU adds one bend (rank 3, interactive, M)

- **Where:** "Neurons and layers", after "The activation is what makes depth worth anything." (20).
- **Why words struggle:** "each layer can fold the space, and the network can fit curves and corners" asks for a picture the reader doesn't have.
- **Title:** "Each ReLU adds one bend; without them, any number of neurons draws a straight line". **Quiet line:** "One input, one hidden layer. The weights are worked out by hand, not trained."
- **What it shows:** the target curve sin(x) from 0 to 5 in grey, the network's output in blue, a dot at each bend, and faintly each neuron's own bent line. Controls: a **Neurons** slider, 2 to 8; **ReLU** on or off.
- **Largest gap from the curve, ReLU on:** 0.65, 0.28, 0.18, 0.12, 0.09, 0.06, 0.05 for 2 to 8 neurons. Off: one straight line, whatever the count.
- **First state:** 4 neurons, ReLU on. Bold: "4 neurons, 4 straight pieces: at most 0.18 from the curve".
- **Facts:** N neurons `w_i * relu(x - t_i)`, with `t_i` at N equal steps from 0, `w_1` the first piece's slope and each later `w_i` the change of slope; off drops the relu. Values in `work/a51b.py`. Start at 2: with 1 neuron the switch changes nothing.
- **Beside it:** "Turn **ReLU** off: the same weights collapse into one line, as `X @ (W1 @ W2)` says. Then add **Neurons** with it on."
- **Leave out:** a claim that this straight line is the best one, or that training finds these weights.

### 51.2 · The backward pass, one node at a time (rank 2, interactive, in the existing picture, M)

- **Where:** the existing widget at line 33, after "To train, you need the loss's gradient with respect to every weight." (31).
- **Why words struggle:** the picture shows every gradient at once, and the rule that makes them ("the one after it times a local slope") is a footnote. The reader must rebuild the order.
- **Title:** keep it. **Quiet line:** "L = (w × x + b)². ∂L/∂x is how fast L changes when only x moves."
- **What it shows:** the present graph. **Back** and **Next** walk it; the current node is blue, its edges carry the local slope, and gradients not reached yet are dimmed.
  1. Forward: -6, -1, 1.
  2. ∂L/∂L = 1.
  3. Square: slope 2z = -2, times 1: ∂L/∂z = -2.
  4. Plus: slope 1 both ways: p and b get -2.
  5. Times: slope for x is w = -2, so 4; slope for w is x = 3, so -6.
- **First state:** the finished graph, as now, every number drawn. Bold: "∂L/∂w = -6: raise w a little, and L falls six times as much".
- **Facts:** the picture's own numbers, right by hand; `__mul__`, `__add__` and `__pow__` in `ref/ch51-autograd/scalar.py`.
- **Beside it:** "Press **Next**: each node needs only the number arriving from its right and its own slope."
- **Leave out:** `_backward` code (Hint 1).

### 51.3 · A value used twice must wait for both answers (rank 3, interactive, M)

- **Where:** the paragraph "Two rules make it correct." (35). The existing graph has no value used twice, so it can't show either rule.
- **Why words struggle:** the two rules guard against two mistakes that both run and give a wrong number.
- **Title:** "A value used twice adds both gradients, then passes them on". **Quiet line:** "c = 3 × x, d = c + 1, L = c × d, with x = 2, so L = 42."
- **What it shows:** x, c, d and L; c feeds L directly and through d. Numbered arrows backward. Three buttons:
  1. **Both rules:** c gets 7 from L, then 6 through d: 13. x gets 13 × 3 = 39.
  2. **c goes too early:** c passes 7 × 3 = 21 to x, then receives 6 that x never hears of. x = 21, red, "6 lost".
  3. **`=` instead of `+=`:** the 6 overwrites the 7. x = 18, red, "7 lost".
- **First state:** button 1, all arrows drawn. Bold: "∂L/∂x = 39".
- **Facts:** L = 9x² + 3x, so 18x + 3 = 39. `Value.backward` gives 39, 13 and 6 (`work/a51.py`). None of the lab's tests uses this graph.
- **Beside it:** "Press the two wrong ways: neither raises an error, and x's gradient comes out 21 or 18."
- **Leave out:** how to compute a topological order (Hint 2).

### 51.4 · Small starting weights fade layer by layer (rank 2, chart, S)

- **Where:** "Starting weights and the learning rate", after "With a fixed small spread, the outputs shrank a thousandfold or more by layer 9" (102).
- **Why words struggle:** the table gives layers 1 and 9 in powers of ten; that the fading compounds at every layer, in both directions, stays hidden.
- **Title:** "With small starting weights, the first layer hears almost nothing". **Quiet line:** "A 10-layer ReLU network before training. Each gridline is ten times the last."
- **What it shows:** two panels over layers 1 to 9, log scale. "Going forward: spread of the outputs", "Coming back: size of the gradient". Two lines each: spread 0.05 in red, "fades"; He in blue.
- **Values:**

| Layer | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Out, 0.05 | 1.2e-1 | 3.4e-2 | 9.9e-3 | 2.4e-3 | 6.6e-4 | 1.5e-4 | 4.0e-5 | 1.2e-5 | 2.6e-6 |
| Out, He | 4.1e-1 | 4.3e-1 | 4.4e-1 | 3.8e-1 | 3.7e-1 | 2.9e-1 | 2.8e-1 | 3.0e-1 | 2.2e-1 |
| Gradient, 0.05 | 8.2e-7 | 3.0e-6 | 1.0e-5 | 3.9e-5 | 1.3e-4 | 4.6e-4 | 1.6e-3 | 6.4e-3 | 2.4e-2 |
| Gradient, He | 7.3e-2 | 7.3e-2 | 7.3e-2 | 7.7e-2 | 7.4e-2 | 7.3e-2 | 7.3e-2 | 8.2e-2 | 8.7e-2 |

- **Facts:** the loop of `depth()` in `labs/ch51-autograd/experiments.py`, printing all nine layers (`work/a51.py`); layers 1 and 9 match lines 99 and 100.
- **Beside it:** "Read the right panel from layer 9 back to layer 1: that's the way the gradient travels."
- **Leave out:** the two tanh rows, to keep four lines.

## Chapter 52

### 52.1 · A kernel slides over an edge (rank 3, interactive, M)

- **Where:** "A convolution, step by step", after "Two settings shape the output." and the `out` formula (48 to 52). It comes before the existing `im2col` picture, which starts where this ends and shows no numbers.
- **Why words struggle:** kernel, patch, channel, padding, stride and an output-size formula arrive in two paragraphs, all of them motion. Likely mistake: thinking the zeros of padding are harmless.
- **Title:** "One kernel, slid everywhere, marks where the picture changes". **Quiet line:** "One channel, no bias. The kernel is chosen by hand; a trained one is learned."
- **What it shows:** a 6 by 6 input, three columns of 0 then three of 1; a 3 by 3 kernel with rows -1, 0, 1; the output map, current cell and patch in blue. Controls: **Back**, **Next** (position); **Padding** 0 or 1; **Stride** 1 or 2.
  - Padding 0, stride 1: 4 by 4, each row 0, 3, 3, 0.
  - Padding 1: 6 by 6, middle rows 0, 0, 3, 3, 0, -3, with 2 for 3 in the top and bottom rows. The -3 is an edge the padding invented.
  - Stride 2: padding 0 gives 2 by 2, rows 0, 3; padding 1 gives 3 by 3.
- **First state:** padding 0, stride 1, on the first 3, every output number drawn. Bold: "(6 + 2 × 0 - 3) // 1 + 1 = 4 across".
- **Facts:** `out_size` and `conv2d` in `ref/ch52-cnn/conv.py`; maps from `work/a53.py`. Changing padding or stride resets the position.
- **Beside it:** "Press **Next** along a row, then set **Padding** to 1 and look at the right side: the made-up zeros look like an edge."
- **Leave out:** im2col, and the sizes in Check 2.

### 52.2 · How far each layer sees (rank 2, static, S)

- **Where:** "Pooling, and the shape of the network", after "A *max pool* of 2 by 2 keeps the largest of each 2-by-2 block" (90).
- **Why words struggle:** "see twice as far" and "a 32-by-32 region" are results; the growth, 2 pixels a layer, then 4, then 8, is left out.
- **Title:** "Two pools stretch six small kernels to a 32-pixel view". **Quiet line:** "One row of pixels. Each bar is what one number in that layer depends on."
- **What it shows:** a ruler of 32 pixels, then a bar per layer: convolution 3, 5; pool 6; convolution 10, 14; pool 16; convolution 24, 32. Beside each convolution, how much it adds: "+2" twice, "+4" twice, "+8" twice. The last bar is blue.
- **First state:** the whole drawing.
- **Facts:** `SmallCNN` (`ref/ch52-cnn/model.py`): two 3 by 3 convolutions and a pool, three times. A layer adds (k - 1) × the step between its inputs, and the step doubles at each pool. Computed in `work/a53.py`; 32 agrees with the text.
- **Caution:** 32 is the region's size. Unit p of the last convolution covers pixels 4p - 14 to 4p + 17, so no unit sees all 32 real columns (p = 3 covers -2 to 29). Don't draw a bar that fits the image exactly; center the bars on one point and let the last run past an edge.
- **Beside it:** "After each pool, the same 3 by 3 kernel steps twice as far, so its bar grows twice as fast."
- **Leave out:** nothing.

### 52.3 · One image, two batches, two modes (rank 2, interactive, M)

- **Where:** "Batch norm and dropout: two modes", after "Both behave differently in training and in use." (111).
- **Why words struggle:** the table shows the harm, but not why a neighbor changes an answer, or why the next correct run is wrong too.
- **Title:** "In training mode, an image's number depends on its neighbors". **Quiet line:** "One channel, one made-up number per image. A real one also averages over positions."
- **What it shows:** a number line with our image at 2 (blue) and three others (grey), the mean in use, and "becomes". Buttons: **Dark neighbors** (0, 1, 1), **Bright neighbors** (3, 4, 3); **Training mode**, **Evaluation mode**.
  - Training, dark: mean 1, spread 0.71, becomes +1.41; the running mean moves from 2.0 to 1.9.
  - Training, bright: mean 3, becomes -1.41; the running mean moves to 2.1.
  - Evaluation, either: running mean 2.0, spread 1.0, becomes 0; the running mean stays.
- **First state:** training mode, dark, with the bright result faint beside it. Bold: "+1.41 here, -1.41 beside the bright ones".
- **Facts:** line 107; the four states are computed from the stored start, so clicks never add up. The builder should confirm in PyTorch's `BatchNorm2d` page that `momentum` is 0.1 and that the batch's variance divides by n. PyTorch wasn't installed here.
- **Beside it:** "In **Training mode**, change the neighbors and the same image changes. In **Evaluation mode**, nothing moves."
- **Leave out:** dropout, the learned scale and shift, and folding (Hard problem 2).

### 52.4 · Four ways to spend 15 epochs (rank 2, chart, S)

- **Where:** "The learning rate over time", after the paragraph "Chapter 48 found the edge where a learning rate diverges" and its formula (161 to 166).
- **Why words struggle:** four schedules are named by formula and phrase, and compared 15 lines later by accuracy.
- **Title:** "Every schedule that ends low beats the one that stays high". **Quiet line:** "The rate over 5,265 steps. At the right, test accuracy at the best epoch."
- **What it shows:** four lines, rate 0 to 0.1 against epochs 0 to 15:
  - Constant: 0.1. **0.822**
  - Step decay: 0.1, then 0.01 from step 2,632 (epoch 7.5), 0.001 from 3,948 (11.25). **0.866**
  - Cosine, no warmup. **0.872**
  - Warmup, then cosine (blue): up over the first 351 steps, then down to 0. **0.874**
- **First state:** static; the two cosines nearly overlap, so label the warmup with a short leader.
- **Facts:** `warmup_cosine` in `ref/ch52-cnn/schedule.py`; the step decay in `schedules()`, `labs/ch52-cnn/experiments.py`; the scores at 179 to 182; steps at 186. Check the curve against the epoch table (240 to 254): 0.0987 after epoch 2, 0.0500 after 8.
- **Beside it:** "The first epoch is the warmup; the curve after it is half a cosine wave."
- **Leave out:** one-cycle and the range test (Hard problem 4). One run each: call the 0.2 points between the cosines small, as line 184 does.

## Chapter 53

### 53.1 · One position asks, scores and blends (rank 3, interactive, M)

- **Where:** "Attention, step by step", after the three numbered steps and the two lines of matrix code (24 to 35).
- **Why words struggle:** query, key, value, dot product, softmax and blend are six ideas, then two lines of matrices. Nothing is followed for one word. Likely mistake: thinking a word is replaced by the one it attends to.
- **Title:** "Each position blends the values whose keys match its query". **Quiet line:** "Numbers made up, d = 2. Weight = softmax of score ÷ √2."
- **What it shows:** four columns, "The cat sat down", with rows for key, score, weight (a bar) and value. The chosen position's query sits at the left, its output at the right. Later columns are grey, "masked". Buttons: the four words.
  - Queries (1,1), (2,1), (1,2), (2,1); keys (1,1), (0,2), (2,0), (0,0); values (1,0), (0,4), (2,1), (1,2).
  - "sat": scores 3, 4, 2, masked; weights 28.4%, 57.6%, 14.0%; output (0.56, 2.44).
  - "The": 100% itself, output (1, 0). "cat": 67.0%, 33.0%, output (0.67, 1.32). "down": 27.5%, 13.5%, 55.7%, 3.3%, output (1.42, 1.16).
- **First state:** "sat". Bold: "58% cat, 28% The, 14% sat".
- **Facts:** `attention` and `causal_mask` in `ref/ch53-transformer/attention.py`; run in `work/b2.py`. Port both and compare to two decimals.
- **Beside it:** "Press a word to make it ask. Its row of weights always adds up to 100%, and only words up to itself take part."
- **Leave out:** what real heads learn (Hard problem 4), and unscaled scores (Break it 1).

### 53.2 · Four predictions at once, none reading its answer (rank 2, interactive, S)

- **Where:** same section, after "The division by sqrt(d) keeps the scores in a usable range" (37), which also completes "Predicting the next token" (18).
- **Why words struggle:** "position 0 predicts token 1" and "position i may look at positions 0 to i" are two shifts that must be combined to see why the mask is needed.
- **Title:** "The mask hides from each position the word it must predict". **Quiet line:** "One window of four tokens. Each row is a position, each column what it may look at."
- **What it shows:** a 4 by 4 grid, rows and columns "The cat sat down"; filled cells on and below the diagonal. At the right, what each row must predict: "cat", "sat", "down", ".". Buttons: **Mask on**, **Mask off**. Off: every cell fills, and in the first three rows the cell of that row's answer turns red, "its answer".
- **First state:** mask on.
- **Facts:** lines 18 and 37; `causal_mask(4)`; `get_batch`'s docstring (365 to 374), where y is x moved by one. The last row's answer lies outside the window, so mark only three.
- **Beside it:** "Turn the **mask off** and find each row's answer: it was one column to the right all along."
- **Leave out:** what training and generation would then do (Check 2).

### 53.3 · The KV cache, until the window slides (rank 3, interactive, M)

- **Where:** "Generating, and the KV cache", after "Generation is the loop from Chapter 40" (154), before the timing table.
- **Why words struggle:** what's kept, what's recomputed, and why the saving vanishes past 128 are spread over three paragraphs. Likely mistake: thinking the cache holds answers, or that a new token skips the earlier ones.
- **Title:** "The cache saves every step, until the window slides". **Quiet line:** "A window of 6 tokens, a prompt of 3. Blue is computed at this step, grey is kept."
- **What it shows:** two rows of token cells, "Without" and "With the cache", and a counter for each. On the cached row, lines run from the new token to every kept one: it still looks at them all. **Back** and **Next**, six steps.
  - Without: 3, 4, 5, 6, 6, 6: 30. With: 3, 1, 1, 1, 6, 6: 18.
  - At step 5 the first token drops out, every position number changes, and the kept cells turn red, "wrong position: rebuilt".
- **First state:** step 4. Bold: "18 positions computed without the cache, 6 with it".
- **Facts:** `generate` in `ref/ch53-transformer/model.py`; counts in `work/a53.py`. The chapter's own runs, by the same rule: 8,122 against 127 for 124 new tokens; 56,250 against 48,128 for 500.
- **Beside it:** "Press **Next** to step 5: the text no longer fits, every token moves one place, and the cache is worth nothing. Fewer positions isn't that much less time: the table shows 1.8 times."
- **Leave out:** the banded mask as a fix (Hard problem 2), and `generate`'s conditions as code.

### 53.4 · Swap the axes, or mix the positions (rank 2, static, S)

- **Where:** "Break it" 2, "**Reshape straight to heads.**" (419), after its paragraph. Not in the lesson: the correct code is in a hint.
- **Why words struggle:** the explanation is all memory order, and its numbers (36 and 37 for 28 and 29) can't be checked in the head.
- **Title:** "A straight reshape gives head 2 another position's numbers". **Quiet line:** "3 positions of 8 numbers, 4 heads of 2. Each number is its place in memory."
- **What it shows:** left, a 3 by 8 table of 0 to 23, position 0 in blue. Right, two results, four heads of three rows each:
  - "Reshape, then swap": head 0 is `0 1`, `8 9`, `16 17`; head 2 is `4 5`, `12 13`, `20 21`. Each head has one blue row.
  - "Straight": head 0 is `0 1`, `2 3`, `4 5`, all position 0's; head 2 is `12 13`, `14 15`, `16 17`. Red word: "mixed".
- **First state:** the whole drawing. To stay under 25 labels, write each pair as one label and draw heads 0 and 2 only.
- **Facts:** `split_heads` in `ref/ch53-transformer/attention.py`; both arrays in `work/a53.py`. The error message at 419 comes from the test's second sequence, so its numbers are 24 higher; say so beside it.
- **Beside it:** "In the test, the second sequence starts at 24, so head 2's 28 and 29 are this drawing's 4 and 5."
- **Leave out:** code.

## Chapter 54

### 54.1 · Two passes over three windows (rank 3, static, S)

- **Where:** "The data, and splitting by time", after "A recommender is used in the future" (22), above the table of windows.
- **Why words struggle:** one sentence says that candidates train on 60%, the ranker on the next 20%, all is judged on the last 20%, "with the candidate models retrained". The table can't show that the same window is a label first and training data later. Line 96 depends on it.
- **Title:** "No model is judged on a window it has trained on". **Quiet line:** "Bars are to scale in days. Grey trains, blue is what must be predicted."
- **What it shows:** a time axis with 1997-09-20, 1998-01-13, 1998-03-07, 1998-04-22 (115, 53 and 46 days). Two rows:
  - "1. Train the ranker": grey, "factorization, towers and features: 60,000 ratings"; blue, "the ranker's labels: 19,999".
  - "2. Test it all": grey over the first two windows, "the same, retrained: 79,999 ratings", with a tag "the ranker is kept"; blue, "test: 20,001".
- **First state:** the whole drawing.
- **Facts:** lines 22 to 28; the docstring of `labs/ch54-recommender/pipeline.py` ("everything but the ranker retrains"), `train_ranker` and `fit_stage`.
- **Beside it:** "The middle window plays two parts: first the ranker's answers, then more training data for the models that feed it."
- **Leave out:** the popularity count feature in Check 4. A red "leak" version isn't needed; line 96 tells it well once this exists.

### 54.2 · Two thin tables give every cell a score (rank 2, static, S)

- **Where:** "Matrix factorization by gradient descent", after "Factorization gives every user a vector P\[u\]" (58).
- **Why words struggle:** the text says "Picture the ratings as a table", then gives five sizes in words.
- **Title:** "84,000 numbers score 1.6 million pairs of user and movie". **Quiet line:** "Areas aren't to scale. Blue: one user, one movie, one score."
- **What it shows:** left, a large rectangle, "943 users × 1,682 movies", with scattered dots, "6% rated". Then "≈", a tall thin rectangle "943 × 32" with one row blue, "×", a flat wide one "32 × 1,682" with one column blue. The matching cell of the big table is blue. Below: "score = row · column + the movie's own bias". A corner strip with line 60's two-number example: (0.9, 0.1) · (1, 0) = 0.9 for an action movie, · (0, 1) = 0.1 for a romance.
- **First state:** the whole drawing.
- **Facts:** lines 58 and 60; 943 × 1,682 = 1,586,126; 100,000 of them is 6.3%; 30,176 + 53,824 = 84,000. The biases add 1,682, which the text doesn't count: don't fold them into the 84,000.
- **Beside it:** "Find the blue cell: nobody rated it, and it still has a score."
- **Leave out:** BPR's update (Step 2). Don't call the products "ratings": the lab fits an order, not stars.

### 54.3 · Everyone else's movie is a wrong answer (rank 3, interactive, M)

- **Where:** "Two towers, and users with no history", after the bullet "**In-batch negatives, corrected.**" (77).
- **Why words struggle:** that bullet is the densest passage in Part VI: a batch as its own quiz, a temperature, a sampling bias, a logarithm that divides, and a second Q. Likely mistake: thinking the correction makes popular movies score lower in service.
- **Title:** "A popular movie is a wrong answer too often, so each time counts less". **Quiet line:** "One batch of four, numbers made up. Movie A has 1% of all ratings; B, C and D 0.01% each."
- **What it shows:** a 4 by 4 grid, users 1 to 4 by movies A to D, the diagonal marked "right". User 3's row is lit, with a bar for each movie's probability. Buttons, in order: **Dot products**, **÷ 0.1**, **- log Q**.
  - Dot products 0.6, 0.1, 0.5, 0: 32.7%, 19.8%, 29.6%, 17.9%.
  - ÷ 0.1: 6, 1, 5, 0: 72.6%, 0.5%, 26.7%, 0.2%.
  - - log Q: 10.6, 10.2, 14.2, 9.2: 2.6%, 1.7%, 95.0%, 0.6%.
- **First state:** **÷ 0.1**. Bold: "This row pushes A down by 0.73"; with - log Q, "by 0.03".
- **Facts:** `in_batch_loss` in `ref/ch54-recommender/towers.py`; computed in `work/a53.py`. The push on a wrong score is its probability (Chapter 48, line 235). A is rated 100 times as often, as in the text.
- **Beside it:** "Press **- log Q**: A still outscores C, and it's pushed down 28 times less. The correction is for training only; service uses the plain dot product."
- **Leave out:** the masking of a repeated movie (Step 3), and Check 3's wording.

### 54.4 · What moves the PSI (rank 2, interactive, M)

- **Where:** "Watching for drift", after "A model trained on 1998's users keeps answering when its users change, with no error." (200).
- **Why words struggle:** the formula, a worked example, a floor, rules of thumb and a sample size share one paragraph. Likely mistake: thinking a growing bin and a shrinking one cancel.
- **Title:** "Both bins add to the PSI: the one that grew and the one that shrank". **Quiet line:** "Two bins, each half of the training values. Grey: training. Blue: served."
- **What it shows:** two pairs of bars, and under each its term; a scale from 0 marked at 0.1, "watch", and 0.25, "act". Control: a slider, **Served in the first bin**, 50% to 100%.
  - 60/40: 0.04, stable. 70/30: 0.067 + 0.102 = 0.17, watch. 75/25: 0.10 + 0.17 = 0.27, act. 90/10: 0.88. 100/0: 0.35 + 4.26 = 4.60.
- **First state:** 70/30, the text's own example.
- **Facts:** `psi` and `status` in `ref/ch54-recommender/drift.py`, with the 0.0001 floor. Values in `work/a53.py`. The scale needs a break or a log axis to hold both 0.17 and 4.6. At 50% the PSI is 0; both terms stay at or above 0 everywhere.
- **Beside it:** "Drag the slider to 100%: an empty bin costs far more than a full one. Several emptied at once took `user_age` to 5.3."
- **Leave out:** what to check first when a feature jumps (Check 5).

## Part page

Rank 2, static, S. The page's intro lists seven topics in a row; nothing shows that Chapter 54 uses nearly all of them, which is the reason to read them in order.

- **Where:** `README.md`, after "It ends with a recommender you trained, answering from a small Python service, with its inputs watched for drift."
- **Title:** "Chapter 54's recommender is built from the chapters before it". **Quiet line:** "What each chapter teaches, on top. Where it returns, below."
- **What it shows:** on top, six boxes in order: 48 "gradients, softmax", 49 "honest splits, thresholds", 50 "trees, boosting", 51 "backpropagation", 52 "PyTorch, training runs", 53 "embeddings, attention". Below, one blue frame, "54 · The recommender", with five parts, each tagged with chapter numbers as Part II's map does:
  - "Split by time": 49
  - "Factorization": 48, 49 (its update; the sigmoid and the penalty)
  - "Two towers": 48, 51, 53 (softmax; layers; an embedding per id)
  - "The ranker": 50, 49 (boosting; AUC)
  - "Drift checks": 48, 49, 50 (each names skew or drift and sends the reader here)
  - Chapter 52's tag goes on the frame: "trained in PyTorch, saved safely".
- **Facts:** Chapter 54, lines 22, 68, 70, 74, 77, 96, 132 and 230; Chapter 48 line 255, 49 line 175, 50 line 168. Attention itself isn't used in 54: tag 53 for the embedding only.
- **First state:** the whole drawing. About 20 labels.

## Rank 1

- 48, line 83: the error of both differences against `h`, a V on log axes (forward best near 1e-8, central near 1e-5); values in `work/a48.py`. The text's three numbers nearly do it.
- 48, line 161: batch and mini-batch paths near the bottom of a bowl, one smooth, one jittering.
- 49, line 141: five folds as a grid, the held-out one moving.
- 50, line 64: training against test error by depth. The table reads well, and 49.3 shows the same shape first.
- 50, line 125: a random split against held-out squares on a map.
- 51, line 56: the shapes of `A @ B` and its two gradients as rectangles.
- 53, line 165: why a sliding cache isn't exact in the second block. Hard, but far from what this reader will build.
- 54, line 92: the 10:00 request with 20 ratings, and the 10:30 row with 45. The sentence already works.
- 54, line 165: what `store.rebuild` keeps, applies again and leaves alone. The paragraph is long; splitting it would help more than a picture.

## Text errors, confirmed

1. **Chapter 53, Check 5's answer (line 461):** "Here the BPE model wins, 1.89 against 2.08." The character model's final validation bits per character is 2.054 in the chapter's own table (125), and the lesson says "1.89 against the character model's 2.05" (142). 2.08 looks left over from an earlier run: only 1.89 matches the present table (140). Should be 2.05.

Not errors, but settle them when building: Chapter 52's "a 32-by-32 region: as much as the whole image" (90) is true of the size, and no unit covers all 32 real columns (52.2). Training loss by penalty (49.3) is measured but not in the book.

Not checked here: PyTorch wasn't installed, so nothing in 51 to 54 that needs it was run, and MovieLens wasn't downloaded.
