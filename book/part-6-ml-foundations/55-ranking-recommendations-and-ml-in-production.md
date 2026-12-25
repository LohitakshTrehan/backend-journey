# 55 · Ranking, recommendations and ML in production

A recommender finds a few hundred plausible items out of thousands with cheap models, then ranks them with a model that sees many features. It serves the result from features kept fresh as users act, and watches for the day its inputs stop looking like its training data. You'll build that whole loop on MovieLens: candidates from factorization and two towers, a gradient-boosted ranker, a FastAPI service over a SQLite feature store, and drift checks.

## You already know the other end

| On the frontend | In a recommender |
| --- | --- |
| A search box that filters a list, then sorts what's left | Candidate generation, then ranking |
| A "recently viewed" strip, from the user's own history | Features of the user: what they rated, when, and how |
| A list virtualized: only the visible rows are rendered | Only a few hundred candidates are scored by the expensive ranker |
| An analytics event per click, joined later with what was on screen | The request log, joined with later ratings to make the next training labels |
| A feature flag rolled out to 5% of users | An A/B test of a new model, with guardrails |
| A performance budget alarm when bundle size creeps up | A drift alarm when a feature's distribution moves |

## The data, and splitting by time

MovieLens 100K is 100,000 ratings, 1 to 5 stars, from 943 users on 1,682 movies, collected by GroupLens at the University of Minnesota from September 1997 to April 1998. Each user rated at least 20 movies, and gave an age, a sex, an occupation and a zip code. The lab treats a rating as a view: the models learn which movies a user chose to watch and rate, not the stars, since choosing is what a recommendation should predict. That makes it *implicit feedback*: a preference read from what a user did, such as a click, a play or a purchase. The stars are *explicit* feedback, an opinion the user typed in. Products collect far more of the first kind. Its license allows research and learning, forbids redistribution, and forbids commercial use without permission, so `fetch.py` downloads it and nothing commits it, and it's no dataset for work.

The ratings are lopsided: the 100 most-rated movies hold 30% of them, and 20% of movies have fewer than 5. And 68% of users rated everything within one day; the median user's ratings span 49 minutes.

A recommender is used in the future: it's trained on what happened until Monday and judged by what users do after. So the lab splits by time, as Chapter 50 split by text, into three windows. The candidate models train on the first 60% of the ratings, the ranker learns from what users rated in the next 20%, and everything is judged on the last 20%, with the candidate models retrained on all the ratings before it.

The candidate models propose movies, and the ranker puts them in order. Follow the middle window: its ratings are first the answers the ranker learns from, and then more training data for the candidate models.

![No model is judged on a window it has trained on](../images/ch55-windows.png)

| Window | From | To | Ratings | Users | Users with earlier ratings |
| --- | --- | --- | --- | --- | --- |
| Candidates train | 1997-09-20 | 1998-01-13 | 60,000 | 590 | 0 |
| Ranker labels | 1998-01-13 | 1998-03-07 | 19,999 | 279 | 118 |
| Test | 1998-03-07 | 1998-04-22 | 20,001 | 301 | 109 |

Most MovieLens users rated everything in one sitting, so most users in the test window have no history at all: they're *cold*. The lab reports *warm* users (with earlier ratings) and cold users separately, because they need different tools. One small leak remains: the catalog. MovieLens lists every movie rated by its end, so at the test cutoff the towers can propose 66 movies nobody had rated yet, which got 202 of the test window's 20,001 ratings. A real catalog on that date might not have held them all.

A random split, the default in many tutorials, leaks the future. A movie that became popular in April has its April ratings spread across training, so the model "knows" it's popular before it was. The leak experiment measured both splits with Chapter 44's recall@10, used here for lists of movies: of the movies a user went on to rate in the test set, the share found in the model's top 10, averaged over the users. A user who rated 5 of them and finds 1 in the top 10 scores 0.2. The best possible score is below 1, because ten slots can't hold every movie of a user who rated 50:

| Split | Test users | With history | Best possible recall@10 | Popularity recall@10 | Factorization recall@10 |
| --- | --- | --- | --- | --- | --- |
| Random 20% | 942 | 942 | 0.67 | 0.123 | 0.198 |
| Last 20% by time | 301 | 109 | 0.40 | 0.071 | 0.073 |
| Last 20% by time, users with history | 109 | 109 | 0.72 | 0.064 | 0.069 |

Compare users with history, whose best possible scores are close, 0.67 and 0.72. The random split made the factorization look almost three times as good as the honest split does, 0.198 against 0.069, and 60% better than popularity, where by time the two nearly tie. It also hid the cold-start problem: every one of its test users had history, against 109 of 301.

## Two stages: candidates, then ranking

A production recommender can't run its best model on every item for every request when the catalog holds millions of items. So it works in stages. Cheap *candidate sources* each propose a few hundred items; a *ranker* scores the candidates with many features; the top few are shown. The lab has three candidate sources, 50 movies each, and a ranker over their union; each source skips movies an earlier one already proposed, so a warm user gets 150 different candidates. In the diagram, BPR is how the lab trains its factorization, as the next section explains:

![Three sources propose, the ranker orders, and new ratings keep the features fresh](../images/ch55-stages.png)

| Candidate source | How it scores a movie for a user | Pros | Cons |
| --- | --- | --- | --- |
| Popularity | How many ratings the movie has | No model; works for anyone; hard to beat | The same list for everyone |
| Matrix factorization | A user vector times a movie vector, learned from who rated what | Finds tastes that no listed feature, such as genre, describes | Knows only users and movies it trained on |
| Two towers | A user network's vector times a movie network's, from ids and features | Scores cold users and new movies from their features; used at YouTube's scale | More to train and serve |
| Co-occurrence ("watched together") | How often the movie is rated with the user's recent movies | Simple, explainable | Sparse for new and rarely rated movies |
| Content (genres, text embeddings) | Similarity to what the user liked | No ratings needed | Recommends more of the same |

## Matrix factorization by gradient descent

Factorization gives every user a vector P\[u\] and every movie a vector Q\[i\] of 32 numbers, plus a bias b\[i\] per movie, and scores a movie for a user as P\[u\] · Q\[i\] + b\[i\]. Picture the ratings as a table of 943 users by 1,682 movies: nearly 1.6 million cells, 100,000 of them filled. Factorization approximates it by multiplying two thin tables, one of user vectors and one of movie vectors, with 84,000 numbers between them (943 × 32 + 1,682 × 32). That's too few to store each cell, so the vectors have to capture what users share.

Find the blue cell. Nobody rated it, and it still has a score, made from its user's row and its movie's column.

![Two thin tables, 84,000 numbers, give all 1.6 million cells a score](../images/ch55-thin-tables.png)

With 2 numbers instead of 32, the first might come to mean "action" and the second "romance". A user at (0.9, 0.1) then scores an action movie at (1, 0) as 0.9, and a romance at (0, 1) as 0.1. Nobody names the numbers: training finds whatever patterns fit. The bias is the movie's own pull, the same for every user. Learning a user's taste from everyone else's choices like this, not from what a movie is about, is called *collaborative filtering*.

Training adjusts the vectors so the scores fit the ratings. There are three ways to fit them:

| Approach | Trains on | Pros | Cons |
| --- | --- | --- | --- |
| Rating prediction (squared error on the stars) | Only the ratings given | Predicts stars; the classic approach of the Netflix Prize, a $1 million contest won in 2009 for predicting Netflix users' ratings | Says nothing about the movies a user never chose; ranks obscure five-star movies first (one that two people rated 5 can top the list) |
| Alternating least squares, on views | Every user-movie pair: 1 if rated, 0 if not, with the 1s weighted more | Each step is Chapter 49's least squares, solved exactly; no learning rate | The weighted solve per user takes more math; big matrices |
| Stochastic gradient descent, on pairs (BPR) | Pairs: a movie the user rated (the *positive*), and one drawn at random (the *negative*, which should score lower) | Optimizes the order of movies, which is what a list shows; Chapter 49's update, one batch at a time | A learning rate and epochs to choose; negatives are a guess |

*Alternating*, in the second row, names a trick. The score multiplies two unknowns, the user's vector and the movie's, so least squares can't solve for both at once. Hold every movie's vector fixed, and each user's is an ordinary least squares problem. Then hold the users fixed, solve for the movies, and repeat. The lab uses the third, *Bayesian personalized ranking* (BPR). For a user u, a movie i they rated and a movie j drawn at random, it wants x = score(u, i) - score(u, j) to be large, and maximizes the log of the sigmoid of x, minus a penalty on the vectors' size. Chapter 50's sigmoid turns x into the probability that the user prefers i to j: 0.88 when x is 2, 0.5 when it's 0, and 0.12 when it's -2. The logs of those are -0.13, -0.69 and -2.13, so a pair in the wrong order costs far more than one already in the right order can still gain, and training spends itself on the mistakes. The penalty is Chapter 50's L2 penalty. The paper derives the two together, by a Bayesian argument, as the most probable vectors given the data, hence the name. The gradient for each vector is a line of Chapter 49's calculus, and each mini-batch adds lr times it: gradient ascent, which is descent on the objective's negative. A random movie is probably one the user wouldn't choose, but not certainly: BPR tolerates the noise.

## Two towers, and users with no history

The two-tower model replaces the lookup tables with two small networks. The user tower reads an embedding of the user's id, a learned vector per user, as Chapter 54 had one per token and as factorization has here. Joined end to end with the user's features (age band, sex, occupation), it goes through two linear layers. The movie tower does the same with the movie's id embedding, genres and release year. Each outputs a vector of length 1, and the score is their dot product. Two tricks make it work: unknown ids let it score cold users and new movies, and a correction keeps in-batch training from burying popular movies:

- **Unknown ids.** Id 0 means "unknown". During training, a tenth of the ids are replaced with 0 at random, so the 0 embedding learns what an average user looks like, and the features carry the rest. A user the model never saw is scored from their features alone.
- **In-batch negatives, corrected.** For a batch of (user, movie) pairs, each user's own movie is the right answer and the batch's other movies are wrong ones: a softmax over the batch, cheap since the vectors are already computed. The scores are first divided by Chapter 40's temperature, 0.1 in the lab. Two vectors of length 1 have a dot product between -1 and 1, too narrow a range for a softmax. In a batch of 256, a right movie at 0.5 against 255 wrong ones at 0 gets a probability of only 0.006. Divided by 0.1, the scores are 5 and 0, and the right movie gets 0.37. But popular movies turn up as wrong answers far more often than rare ones, so the model learns to rank them too low. The *logQ correction* evens that out. This Q isn't factorization's: it's the chance of drawing a movie into a batch, its share of the training ratings. The correction subtracts log Q from the movie's scores during training. Softmax raises e to each score, so subtracting log Q divides by Q: a movie rated 100 times as often turns up 100 times as often, and counts a hundredth as much each time. At serving time the plain dot product is used. The idea comes from *sampled softmax*, which trains a classifier with a huge number of classes on a sample of the wrong ones; YouTube's paper applied it to two towers (Go deeper). A user with several movies in one batch has the others counted as wrong answers too; the loss tolerates that noise, as BPR tolerates its random negatives.

In this batch of four, each user's own movie is right and the other three are wrong. Training pushes each wrong movie's score down, as in Chapter 49, with a push as big as its probability. The log of a share is negative, so subtracting it raises every score, and a rare movie's the most. Press **As often as the others**, then **10 times as often**, and watch the lower row of bars.

![A popular movie is a wrong answer more often, so each time it counts less](../images/ch55-in-batch.png)

*[Click here to play with this interaction](../assets/ch55-in-batch/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5bd79fb9-cf09).*

The towers experiment trained the towers on MovieLens without the correction, then with it:

| Two towers | Recall@10, warm users | Recall@10, cold users | Recommendations among the 100 most-rated |
| --- | --- | --- | --- |
| Without | 0.017 | 0.004 | 2% |
| With logQ | 0.065 | 0.062 | 83% |

Without the correction, the towers learned to keep popular movies out: 2% of their recommendations were among the 100 most-rated, and recall fell to a quarter for warm users and nearly to 0 for cold ones. With it, cold users, scored from their features through the unknown id, got 0.062, close to warm users' 0.065, though popularity alone gets cold users 0.076 (the rank table below).

Serving two towers at scale precomputes every movie's vector, stores them in a vector index (Chapter 42's HNSW), and at request time computes only the user's vector and finds its nearest movies.

## Features at a point in time

The ranker sees eleven features for each user and candidate: the factorization's and the towers' scores; the movie's rating count (popularity's score), mean rating and age; the user's rating count, mean rating, days since their last rating, age and sex; and the genre match. The genre match is how much of the user's history shares the movie's genres: 0.6 for a thriller and drama, when thrillers are 40% of that history and dramas 20%. A missing value (a cold user has no mean rating) stays missing; gradient boosting handles it, by learning at each split which side the rows with no value should go to.

Every feature must be computed *as of* the moment of the request it describes. A ranker trained on features that peek past that moment (a movie's count including next week's ratings) scores well offline and fails in service, the leak again. The lab computes features one way: `apply_rating` updates a user's and a movie's running totals for one rating, `replay` applies every rating before a time, and the service calls the same `apply_rating` as each new rating arrives. With one definition, the code in training and serving can't drift apart (the serve experiment shows what still can). A test replays the test window through `record_rating` and requires the same states as a batch replay. A rating can arrive late, so `apply_rating` keeps the later of the user's last time and the rating's: in any order of arrival, the states come out the same. Joining a request with a user's state gives a different answer depending on which version of the state it meets, so the join must pick the state as of the request (Ref: DDIA: chapter 11 page 475-476). Say a user asks for movies at 10:00, with 20 ratings behind them, and has 45 by 10:30. The training row for that request must say 20. A nightly job that reads the user's current row would write 45, a number the service never saw when it answered.

## The ranker

The ranker is Chapter 51's gradient boosting, scikit-learn's `HistGradientBoostingClassifier`, trained to predict "will this user rate this candidate in the label window". Its rows are every (user, candidate) pair for users active in the label window: 33,800 rows for 279 users, 17% of them positive. Two settings matter. Early stopping is off: on more than 10,000 rows scikit-learn turns it on by default, holding out a random tenth of the rows, which would put one user's candidates on both sides. And the candidate models that make its training rows are trained only before the label window, as at serving time. Had the factorization trained on the label window too, it would already know which movies each user rated there and score them high. The ranker would learn to trust that score far more than it deserves in service, where the ratings to predict haven't happened yet.

The candidates experiment measured how much of each user's test-window movies each source's 50 holds:

| Source | Users | Candidates each | Share of test movies among them |
| --- | --- | --- | --- |
| Popularity | Warm | 50 | 0.231 |
| Popularity | Cold | 50 | 0.197 |
| Factorization | Warm | 50 | 0.221 |
| Factorization | Cold | 0 | 0.000 |
| Two towers | Warm | 50 | 0.230 |
| Two towers | Cold | 50 | 0.202 |
| All three | Warm | 150 | 0.453 |
| All three | Cold | 100 | 0.328 |

Each source alone holds about a fifth; their union holds 45% for warm users, so the sources disagree usefully, and the ranker's job is to find those movies among the 150. The factorization has nothing for a cold user, so their union is popularity and the towers.

The rank experiment scored each method's top 10 for the test window's users. Beside recall, the table has two more of Chapter 44's measures, which also reward placing the hits near the top. MRR averages 1 divided by the rank of each user's first hit, and nDCG discounts every hit by its rank:

| Method | Users | Count | Recall@10 | nDCG@10 | MRR |
| --- | --- | --- | --- | --- | --- |
| Popularity | All | 301 | 0.071 | 0.340 | 0.489 |
| Popularity | Warm | 109 | 0.064 | 0.146 | 0.249 |
| Popularity | Cold | 192 | 0.076 | 0.451 | 0.625 |
| Factorization | All | 301 | 0.073 | 0.341 | 0.491 |
| Factorization | Warm | 109 | 0.069 | 0.147 | 0.254 |
| Factorization | Cold | 192 | 0.076 | 0.451 | 0.625 |
| Two towers | All | 301 | 0.063 | 0.336 | 0.521 |
| Two towers | Warm | 109 | 0.065 | 0.167 | 0.273 |
| Two towers | Cold | 192 | 0.062 | 0.431 | 0.662 |
| Ranker | All | 301 | 0.085 | 0.346 | 0.526 |
| Ranker | Warm | 109 | 0.111 | 0.202 | 0.347 |
| Ranker | Cold | 192 | 0.070 | 0.428 | 0.628 |

The ranker beat every source on recall over all users, 0.085 against 0.063 to 0.073, and by the most for warm users: 0.111 against at best 0.069. Cold users' nDCG and MRR look high because they rated many movies in the window, a median of 57.5, so a hit near the top is easy. Their recall@10 has a low ceiling instead: ten slots can hold at most 10 of the typical user's 57 movies, a recall of 0.17, and averaged over all the cold users the best possible is about 0.23, against 0.72 for warm ones. Compare groups by the same yardstick. For cold users the factorization falls back to popularity, hence the same numbers, and the ranker, with only the movies' features, the tower score and the user's age and sex to go on, did a little worse than popularity, 0.070 against 0.076. A production system would serve popularity to brand-new users until they've rated a few movies, a decision these per-group numbers support and an average would hide.

Which features does the ranker use? *Permutation importance* shuffles one feature's values and measures how far a score falls. The ranker's job is to order each user's candidates, so the score is Chapter 50's AUC, taken within each user's list: the chance that a movie the user rated scores above one they didn't, where 0.5 is a coin flip. Averaged over the 289 users whose lists hold both kinds, it was 0.667. A user's own features are the same on every row of their list, so they're shuffled between users; a movie's, and a pair's, between rows. Each was shuffled five times among the test candidates (35,550 rows, 17.6% of them rated):

| Feature | Mean AUC lost within a user's list, shuffled |
| --- | --- |
| item\_count | 0.0843 |
| item\_age\_years | 0.0452 |
| tower\_score | 0.0310 |
| mf\_score | 0.0173 |
| genre\_match | 0.0097 |
| item\_mean\_rating | 0.0040 |
| user\_count | 0.0019 |
| user\_mean\_rating | 0.0013 |
| user\_female | 0.0010 |
| user\_age | 0.0009 |
| days\_since\_last | -0.0041 |

The movie's popularity carries the most, then its age and the two candidate scores. The user's own features barely matter inside a list: they're the same for every movie in it, so they can reorder it only through how they combine with a movie's features. `days_since_last` scored slightly below zero, so what the ranker learned from it doesn't help order a list. Scored instead by the AUC pooled over every user's rows (0.693), with every feature shuffled between rows, the user's mean rating came first; the experiment prints that score as its last column. Pooled, a feature also earns credit for telling apart users who rated many of their candidates from users who rated few, which reorders no single list. Pick the score that matches the decision the model makes.

## Offline metrics, online metrics

Recall@10, nDCG@10 and MRR are *offline* metrics: they ask whether the model would have listed what users went on to rate anyway. They can't see what a recommendation causes, because the logged data only shows what the old system showed. If the new model lists a good movie the old one never showed, nobody had the chance to pick it, so it counts as a miss. Products judge a new model *online*:

| Method | How | Pros | Cons |
| --- | --- | --- | --- |
| Offline evaluation | Replay logged data, as the lab does | Fast, free, repeatable | Biased toward the old system's choices; can't measure what a change causes |
| Shadow mode | The new model scores real requests beside the old one, but its answers aren't shown | Tests latency, errors and skew on real traffic, risk-free | Measures nothing about users' reactions |
| A/B test | A random share of users gets the new model; compare clicks, watch time, retention | Measures what the change causes | Takes days or weeks; needs enough users; can harm the users in the test |
| Interleaving | One list mixes both models' results, and counts whose items get clicked | Needs far fewer users than an A/B test, since each user compares both models at once | Only compares rankings, not whole experiences |

An A/B test also needs *guardrails*: metrics that mustn't get worse while the target improves (latency, error rate, complaints, diversity), and a stop rule.

## Serving: a feature store and a service

Many recommenders are batch jobs whose output is a database that the web application queries by user id. Writing that output into the live database a record at a time is slow, and a job that fails halfway leaves it half-updated. Instead, the job builds a brand-new database, and the service switches to it once it's whole, and can switch back (Ref: DDIA: chapter 10 page 411-414). The lab's models work that way. Each `pipeline.save` writes a new folder under `artifacts/`, and only when every file is on disk does it replace a small file, `current`, that names the folder to serve: switching back is `switch_to` an older folder. A service loads its models when it starts, so restart it after either. Until then it ranks with the old ones, and fails on a user or a movie that only the new batch knows. A *feature store* is a database of every user's and movie's current feature values, read by id, so the service looks up a user's rating count instead of counting their ratings on every request. The lab's is one SQLite file, `store.db`: a row of running totals per user and per movie, every rating, and a log of requests. Bigger ones keep two copies, the full history for training and a fast table for serving. The feature store can't simply be swapped, because it holds what the batch never saw: ratings recorded since the batch's cutoff, and the request log. So `store.rebuild` brings the live `store.db` up to the batch in one transaction. It keeps every rating the batch doesn't hold: those recorded since the cutoff, and any that arrived late, dated before it but after the batch read its data. It loads the batch's states, applies the kept ratings again, and leaves the log alone. A running service reads the old store or the new one, never half of each. Renaming a new file over the live one, the usual atomic swap, would also be unsafe for SQLite. In the mode the lab uses, SQLite writes each change to a second file beside the database, `store.db-wal`, and copies it into the main file later. That's Chapter 16's write-ahead log, WAL for short. A connection still open on the old file keeps its write-ahead log under the same name, and in the sandbox SQLite applied that log to the new file, bringing the old store back.

From then on, each new rating updates the store as it arrives. `POST /ratings` updates the user's and the movie's state, so the store stays a *materialized view* of every rating so far: a stored query result that each new event keeps current (Ref: DDIA: chapter 11 page 467). It records the rating in the same transaction. Doing all three in one transaction in one database avoids Chapter 26's dual-write problem: two systems written separately disagree when a crash lands between the writes, or when two writers' updates reach them in different orders (Ref: DDIA: chapter 11 page 452-453). `GET /recommendations/{user}` reads the user's current state, so a movie rated a second ago is no longer recommended.

| Freshness | Example | Pros | Cons |
| --- | --- | --- | --- |
| Batch only | Features recomputed every night | Simple; one code path | A day stale: yesterday's movie recommended again |
| Batch plus stream (the lab) | Nightly models; features updated per event | Fresh where it matters; models stay batch | Two paths to keep identical (one function covers the code, not the timing) |
| Online learning | The model itself updates per event | Adapts in minutes | Hard to test, roll back and debug; what it shows shapes what it learns within minutes (the feedback loops below) |

The serve experiment ran the service on a real port and replayed the test window in time order: every tenth rating first asks for 10 movies, at the rating's own time, and counts a hit when the movie the user then rated is among them. It ran three ways. First, with the store frozen at the cutoff. Second, with each rating recorded only among the movies the user has seen: the *seen filter*, the step that never recommends a movie the user has already rated, knows it, while every feature stays as it was. Third, with each rating sent to `POST /ratings`, as in service. The table's last column, PSI, is the drift measure of the next section: how far a feature's values in service have moved from training's, with 0 for no change, and anything above 0.25 worth acting on.

| Store | Requests | Hits, warm users | Hits, cold users | GET p50 / p95, ms | POST p50 / p95, ms | PSI of days since the last rating |
| --- | --- | --- | --- | --- | --- | --- |
| Frozen at the cutoff | 2,001 | 21 of 292 (0.072) | 84 of 1,709 (0.049) | 20.0 / 22.1 |  | 0.87 |
| Seen filter updated, features frozen | 2,001 | 22 of 292 (0.075) | 113 of 1,709 (0.066) | 19.3 / 21.1 |  | 0.87 |
| Ratings recorded as they arrive | 2,001 | 17 of 292 (0.058) | 95 of 1,709 (0.056) | 22.0 / 29.1 | 3.6 / 4.9 | 6.58 |

A request took about 19 to 22 ms at the median on the sandbox's CPU, and recording a rating about 4 ms. Every request hit or missed in each run, so two runs compare request by request. *McNemar's exact test* counts the requests that hit in one run and missed in the other, and asks how likely so lopsided a split would be if neither run were better. That chance is the table's p; below 0.05 is the usual bar for calling a difference real. Think of coin flips. 29 hits gained and none lost is 29 flips landing the same way, a chance of 2 × 0.5 to the power 29, the table's 0.000000004. Five gained and nine lost is an ordinary result for 14 flips, so its p is 0.42. The test treats requests as independent, but one user's requests come in bunches (the 1,709 cold requests came from 191 users), so each p is smaller than it should be:

| Change | Users | Hits gained | Hits lost | p |
| --- | --- | --- | --- | --- |
| Frozen to seen filter | warm | 1 | 0 | 1 |
| Frozen to seen filter | cold | 29 | 0 | 0.000000004 |
| Seen filter to live | warm | 4 | 9 | 0.27 |
| Seen filter to live | cold | 42 | 60 | 0.092 |
| Frozen to live | warm | 5 | 9 | 0.42 |
| Frozen to live | cold | 54 | 43 | 0.31 |

Only one change is clearly real. Updating the seen filter gave cold users 29 more hits and cost none: they rate dozens of movies in one sitting, and a frozen store kept spending slots on movies they had just rated. Fresh features on top of it gained 46 hits and lost 69, too few either way to tell from chance (p = 0.27 for warm users, 0.092 for cold). The live store's 0.058 for warm users against the frozen store's 0.072 looks like harm, but it's 5 hits gained and 9 lost (p = 0.42).

Fresh features still carry a risk, and the drift check shows it. With ratings recorded live, `days_since_last` scored a PSI of 6.6 against training, where the frozen store scored 0.87. Most of the shift is newcomers. In training, 58% of users had no rating before the label window, so their value was missing, and 4% had rated within the last 15 hours. Live, 1,709 of the 2,001 requests came from users new at the cutoff, who had nearly always rated within the hour: 98% of the live requests fell in that lowest bin, and 1% were missing. Those two bins give 5.2 of the 6.6. One function computes the features in both places, so the code can't disagree, but the moment it's applied can. The fix is to train on features taken at the moment of each request, which a log of served features provides (Hard problem 5).

## Watching for drift

A model trained on 1998's users keeps answering when its users change, with no error. *Drift monitoring* compares the distribution of what the service sees with what it trained on. The *population stability index* (PSI) cuts a feature's training values into ten bins of about equal counts, plus one for missing values. A value that many share, such as a count of 0, gets a bin of its own. For each bin, with a the served values' share and e the training share, it adds up (a - e) × ln(a / e). Take two bins holding half the training values each, and 70% and 30% of the served ones. They add (0.7 - 0.5) × ln(0.7 / 0.5) = 0.067 and (0.3 - 0.5) × ln(0.3 / 0.5) = 0.102, a PSI of 0.17. No term is ever negative, since the difference and the log always share a sign, so a bin that grew and one that shrank can't cancel out. A share below 0.0001 counts as 0.0001, or the log of 0 would be infinite. So a bin that empties adds a lot: one that held 10% of the training values adds 0.69 by itself, and a PSI of several units often means whole bins stopped filling. Common rules of thumb: under 0.1, stable; 0.1 to 0.25, watch; over 0.25, act (retrain, or find the bug). They need a few hundred values. In a simulation with the lab's 279 training users, 20 values drawn from the training distribution itself scored 1.2 on average, and 100 values 0.13, by chance alone. So the lab's check answers `too few` below 300.

Here is that example of two bins. Drag **Served in the first bin** to 100% to see what an empty bin costs.

![A bin that grew and a bin that shrank both add to the PSI](../images/ch55-psi-bins.png)

*[Click here to play with this interaction](../assets/ch55-psi-bins/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5bd79fb9-cf09).*

The drift experiment sent the serve experiment's 2,001 requests, each at its rating's time, to a service with a frozen store, then only those from users under 25, each sent twice, and read `GET /drift`:

| Traffic | Feature | Requests | PSI | Status |
| --- | --- | --- | --- | --- |
| Test-window users, in order | user\_count | 2,001 | 0.408 | act |
| Test-window users, in order | user\_mean\_rating | 2,001 | 0.469 | act |
| Test-window users, in order | days\_since\_last | 2,001 | 0.872 | act |
| Test-window users, in order | user\_age | 2,001 | 0.230 | watch |
| Only users under 25 | user\_count | 640 | 0.281 | act |
| Only users under 25 | user\_mean\_rating | 640 | 0.376 | act |
| Only users under 25 | days\_since\_last | 640 | 1.016 | act |
| Only users under 25 | user\_age | 640 | 5.308 | act |

Even ordinary traffic scored "act" on three features, and the reasons are real. Most requests come from newcomers, who rate dozens of movies in one sitting: 85% of requests had no rating history, against 58% of the training users (the training shares count each user once, however many rows they had). And the warm users' last ratings were further back at their requests, a median of 49 days against 9: the test window alone is 47 days long. A drift alarm says the inputs moved, not whether the model got worse, so teams tune thresholds on their own history and pair them with outcome metrics. The young-users traffic moved `user_age` from 0.23 to 5.3, a shift the other features barely show.

| Check | Watches | Catches | Misses |
| --- | --- | --- | --- |
| Input drift (PSI on features) | Each feature against training | New kinds of users; broken pipelines (a feature suddenly all missing) | Changes in what users want, with the same inputs |
| Prediction drift | The ranker's scores | A model behaving differently | Whether it's right |
| Outcome metrics | Hit rate, clicks, watch time, with a delay | Real quality | Slowly, after harm is done |
| Training-serving skew | Served features against the same features recomputed offline | Code paths that disagree | Drift both paths share |

## In production

- **Log what you served.** Store each request's features and the items shown, then join them with what users did next: that's the next training set, with exactly the features the model saw. That's a stream-stream join: two event streams, here requests and ratings, matched by user and movie within a time window (Ref: DDIA: chapter 11 page 473). Recomputing features later for training is how skew creeps in.
- **Feedback loops.** A recommender's training data is what it showed. Movies it never shows never get ratings, so it never learns they're good. Teams reserve a little traffic for exploration (random or uncertain items) and correct for *position bias*: an item in slot 1 is clicked more because it's in slot 1. One correction, rule 36 of this week's Rules of Machine Learning, trains with the slot as a feature, so the model credits the slot for those clicks. When serving, every candidate gets the same slot value, and only its own features order the list.
- **Cold start, three ways.** New users get features and popularity; new items get their content features and a guaranteed share of exposure; new products get a curated list until data arrives.
- **Retrain on a schedule, and version everything.** The models, the candidate counts, the feature code and the training shares the drift check compares with ship together, as one set. `GET /health` and every answer name the set's folder, so an answer can be traced to what produced it, and rolled back (`switch_to`). The service refuses a set trained on other features than its code computes. A real request log stores the version too; the lab's doesn't (Hard problem 5).
- **The ranker file is code.** The lab saves its ranker with pickle, and unpickling a file can run anything in it, as Chapter 53's `weights_only` guarded against. Production exports models to a format that holds no code, such as ONNX (Open Neural Network Exchange), a file that lists the model's operations and weights for any language's runtime to run: Hard problem 1 exports the user tower and the ranker that way, and serves the tower from Node.
- **Privacy.** Viewing history is personal data. Keep the request log as long as training needs and no longer, and let users see and clear their history.

## What the lab builds

The lab is `labs/ch55-recommender/`, in Python with NumPy, PyTorch, scikit-learn and FastAPI, a web framework that does for Python what Express does for Node, and checks each request against the types in the function's signature. You write the time split and the popularity baseline; BPR factorization by SGD; the two towers' vectors and their corrected in-batch loss; the point-in-time features; the candidate union and the ranker's rows; drift by PSI; and the service's feature store and recommendation path. Chapter 44's metrics come ported. Then eight experiments describe MovieLens, train on it, serve on a real port and print this chapter's tables. It's two weeks, 12 to 16 hours: Steps 1 to 4 in the first, and Steps 5 to 8 and a Hard problem in the second.

## Read alongside

**Core, this week:**

- **DDIA:** chapter 10, "The Output of Batch Workflows", page 411-414: search indexes and key-value stores built by batch jobs, and why the output is a new database, not writes into the live one. Chapter 11: "Keeping Systems in Sync", page 452-453 (dual writes); "Uses of Stream Processing", page 465-468 (materialized views kept current); and "Stream Joins", page 472-476 (the three kinds of join, and the time-dependence of joins).
- **Google's [Recommendation Systems](https://developers.google.com/machine-learning/recommendation) course:** [Candidate generation overview](https://developers.google.com/machine-learning/recommendation/overview/candidate-generation), [Matrix factorization](https://developers.google.com/machine-learning/recommendation/collaborative/matrix), [Deep neural network models](https://developers.google.com/machine-learning/recommendation/dnn/softmax), [Scoring](https://developers.google.com/machine-learning/recommendation/dnn/scoring) and [Re-ranking](https://developers.google.com/machine-learning/recommendation/dnn/re-ranking).
- **[Rules of Machine Learning](https://developers.google.com/machine-learning/guides/rules-of-ml)** (Martin Zinkevich), Google's lessons from production ML: log features at serving time, watch for skew, keep the first model simple.
- **AlgoMaster:** ML System Design's [Multi-Stage Ranking](https://algomaster.io/learn/ml-system-design/multi-stage-ranking), [Two-Tower Model](https://algomaster.io/learn/ml-system-design/two-tower-architecture), [Feature Stores](https://algomaster.io/learn/ml-system-design/feature-stores), [Data Drift Detection: PSI and KS Test](https://algomaster.io/learn/ml-system-design/data-and-model-drift-detection) and [Online Evaluation: Shadow Mode, Interleaving](https://algomaster.io/learn/ml-system-design/online-evaluation); and the [Multistage Ranking](https://algomaster.io/animations/ai-ml/ml-multistage-ranking), [Two Tower](https://algomaster.io/animations/ai-ml/ml-two-tower), [Feature Store](https://algomaster.io/animations/ai-ml/ml-feature-store), [Training-Serving Skew](https://algomaster.io/animations/ai-ml/ml-training-serving-skew) and [Data Drift](https://algomaster.io/animations/ai-ml/ml-data-drift) animations.
- **Jordan has no life:** [Recommendation Engine (YouTube, TikTok)](https://www.youtube.com/watch?v=QrZTmiZSRcw).

**Go deeper:**

- **Papers:** Rendle and others, [BPR: Bayesian Personalized Ranking from Implicit Feedback](https://arxiv.org/abs/1205.2618) (2009); Yi and others, [Sampling-Bias-Corrected Neural Modeling for Large Corpus Item Recommendations](https://research.google/pubs/sampling-bias-corrected-neural-modeling-for-large-corpus-item-recommendations/) (2019), YouTube's two towers and the logQ correction; Cheng and others, [Wide & Deep Learning for Recommender Systems](https://arxiv.org/abs/1606.07792) (2016), a Google Play ranker.
- **Jordan has no life:** [TikTok Monolith - Online Recommendation Systems](https://www.youtube.com/watch?v=8WVthsOAJgM), on training that keeps up with events.
- **AlgoMaster:** ML System Design's [Embedding-Based Retrieval](https://algomaster.io/learn/ml-system-design/embedding-based-retrieval), [Low-Latency Feature Serving](https://algomaster.io/learn/ml-system-design/feature-serving), [Batch vs Real-Time Inference](https://algomaster.io/learn/ml-system-design/batch-vs-real-time-inference), [ML Model Monitoring](https://algomaster.io/learn/ml-system-design/model-monitoring). Also its [A/B Testing ML Models](https://algomaster.io/learn/ml-system-design/ab-testing-for-ml), [Offline Model Evaluation and Data Leakage](https://algomaster.io/learn/ml-system-design/offline-evaluation), [ML Model Deployment Strategies](https://algomaster.io/learn/ml-system-design/model-deployment-strategies), and the [YouTube Video Recommendation](https://algomaster.io/learn/ml-system-design/design-video-recommendation-system) and [Recommendation System Design](https://algomaster.io/learn/ml-system-design/design-product-recommendation-system) interview designs (Hard problem 3); and the [Model Monitoring](https://algomaster.io/animations/ai-ml/ml-model-monitoring) and [Shadow Deployment](https://algomaster.io/animations/ai-ml/ml-shadow-deployment) animations.
- **Tools:** FastAPI's [Testing](https://fastapi.tiangolo.com/tutorial/testing/) and [Dependencies with yield](https://fastapi.tiangolo.com/tutorial/dependencies/dependencies-with-yield/); SQLite's [Write-Ahead Logging](https://www.sqlite.org/wal.html) and [Transaction](https://www.sqlite.org/lang_transaction.html) pages; scikit-learn's [HistGradientBoostingClassifier](https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.HistGradientBoostingClassifier.html) and [Permutation feature importance](https://scikit-learn.org/stable/modules/permutation_importance.html); PyTorch's [torch.onnx](https://docs.pytorch.org/docs/stable/onnx.html) and ONNX Runtime's [Node.js binding](https://onnxruntime.ai/docs/get-started/with-javascript/node.html) (Hard problem 1).
- **Kaggle:** the H&M competition (Hard problem 2), and its [datasets](https://www.kaggle.com/datasets) for larger recommendation sets.
- **The data:** GroupLens's [MovieLens 100K Dataset](https://grouplens.org/datasets/movielens/100k/) page, and Harper and Konstan, "The MovieLens Datasets: History and Context", ACM Transactions on Interactive Intelligent Systems (2015), which its license asks you to cite.

## Lab

The lab is in `labs/ch55-recommender/`:

```bash
cd labs/ch55-recommender
uv sync
uv run pytest
```

`uv sync` installs NumPy, scikit-learn 1.10.0, SciPy 1.18.1 (the serve experiment's statistical test), PyTorch 2.16.0, FastAPI 0.168.4 with uvicorn 0.58.0, the web server that runs it, and `httpx2`, an HTTP client that FastAPI's test client uses. Starlette, the library FastAPI is built on, deprecated the older `httpx` for it in 1.11. The tests download nothing: they use made-up ratings shaped like MovieLens, from `data.synthetic`, with users who come back in later sessions, tastes that lean by age and sex, and a hidden taste only the ratings reveal. The starter has these files:

- `split.py`: `cutoff`, `random_split`, `truth`, `top_k` and `popularity`, which you write; `window`, `seen` and `recommend_popular`, complete
- `mf.py`: `bpr_step` and `fit_bpr`, which you write; `MF`, `sigmoid` and `bpr_objective`, complete
- `towers.py`: the towers' `user_vectors` and `item_vectors`, and `in_batch_loss`, which you write; the features, `fit_towers` and `tower_scores`, complete
- `features.py`: `apply_rating`, `replay` and `pair_features`, which you write
- `ranker.py`: `candidate_lists`, `build_rows` and `rerank`, which you write; `fit_ranker`, complete
- `drift.py`: `proportions` and `psi`, which you write; `quantile_edges`, `status` and `report`, complete
- `store.py`: `record_rating`, which you write; the rest of the feature store, complete
- `serve.py`: `recommend_for`, which you write; `load_artifacts`, complete
- `data.py`, `metrics.py` (Chapter 44's metrics, ported), `pipeline.py`, `service.py`, `fetch.py`, `experiments.py` and `conftest.py`: complete
- nine test files: 26 tests in all

At the start, 24 tests fail: the two that check Chapter 44's ported metrics pass. Steps 1 to 7 pass 6, 8, 11, 14, 17, 21 and 26.

### Step 1: a split by time, and a baseline

Write the five functions in `split.py`:

```python
def truth(train, test):
    """{user: set of movies} that each user in test rated in test and not in train: what a good
    recommendation at the split would have shown them. A user whose test movies were all rated in
    train already is left out."""
    raise NotImplementedError("truth: not written yet (Step 1)")
```

```bash
uv run pytest test_split.py
```

### Step 2: factorization by SGD

Write `bpr_step` and `fit_bpr` in `mf.py`:

```python
def bpr_step(mf, u, i, j, lr, lam):
    """One step of stochastic gradient ascent on bpr_objective for arrays u, i, j; returns the
    batch's mean log sigmoid(x), before the step.

    With g = sigmoid(-x), the derivative of log sigmoid(x), each triple's gradients are:
    P[u]: g * (Q[i] - Q[j]) - lam * P[u];  Q[i]: g * P[u] - lam * Q[i];  Q[j]: -g * P[u] - lam * Q[j];
    b[i]: g - lam * b[i];  b[j]: -g - lam * b[j].
    Compute them all from the values before the step, then add lr times each with np.add.at: a user
    or a movie can appear in several triples of one batch, and each adds its share.
    """
    raise NotImplementedError("bpr_step: not written yet (Step 2)")
```

```bash
uv run pytest test_mf.py
```

One test checks your step against a numeric gradient of `bpr_objective` on a batch where one user, and one movie, appear twice. The other needs your factorization to beat popularity for users with history, and to draw its shuffles and negatives from one generator in the order `fit_bpr`'s docstring gives.

<details><summary>Hint: a batch where a user appears twice</summary>

`mf.P[u] += lr * dpu` with a repeated user applies only one of the updates: NumPy's fancy assignment writes each index once. `np.add.at(mf.P, u, lr * dpu)` adds every row.

</details>

### Step 3: two towers

Write the towers' `user_vectors` and `item_vectors`, and `in_batch_loss`:

```python
def in_batch_loss(user_vecs, item_vecs, item_ids, temperature=0.1, log_q=None):
    """The in-batch softmax loss: each row's own movie against every other movie in the batch.

    user_vecs and item_vecs are (B, dim), row r a user and the movie they rated. logits =
    user_vecs @ item_vecs.T / temperature, (B, B): row r's correct column is r. The other columns
    are the batch's other movies, so a popular movie turns up as a wrong answer far more often than
    a rare one, and the model learns to rank popular movies too low. log_q, when given, holds each
    movie's log share of the training ratings (indexed by id): subtract log_q[item_ids[c]] from every
    logit in column c (the logQ correction). A popular movie can also appear twice in a batch, and
    must not count as a wrong answer for a row whose own movie it is: set logits[r, c] to -inf
    wherever c != r but item_ids[c] == item_ids[r]. Return the mean cross-entropy of the rows
    against labels 0 to B - 1.
    """
    raise NotImplementedError("in_batch_loss: not written yet (Step 3)")
```

```bash
uv run pytest test_towers.py
```

The last test trains the towers and needs them to beat popularity for users with no history at all.

### Step 4: features at a point in time

Write `apply_rating`, `replay` and `pair_features` in `features.py`:

```python
def pair_features(user, item, now, mf_score, tower_score):
    """The ranker's inputs for showing one movie to one user at time now, in FEATURES' order:

    mf_score and tower_score as given (mf_score is nan for a user the factorization never saw);
    item_count; item_mean_rating (nan with no ratings); item_age_years, the year of now (UTC) minus
    the release year (nan when the year is 0, unknown); user_count; user_mean_rating (nan with no
    ratings); genre_match, the sum of the user's genre shares (genre_counts over their total) over
    the movie's genres (nan with no ratings); days_since_last, (now - last_time) / DAY (nan with no
    ratings); user_age; user_female. nan means "unknown", which the ranker handles itself.
    """
    raise NotImplementedError("pair_features: not written yet (Step 4)")
```

```bash
uv run pytest test_features.py
```

One test moves the machine's time zone 14 hours ahead of UTC, at 23:00 UTC on New Year's Eve, and requires a movie's age from the UTC year.

### Step 5: candidates and the ranker

Write `candidate_lists`, `build_rows` and `rerank` in `ranker.py`:

```python
def candidate_lists(users, sources, seen, n=50):
    """{user: candidate movies}: for each user, the n best of each source in turn, skipping movies
    the user has seen and movies an earlier source already gave, in that order.

    sources is a list of functions, each taking a user and returning an array of every movie's
    score (index 0 included), or None when it can't score that user (as the factorization can't
    score a user it never saw). seen maps a user to the set of movies they've rated; leave it
    unchanged (copy a user's set before adding to it).
    """
    raise NotImplementedError("candidate_lists: not written yet (Step 5)")
```

```bash
uv run pytest test_ranker.py
```

The last test runs the whole pipeline on the made-up data: candidate models before the label window, a ranker on its labels, everything retrained before the test window. It needs the ranker to beat popularity by 40% and come within 10% of the best single source.

### Step 6: drift

Write `proportions` and `psi` in `drift.py`:

```python
def proportions(values, edges):
    """The share of values in each of len(edges) + 2 bins, as an array that sums to 1.

    Bin b, for b from 0 to len(edges), holds the values v with edges[b - 1] <= v < edges[b] (the
    first bin has no lower edge, the last none above): np.searchsorted(edges, v, side="right").
    The extra last bin holds the missing values (nan). An empty list gives all zeros.
    """
    raise NotImplementedError("proportions: not written yet (Step 6)")
```

```bash
uv run pytest test_drift.py
```

### Step 7: the service

Write `record_rating` in `store.py` and `recommend_for` in `serve.py`:

```python
def record_rating(conn, user_id, item_id, rating, time):
    """Stores one new rating and updates both states, all in one transaction; returns the new
    (UserState, ItemState).

    Start with BEGIN IMMEDIATE, which takes SQLite's write lock at once, so two ratings for one user
    can't both read the old state. Then, inside the transaction: read both states (KeyError for a
    user or a movie the store doesn't know); refuse a movie the user already rated with ValueError;
    call apply_rating; write both rows back and insert the rating, with its stars and time; COMMIT.
    On any error, ROLLBACK and raise it, leaving nothing half-written. If the ROLLBACK fails too (a
    trigger's RAISE(ROLLBACK) has rolled back already), raise the first error, not the ROLLBACK's.
    """
    raise NotImplementedError("record_rating: not written yet (Step 7)")
```

```bash
uv run pytest
```

All 26 tests pass. One replays the test window's ratings through `record_rating` and requires the same states as a batch replay, and one rates from two threads at once. One asks the service and the pipeline for the same users' recommendations and requires the same lists, so the two code paths can't disagree; one runs the service on a real port.

<details><summary>Hint: two writers</summary>

A plain `BEGIN` in SQLite takes the write lock only at the first write, so two connections can both read a user's old state. The second to write fails at once with "database is locked", without waiting. The store runs in WAL mode, where a transaction that has read can't take the write lock while another holds it, nor after that one commits, since its snapshot is then out of date: either way, its write could overwrite the other's update. `BEGIN IMMEDIATE` takes the write lock first, and the other connection waits for it, up to the connection's timeout.

</details>

### Step 8: MovieLens, and the service by hand

```bash
uv run python fetch.py
uv run python experiments.py all
uv run python pipeline.py
uv run python service.py
```

`fetch.py` downloads the 4.9 MB archive from GroupLens and checks the SHA-256 of it and of the three data files it keeps, beside its README. The experiments take about 6 minutes on the sandbox's CPU. `pipeline.py` trains on every rating before the test window, saves the models in `artifacts/` and builds `store.db`; `service.py` then answers on port 8054, until you stop it. In a second terminal:

```bash
curl -s 'localhost:8054/recommendations/42?k=5'
curl -s -X POST localhost:8054/ratings -H 'content-type: application/json' -d '{"user": 42, "item": 7, "rating": 5}'
curl -s localhost:8054/drift
```

The rating answers 201 with the user's and the movie's new counts; sent again, it answers 409, `already_rated`, and user 42's next recommendations leave out movie 7, Twelve Monkeys. `GET /drift` says `too few`, since one request tells it nothing. Ask for 300 users' movies, and look again:

```bash
for u in $(seq 1 300); do curl -s "localhost:8054/recommendations/$u?k=5" > /dev/null; done
curl -s localhost:8054/drift
```

The service's clock is today's, so a request's "days since the last rating" is over 10,000, far from anything in training, and every movie is about 30 years older than the ranker learned it was. That's drift by construction: `GET /drift` flags the first, with a PSI of 4.7 in the sandbox, and nothing watches the second. The experiments set the service's clock to each rating's own time instead.

## Break it

1. **Assign where you should add.** In `bpr_step`, write `mf.P[u] += lr * dpu` instead of `np.add.at`. One test fails: `P moved by lr times something other than the objective's gradient; a user or movie in several triples must add every triple's share (np.add.at)`. With a repeated index, NumPy's `+=` on a fancy index reads each row once and writes it once, so only the last of a user's triples in the batch counts.
2. **Skip the correction.** In `in_batch_loss`, ignore `log_q`. Two tests fail: `logQ: subtract each column's movie's log share from that whole column`, and, after training, `users with no history: the towers use their features (0.050); popularity can't (0.124)`. Uncorrected, the towers learn to push popular movies down, because those are the batch's wrong answers most often, and they recommend worse than popularity.
3. **Let the future in.** In `replay`, stop at `t > until` instead of `t >= until`. Two tests fail: `replay counts only ratings before until: one at until belongs to the window being predicted`, and `user 34: the stream and the batch disagree`. That second one is training-serving skew in one line: the batch features count a rating the service hadn't seen yet at that moment.
4. **Begin without the lock.** In `record_rating`, write `BEGIN` instead of `BEGIN IMMEDIATE`. One test fails: `two writers for one user: ["OperationalError('database is locked')"]. Take the write lock first (BEGIN IMMEDIATE)`. A plain `BEGIN` takes no lock until the first write: both transactions read, then both try to write, and SQLite refuses the second at once, rather than let it overwrite the first's update.

## Check

**1. The leak experiment's random split scores higher than the split by time. Which number would you report to your team, and why?**

<details><summary>Answer</summary>

The split by time: the service will always recommend from the past into the future, and only that split measures it. A random split lets training see ratings from after the moments it's judged on, so a movie's later popularity, and each user's later tastes, are already in the model, and much of the higher number measures that leak. The rest comes from its test users, who all have a history.

</details>

**2. Why not run the ranker over every movie for every user, and skip candidate generation?**

<details><summary>Answer</summary>

Cost. The ranker computes features and a tree ensemble per user and movie: fine for 1,682 movies, impossible for millions within a request's few hundred milliseconds. Candidate sources are cheap by design (a lookup, a dot product, an approximate nearest-neighbor search), so they narrow millions to hundreds, and the expensive model spends its time only where it matters. The cost is that the ranker can't recover a good movie no source proposed, which is why candidate recall is measured on its own.

</details>

**3. Without the logQ correction, why do two towers trained on in-batch negatives recommend popular movies too rarely?**

<details><summary>Answer</summary>

A batch's other movies stand in for "movies this user didn't choose", but they're drawn from the training ratings, so a movie appears as a negative in proportion to its popularity. The loss pushes popular movies down for every user whose batch they appear in, far more often than rare ones, and the model learns scores that are too low for them. Subtracting each movie's log share during training cancels the sampling rate, so the scores estimate what a full softmax over all movies would.

</details>

**4. A ranker trained with each movie's rating count computed over the whole dataset scores far better offline than the lab's. Why would it disappoint in service?**

<details><summary>Answer</summary>

The count includes ratings from after each training example's moment, so the feature tells the model which movies are about to become popular. At serving time no feature can see the future, so the signal the model relied on is gone, and its probabilities no longer match how often users go on to rate a movie. Point-in-time features, computed as of each example's moment, make training see only what serving will see.

</details>

**5. Right after a deploy, the drift check flags "days since the last rating" with a PSI of 3. What do you check first?**

<details><summary>Answer</summary>

The serving code, before the users. A sudden, huge shift in one feature is more often a bug than a change in people. Look for a clock in another time zone or unit (milliseconds instead of seconds), a replayed or test clock, a default value filling in for a missing one, or features now taken at a different moment, as the serve experiment's live store showed. The lab's own service shows it: run by hand with today's clock, every user is about 10,000 days past their last 1998 rating. Compare the served feature for a few users with the same feature computed offline; if they differ, it's skew, not drift.

</details>

## Hard problems

**1. ONNX, served from Node.** Export the two towers' user network to ONNX with `torch.onnx.export`, and save every movie's vector as JSON. Then write a Node service that loads the user network with `onnxruntime-node`, computes a user's vector from their id and features, and returns the 50 movies with the highest dot products. This keeps Chapter 51's promise of an ONNX export, and Chapter 52's of a model served from Node. Export into `artifacts/`, which git ignores: the JSON holds MovieLens's user data, whose license keeps it out of a public repo. Done when Node's 50 match Python's `tower_scores` for 20 users, warm and cold, and your write-up gives the model file's size and a request's latency. Then export the ranker with skl2onnx, and make its scores match scikit-learn's within 0.000001 on the test candidates.

<details><summary>Answer</summary>

Wrap the towers in a module whose `forward(ids, feats)` returns `user_vectors(ids, feats)`, and export it with a dynamic batch size. PyTorch 2.16's exporter needs the `onnx` and `onnxscript` packages (`uv add onnx onnxscript`), and writes the weights to a separate `.onnx.data` file unless you pass `external_data=False`. In Node, map an id the towers never saw to 0, as `tower_scores` does, and pass the ids as `int64` in a `BigInt64Array`. In the sandbox, the user tower exported to a 157 KB file, and the movie vectors, with every user's features and the list of users the towers know, to 1.3 MB of JSON. `onnxruntime-node` 1.31.1 returned the same 50 movies, in the same order, as Python for 10 warm and 10 cold users, and 100 requests over local HTTP took 1.3 ms at the median and 3.6 ms at the 95th percentile. The ranker exported with skl2onnx's `to_onnx` (`uv add skl2onnx`; turn its `zipmap` option off to get plain probabilities) to a 106,742-byte file, but its scores differed from scikit-learn's by up to 0.028 on the test candidates; no user's top 10 changed in the sandbox, though nothing promises that. ONNX's tree ensemble reads float32, and scikit-learn scoring the same rows rounded to float32 agreed with ONNX within 0.00000013: a tree splits at a threshold between two float64 values, and rounding can move a value across it. So round the features to float32 before either model sees them, the training rows included. Training on rounded features alone cut the largest difference only to 0.0022, because the test rows still differ from their rounded copies. A float64 export wouldn't load in onnxruntime 1.32 (Python's package), whose tree ensemble only returns float32.

</details>

**2. Kaggle: H&M Personalized Fashion Recommendations.** Kaggle's [H&M Personalized Fashion Recommendations](https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations) asks for 12 articles per customer from two years of purchases. Bring the lab's pipeline to it: a split by time, popularity in the last week as a source, your factorization or towers, and a ranker. It needs a free Kaggle account, and the competition's rules accepted, to download its data; read the data page for its files and their size, and fetch only what the lab's pipeline needs. Done when your write-up has your validation score by time, your leaderboard score, and which source mattered most.

**3. Design: a video recommender.** Write AlgoMaster's [YouTube Video Recommendation System Design](https://algomaster.io/learn/ml-system-design/design-video-recommendation-system) with Chapter 39's kit, using Jordan has no life's [Recommendation Engine](https://www.youtube.com/watch?v=QrZTmiZSRcw) as a second reference: candidate sources, a ranker, features with their freshness, the request log, exploration, an A/B test with guardrails, and drift checks. Done when `checkdoc.mjs` passes, the estimates include the feature store's reads per second, and the design says how a new video gets its first views.

<details><summary>Answer</summary>

A strong design keeps the lab's shape at scale: several candidate sources (a two-tower model with an approximate nearest-neighbor index, recent co-watching, subscriptions, fresh popular videos) each returning hundreds; a heavier ranker on many features; a final pass for diversity and policy. Features come from a store fed by batch jobs and by streams of watch events, and every request logs the features it used, so training joins them with what was watched. New videos get a guaranteed slice of exploratory traffic, and an A/B test guards watch time, latency and complaints. Drift checks watch features and scores per region and per device.

</details>

**4. Alternating least squares.** Write the factorization the lab didn't build: ALS on views, every user-movie pair a 1 if rated and a 0 if not, the 1s weighted by a confidence of 1 + α, solved for each user's vector with the movie vectors fixed, then the reverse. The confidence's α is a setting to tune: [the paper that proposed it](http://yifanhu.net/PUB/cf.pdf) used 40 on its own data. Done when your ALS's recall@10 for warm users is in your write-up beside BPR's, with the time each took, and you explain which you'd choose for 100 million users.

<details><summary>Answer</summary>

Each half-step is a weighted least squares per user (or movie), Chapter 49's closed form with a weight per row: (Qᵀ C Q + λI) p = Qᵀ C r, with r the user's row of 1s and 0s. C holds the user's weights along a matrix's diagonal, λ is the penalty's strength, and I is the identity matrix. Computing Qᵀ C Q directly for every user costs a pass over all movies; the trick is Qᵀ Q (the same for everyone) plus a correction over only the movies the user rated. ALS needs no learning rate and parallelizes across users; BPR is simpler to change (another loss, features) and works in streaming mini-batches. At 100 million users, both are run distributed; ALS's per-user solves split cleanly across machines, and Spark's MLlib ships an ALS for that kind of scale.

</details>

**5. Learn from your own log.** First extend `log_request` to store every shown movie's eleven features and the model's version: the lab's log keeps only four user features and the movies chosen. Replay the test window through the service as the serve experiment does, keeping every request's logged rows. Join them with the ratings that followed (a stream-stream join), and train a ranker on that log alone. Build the log from the test window's first half. Done when your write-up compares your ranker with the batch-built one on the window's second half, and says which feature values differed between the log and a batch recomputation.

## Write-up

In `notes/ch55.md`, write three things. First, the pipeline in your own words: the three windows, what each model learns from, and why no model sees its judging window. Second, your experiment tables, with one sentence under each on what surprised you, and your request latencies on the Mac. Third, one feature your product computes for a model, and how its training and serving values are kept the same.

## At work

Find a ranking or recommendation surface in your product: a feed, search results, suggestions.

1. Find its stages: what proposes candidates, what ranks them, and what runs after (filters, diversity, business rules).
2. Find how its features are kept the same between training and serving, and whether served features are logged for training.
3. Find how a new model ships: offline metrics, shadow traffic, an A/B test, and which guardrails must hold.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find training data that includes what the model is judged on, raise it through your team's usual channel, never in this public repo.
