# 54 · Transformers from the inside

A transformer predicts the next token by letting every position look back at the ones before it, through *attention*, then thinking about what it found with a small network, many layers deep. You'll build attention from scratch in NumPy, then train a tiny transformer on this book's own text, generate from it with Chapter 40's sampler and tokenizer, and make generation fast with a KV cache.

## You already know the other end

| On the frontend | In a transformer |
| --- | --- |
| Autocomplete in a search box, suggesting the next word | A language model: the next token's probabilities, from the tokens so far |
| A query matched against each item's keys, returning the matching items' values | Attention: each position's query scored against every earlier key, and their values blended by score |
| Several independent filters over the same list | Heads: attention run several times at once, each free to look for something different |
| An `<ol>`'s numbers, without which the items are just a set | Position vectors: without them, attention can't tell order |
| Middleware that each adds to the request instead of replacing it | Residual connections: each part of a block adds a change to the token's vector |
| Memoizing what's already rendered, so an update recomputes only the new part | The KV cache: keys and values of earlier tokens, kept so each new token costs one step |

## Predicting the next token

Chapter 40 described a language model from outside: text becomes tokens, the model turns the tokens so far into one logit per token in its vocabulary, and a sampler picks the next one. Training makes that prediction good. Take a window of text, say 128 tokens, and ask the model at every position for the next token: position 0 predicts token 1, position 1 predicts token 2, and so on. The loss is the cross-entropy of those predictions, Chapter 49's loss and the one Chapter 45's fine-tune lowered, averaged over every position of every window in the batch.

A loss in these units has a friendlier form, *perplexity*: e to the loss. A perplexity of 4 means the model is as unsure as if it chose among 4 equally likely tokens at each step. A model that knows nothing guesses uniformly, so its first loss is about ln(vocabulary), the natural logarithm, which JavaScript calls `Math.log`: ln 125 = 4.8 for the 125 characters of this book. The lab's test checks that a new model starts there.

## Attention, step by step

Every token arrives as a vector of C numbers, its embedding, so a window of T tokens is an array of shape (T, C). Attention lets each position gather information from earlier positions. The positions all belong to one text, so this is *self-attention*: a text looking at itself. It takes three steps:

1. **Project.** Three learned matrices turn each token's vector into a *query* (what this position is looking for), a *key* (what this position offers) and a *value* (what it passes on if chosen).
2. **Score.** Each position's query is compared with every key by a dot product: multiply the two number by number and add up, which gives a high score when the two point the same way. The score is divided by the square root of d, the number of entries in each vector, and a softmax turns each row of scores into weights that sum to 1. These *attention weights* are worked out afresh for every text. They aren't the model's weights: those are the three matrices, which training sets.
3. **Blend.** Each position's output is its weights times the values: a weighted average of what the positions it attended to pass on.

In matrix form, for queries Q, keys K and values V of shape (T, d), that's two lines:

```python
weights = softmax(Q @ K.T / sqrt(d))    # (T, T): row i says how much position i looks at each j
out = weights @ V                       # (T, d)
```

The picture follows one word through the three steps. Press another word to make it ask. Its query meets each key, the scores become weights that add up to 100%, and the output blends the values by those weights. A word uses only itself and the words before it: the later ones are *masked*, as the next paragraph explains.

![Each position blends the values whose keys match its query](../images/ch54-one-query.png)

*[Click here to play with this interaction](../assets/ch54-one-query/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#18721a51-4d25).*

The division by sqrt(d) keeps the scores in a usable range. Say the entries of q and k have *variance* 1 (the standard deviation, squared). Then their dot product over d numbers has variance d, so with the lab's d of 32, a typical score is about 5.7, the square root of 32. Large scores make the softmax nearly *one-hot*: one weight near 1, the rest near 0. Between scores of 5.7 and 0, it gives the first 99.7%; divided by 5.7 they are 1 and 0, and it gives 73%. At 99.7% the softmax is almost flat, with a slope over 50 times smaller than at 73%, so almost no gradient gets through, and the model can hardly learn to look elsewhere. A *causal mask* sets the score of every later position to minus infinity before the softmax, so its weight is exactly 0. Position i may look at positions 0 to i, never ahead. That's what lets training predict at every position at once without any position reading its answer.

The picture sets what each position reads beside the token it must predict. That token is always the first one the mask hides; for the last position, it comes after the window.

![Each position reads itself and what came before, never the token it must predict](../images/ch54-causal-mask.png)

The scores are a T-by-T matrix for each head, so attention's work and memory grow with the square of the context: 16,384 scores for the lab's 128 positions, and over a billion for 32,768. FlashAttention computes the same result in tiles that fit in a GPU's fastest memory, never storing the whole matrix; PyTorch's `scaled_dot_product_attention`, which the lab's model calls, chooses such a *kernel* when one is available. (This kind of kernel is a compiled routine for one operation, not Chapter 53's block of weights.)

The attention experiment compared the lab's NumPy attention with PyTorch's, on 32 sequences of 4 heads, with PyTorch on one thread; times are the range over three runs on the sandbox's 4-core CPU:

| Positions | NumPy, ms | PyTorch, ms | Largest difference |
| --- | --- | --- | --- |
| 128 | 22.8 to 25.6 | 4.0 to 4.1 | 1.1e-06 |
| 512 | 312 to 318 | 46.8 to 48.2 | 1.1e-06 |

The two agree to float32's precision. Four times the positions cost NumPy 12 to 14 times the time and PyTorch 11 to 12 times: both do 16 times the arithmetic, the square at work, and PyTorch's compiled kernel was 6 to 7 times faster at each size. On four threads PyTorch took 1.2 to 1.4 ms at 128 positions and about 14.5 at 512, about three times faster than on one.

## Many heads

One attention looks for one kind of thing at a time. *Multi-head attention* splits each token's C numbers into H heads of C / H, runs attention in each head separately, joins the results, and mixes them with one more matrix. The work is the same as one big head: 4 heads make 4 times as many scores, each from a dot product a quarter as long. But each head has a softmax of its own, so it can learn its own pattern: one attends to the previous character, another to the opening of the current word, another to the last quotation mark.

| Variant | Keys and values | Pros | Cons |
| --- | --- | --- | --- |
| Multi-head | One set per query head | Each head fully independent; the lab's | The largest KV cache |
| Multi-query | One set shared by every query head | The smallest cache: H times smaller | Some quality lost |
| Grouped-query | One set per group of query heads | Most of multi-head's quality with a much smaller cache; Llama 3's | One more setting |

Gemma 3 uses grouped-query attention, and in its 1B model all 4 query heads share one key-value head, by its published configuration: multi-query, the extreme case.

## Where each token is: positions

Attention by itself doesn't know order: it compares contents, so "dog bites man" and "man bites dog" give each word the same scores against the same words. The causal mask gives some sense of position, since position 5 sees 6 tokens and position 50 sees 51, but models add position information explicitly.

The table names two ancestors. The *original transformer* is the 2017 model of [Attention Is All You Need](https://arxiv.org/abs/1706.03762), built to translate, and GPT-2 is OpenAI's text generator from 2019. Two of its rows need a picture first.

*Sinusoidal* positions work like the hands of a clock. Each pair of numbers in the vector is the tip of one hand, and each hand turns at its own speed. The fastest goes around in about 6 positions, so it tells neighbors apart. The slowest needs over 50,000, so it hardly moves within a window, and those in between tell near from far. Together they give every position a reading of its own.

*Rotary* positions add nothing to the token's vector. Inside attention, they take a query's or a key's numbers two at a time, as a point on a plane, and turn each point around the center, as CSS's `rotate()` does. The later the position, the larger the angle.

| Positions | How | Pros | Cons |
| --- | --- | --- | --- |
| Learned | A table of one trained vector per position, added to each token's embedding; GPT-2's and the lab's | Simple; learns what helps | Nothing beyond the table's last position |
| Sinusoidal | Fixed vectors of sines and cosines at many speeds, added the same way; the original transformer's | No weights; defined at any position | In practice, a model still does badly past the length it was trained on ([Press and others, 2021](https://arxiv.org/abs/2108.12409)) |
| Rotary (RoPE) | Rotates each query and key by an angle that grows with position, so their dot product depends on the distance between them | Relative positions in every head; Llama's and Gemma's | A little more arithmetic in attention (Hard problem 2) |
| None | Only the mask's hint | Nothing to learn | Weaker on order |

The positions experiment trained the same model three ways, each for 2,000 steps with its schedule shortened to match, so the learned row differs from the chars table's step 2,000:

| Position vectors | Training loss after 2,000 steps | Validation loss |
| --- | --- | --- |
| Learned | 1.583 | 1.663 |
| Sinusoidal | 1.513 | 1.608 |
| None | 1.951 | 1.982 |

The fixed sinusoidal vectors did best in this short run: they need no training, while the learned table must learn its 128 vectors from data. With no positions at all, validation loss was 0.3 higher, though the mask's hint still taught the model some order. One detail mattered more than the choice. The first sinusoidal run added the raw table to token embeddings that start near 0.02, the spread of their random first values. The table's numbers reach 1, and their typical size is about 0.7 (square them, average, and take the root). So position drowned out which token was there, and that run reached only 2.207, worse than no positions. The lab divides the table by the square root of the vector size, C = 128, the factor the original transformer used (it multiplied the embeddings by it instead), which brings the table to about 3 times the tokens' starting size instead of 35.

## The block

A transformer stacks *blocks* of the same shape, each with its own weights. Each has two parts: attention, where tokens exchange information, and an MLP, where each token thinks on its own (widen to 4C numbers, then a GELU, Chapter 52's smooth version of ReLU, then back to C). Each part is wrapped the same way: normalize its input with a *layer norm*, compute, and add the result back to the input.

![Each block adds the changes from attention and the MLP to every token vector](../images/ch54-block.png)

The additions are the *residual connections* Chapter 52 named: each part adds a change to the token's vector instead of replacing it, so the loss's gradient flows straight down the stack through the additions, and a deep model trains like a shallow one. An addition hands its gradient to both of its inputs unchanged. So even where a part passes back almost nothing, the path around it passes back everything. In Chapter 52's badly started network, with no such path, each layer passed on less than a third. *Layer norm* is Chapter 53's batch norm turned sideways: it normalizes each token's C numbers by their own mean and spread, not by the batch's, so it behaves the same in training and in use, and for one token or a thousand. Putting it before each part ("pre-norm", GPT-2's choice) trains more stably than the original transformer's after-the-addition placement.

The lab's model, `TinyGPT`, adds a token embedding and a position vector, runs 4 blocks, normalizes once more, and turns each vector into logits. It's *decoder-only*, as GPT-2 and Gemma are. The original transformer had two stacks: an *encoder*, which read the whole sentence to translate and needed no causal mask, and a *decoder*, which used one as it wrote the translation token by token. A model that only continues a text needs just the second. The output layer reuses the embedding table, transposed (*weight tying*): the same vector that says "this is a `q`" on the way in scores `q` on the way out, and it saves vocabulary × C weights.

The table counts the weights. Two thirds of each block are its MLP: 128 × 512 and 512 × 128 weights, plus 640 biases, make 131,712. Attention's four matrices, 128 × 128 each, make 66,048 with their biases. The two layer norms, with a scale and a shift for each of 128 numbers, make 512.

| Part | Weights, 125 characters |
| --- | --- |
| Token embeddings (also the output layer) | 16,000 |
| Position vectors (128 positions) | 16,384 |
| One block: layer norms, attention (Q, K, V and output), MLP | 198,272 |
| 4 blocks and the final layer norm | 793,344 |
| Total | 825,728 |

## Training on this book

The corpus is this book's Markdown, every file under `book/` but ERRATA, as it stood when the experiments ran on 2026-12-22: 62 files, this chapter among them with its earlier numbers. Your book will have grown since (Part VII, corrections), so your character count, weights and losses will differ a little. Six whole chapters, one from each of Parts I to VI (4, 12, 21, 33, 44 and 51), are held out for validation: windows from the same document would overlap and leak, as Chapter 50's repeated messages did.

| Split | Documents | Characters | BPE tokens (1,024) | Characters per token |
| --- | --- | --- | --- | --- |
| Training | 56 | 1,928,016 | 797,470 | 2.42 |
| Validation | 6 | 216,791 | 92,346 | 2.35 |

The training text has 125 distinct characters, and the validation chapters use no new ones. Chapter 40's BPE, trained on the training text, learned its 768 merges (1,024 tokens, less the 256 single bytes) in 2 seconds in Python; its longest tokens are words this book repeats: "algomaster", " Postgres", " requests", " database", " complete".

The lab trains with AdamW, Chapter 53's warmup and cosine schedule (100 steps up to 0.001, then down to 0.0001), and *gradient clipping*: if the gradient's total length passes 1, it's scaled down to 1, so one strange batch can't throw the weights far. (That length is the square root of all the gradient's numbers, squared and added up.) Each step reads 32 windows of 128 tokens, so 5,000 steps read about 20 million tokens, about 11 passes over the 1.93 million characters of training text. Dropout of 0.1 slows memorizing. The chars experiment trained on characters:

| Step | Rate | Training loss | Validation loss | Validation bits per character | Minutes |
| --- | --- | --- | --- | --- | --- |
| 500 | 0.00099 | 2.268 | 2.286 | 3.297 | 1.6 |
| 1000 | 0.00093 | 1.850 | 1.900 | 2.741 | 3.2 |
| 1500 | 0.00083 | 1.619 | 1.696 | 2.447 | 4.9 |
| 2000 | 0.00071 | 1.496 | 1.596 | 2.303 | 6.6 |
| 2500 | 0.00056 | 1.425 | 1.533 | 2.211 | 8.2 |
| 3000 | 0.00042 | 1.375 | 1.494 | 2.155 | 9.9 |
| 3500 | 0.00029 | 1.345 | 1.466 | 2.114 | 11.6 |
| 4000 | 0.00019 | 1.320 | 1.445 | 2.085 | 13.3 |
| 4500 | 0.00012 | 1.305 | 1.434 | 2.069 | 15.1 |
| 5000 | 0.00010 | 1.294 | 1.424 | 2.054 | 16.8 |

Validation loss is the number to watch: training loss keeps falling as the model memorizes, while validation loss on unseen chapters flattens. Here validation loss fell 0.010 in the last 500 steps, while the gap between the two grew from 0.02 to 0.13. Bits per character makes models with different tokenizers comparable: a model's total loss on the validation text, divided by its characters, in bits. A *bit* is the surprise of one coin flip. The loss uses natural logarithms, so dividing it by ln 2, about 0.693, turns it into bits. For the character model that's 1.424 / 0.693 = 2.05 bits a character: as unsure as a choice among about 4 characters. The bpe experiment trained the same model on Chapter 40's byte-level BPE with 1,024 tokens:

| Step | Rate | Training loss | Validation loss | Validation bits per character | Minutes |
| --- | --- | --- | --- | --- | --- |
| 500 | 0.00099 | 3.844 | 3.966 | 2.438 | 1.8 |
| 1000 | 0.00093 | 3.409 | 3.615 | 2.222 | 3.6 |
| 1500 | 0.00083 | 3.151 | 3.427 | 2.106 | 5.4 |
| 2000 | 0.00071 | 2.985 | 3.309 | 2.033 | 7.2 |
| 2500 | 0.00056 | 2.875 | 3.228 | 1.984 | 9.0 |
| 3000 | 0.00042 | 2.783 | 3.177 | 1.953 | 10.9 |
| 3500 | 0.00029 | 2.720 | 3.134 | 1.926 | 12.6 |
| 4000 | 0.00019 | 2.675 | 3.101 | 1.906 | 14.4 |
| 4500 | 0.00012 | 2.643 | 3.082 | 1.894 | 16.2 |
| 5000 | 0.00010 | 2.623 | 3.067 | 1.885 | 18.0 |

A BPE token carries about 2.4 characters, so its loss per token is higher, and the column to compare is bits per character: 1.89 against the character model's 2.05, about 8% fewer, in about the same time, with 14% more weights (the bigger embedding table). That 1.89 is 3.067 / 0.693 bits a token, spread over the 2.35 characters a token holds. In its 5,000 steps it also read about 2.4 times as much text: about 26 passes over its 797,470 training tokens, against the character model's 11. Its 128-token context also covers about 300 characters, not 128. At temperature 0.8, after the heading "## In production", it wrote:

```text
Weeight is a request you stores a contamp. Then rules there in every other frontend, so the result is every limits, and its owner's new node size is the original aborted when there are susted (Ref: DDIA: chapter 12 page 412-46).

The ch. A second in a dataset, the summary
```

It has learned the book's shapes, down to a DDIA citation in the book's own form with a page range that runs backward, without the meaning.

## Generating, and the KV cache

Generation is the loop from Chapter 40: run the model on the tokens so far, take the last position's logits, sample one token with Chapter 40's sampler, append it, repeat. Run naively, each step recomputes every earlier position, though their keys and values haven't changed: the causal mask means position 5's key never depends on later tokens. The *KV cache* keeps each layer's keys and values, so each new step computes the new token's query, key and value only, appends the key and value, and attends over the cache. The output is the same, token by token, up to rounding; the lab's test requires exactly the same tokens with and without it.

The picture generates from a prompt of three tokens, with a window of six instead of the lab's 128. Press **Next**: at step 5 the text no longer fits, every token moves one place, and the cache has to be built again.

![After the prompt, the cache computes one token a step, until the window slides](../images/ch54-kv-cache.png)

*[Click here to play with this interaction](../assets/ch54-kv-cache/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#18721a51-4d25).*

The time saved is smaller than those counts suggest. In the first row below, the cache computed 127 positions (a prompt of 4, then one for each of 123 more steps) instead of 8,122, and took a little over half as long. Timed on the sandbox's 4-core CPU:

| New tokens | Final length | Seconds without the cache | Seconds with it | Speedup | Same tokens |
| --- | --- | --- | --- | --- | --- |
| 124 | 128 | 0.16 | 0.09 | 1.8 | yes |
| 500 | 504 | 0.88 | 0.87 | 1.0 | yes |

With 124 new tokens the whole text fits in the 128-token context, and the cache nearly halved the time. The saving is modest because this model is small: each full pass is cheap, so fixed costs per step dominate, and the saving grows with the model and the context. With 500 new tokens the cache saved nothing, for a reason the next paragraphs explain. Both ways chose exactly the same tokens.

The cache costs memory: two vectors, a key and a value, per layer per token. The lab's model needs 2 × 4 layers × 128 numbers × 4 bytes = 4 KiB per token in float32. Gemma 3 1B, by its configuration, has 26 layers and keeps one key and one value of 256 numbers in each. In 16-bit floats that would be 2 × 26 × 256 × 2 bytes = 26 KiB per token if every layer kept every token: about 830 MiB at its full 32,768. But 22 of its 26 layers attend only to the last 512 tokens (*sliding-window attention*; the technical report gives 1,024, the 1B's configuration 512), which brings it to about 140 MiB: 128 for the 4 layers that keep everything, and 11 for the other 22. That's why the KV cache, not the weights, often limits how many users a GPU can serve at once.

The lab's position vectors are *absolute*: each belongs to one place in the window, from 0 to 127. Once a sequence passes 128 tokens, the window slides and every token's position changes. The cached keys and values were computed with the old positions, so the cache must be rebuilt at every step, and caching stops helping. Rotary positions remove the position part of that problem, since a query and a key interact through their distance only. They don't make a sliding cache exact by themselves: a token's keys in the second block were computed while it could still see tokens that have since dropped out of the window. Models that slide a window are trained with a banded mask, each token seeing only the last W tokens at every layer, so a cache that drops its oldest entries computes exactly what training did.

The sampling experiment generated 200 characters from the character model after the heading "## In production", with Chapter 40's sampler (seed 1 for the random ones):

**Temperature 0 (greedy):**

```text
Write `server.mjs` in `compare.mjs`, `complete` and `complete` and `complete
- `test/ch42.test.mjs`: `compare.mjs`, `complete.mjs`, `test` and `compare` and `compare` and `compare` and `compare` and `
```

**Temperature 0.7:**

```text
Warns for a commit seconds and compute is a read through the term time or waiting in the same id a read from tells that start, and the lab user and adds no its already part the caller for a random wri
```

**Temperature 1.0:**

```text
TODP_LIMItRIMED), and 2.42 containives because 102 · Feeds | Webhooks another keys are after it a first compute 2^126 bytes again, the lab user 52% are misses the question's miss the part balance, you
```

**Temperature 1.5:**

```text
T'sts mody if a k, signError; respot sched.Read modwn coursors (paths, over cameHindroad, a noic>

Load's `{}`

 throngerBackended`. The betweee that's, for grodes' close-m tobs 68 request, oen thavy
```

**Temperature 1.0, top-p 0.9:**

```text
The user with `PORT` after Chapter 8's change data workers, the same request and on the local handler no settle, which the cache, the first wait shape the lab's configuration model server a random wri
```

Greedy decoding soon falls into a loop: after "and `compare`", the likeliest next characters lead back to it. At 0.7 the model writes the book's words (a commit, a read, the lab user), with no meaning. At 1.0 the words get stranger, and at 1.5 the flattened distribution picks enough rare characters to break words apart. Top-p 0.9 at temperature 1.0 cuts that tail and reads closer to 0.7.

## From this to Gemma

|  | The lab's model | Gemma 3 1B, by its configuration |
| --- | --- | --- |
| Vocabulary | 125 characters, or 1,024 BPE tokens | 262,144 tokens |
| Blocks | 4 | 26 |
| Vector size | 128 | 1,152 |
| Heads | 4 query, 4 key-value | 4 query, 1 key-value, of 256 each |
| MLP | 512, GELU | 6,912, gated |
| Context | 128 | 32,768, most layers seeing the last 512 |
| Positions | Learned | Rotary |
| Weights | 0.8 million | 1 billion |

Gemma 3 also normalizes more: RMSNorm, a cheaper layer norm, before and after each part, and on the queries and keys themselves (*QK-norm*, which keeps their dot products from growing too large), by its [technical report](https://arxiv.org/abs/2503.19786). [RMSNorm](https://arxiv.org/abs/1910.07467) divides a token's numbers by their typical size, their root mean square, without first subtracting the mean.

Two rows of the table need a word. A *gated* MLP widens each token twice, puts one copy through a GELU, and multiplies the two, number by number. So one copy decides how much of the other gets through ([GLU variants](https://arxiv.org/abs/2002.05202)). And Gemma's heads aren't its vector cut in 4, which would give 288 numbers each. Their size is a setting of its own: four heads of 256 join into 1,024 numbers, and the last matrix turns them back into 1,152.

Everything else is the same idea at larger scale, trained on trillions of tokens instead of 1.93 million characters, then tuned to follow instructions (Chapter 45's fine-tuning, done first by the model's makers).

## In production

- **The KV cache is the serving bottleneck.** Its memory grows with every user's context, so servers page it in blocks (vLLM's PagedAttention; Chapter 48 builds one), share it between requests with the same prefix (Chapter 40's cached input tokens), and choose models with fewer key-value heads.
- **The tokenizer is part of the model.** A model served with a different tokenizer, or a different version of one, reads garbage. Ship them together and test the pair, as the lab's ports are tested against Chapter 40's output.
- **Long contexts cost in two ways.** Attention's work grows with the square of the context, and the cache with its length, so a prompt twice as long costs more than twice as much to *prefill*, the pass that reads the prompt before the first new token.
- **Training runs spike.** Large runs see sudden jumps in loss; gradient clipping (this chapter), warmup and checkpoints (Chapter 53) are the standard defenses, and teams restart from the last good checkpoint with the offending batches skipped.
- **Perplexity isn't quality.** A lower validation loss means better next-token prediction on that text, not a more useful assistant. Products judge models with task evaluations, as Chapter 44 built.
- **Evaluation text must stay unseen.** Held-out documents, not held-out windows, and no test questions in the training data (Chapter 45's contamination checks).

## What the lab builds

The lab is `labs/ch54-transformer/`, in Python with NumPy and PyTorch. You write attention, the causal mask, multiple heads and sinusoidal positions in NumPy; the model's attention layer with a KV cache, its block and its forward pass in PyTorch; the batches, the loss estimate and the training loop; and generation with and without the cache. Chapter 40's tokenizer and sampler come ported and checked. Then seven experiments print this chapter's tables; three of them train models on this book. It's two weeks, 12 to 16 hours: Steps 1 to 3 in the first, and Steps 4 to 6 and a Hard problem in the second.

## Read alongside

**Core, this week:**

- **Andrej Karpathy:** [Let's build GPT: from scratch, in code, spelled out](https://www.youtube.com/watch?v=kCc8FmEb1nY), the video this lab parallels, from his [Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html) series.
- **3Blue1Brown:** [Transformers, the tech behind LLMs](https://www.youtube.com/watch?v=wjZofJX0v4M) and [Attention in transformers, step-by-step](https://www.youtube.com/watch?v=eMlx5fFNoYc) (Deep Learning, chapters 5 and 6).
- **Dive into Deep Learning:** [Attention](https://d2l.ai/chapter_attention/index.html), sections 10.1 to 10.4, and [Transformers](https://d2l.ai/chapter_transformers/index.html), sections 11.1 to 11.3: the block, GPT and the KV cache.
- **AlgoMaster:** AI Engineering's [Transformer Architecture and Self-Attention](https://algomaster.io/learn/ai-engineering/transformer-architecture), and the [Self Attention](https://algomaster.io/animations/ai-ml/ai-self-attention), [Multi Head Attention](https://algomaster.io/animations/ai-ml/ai-multi-head-attention), [Attention Masking](https://algomaster.io/animations/ai-ml/ai-attention-masking), [Positional Encoding](https://algomaster.io/animations/ai-ml/ai-positional-encoding), [Transformer Block](https://algomaster.io/animations/ai-ml/ai-transformer-block) and [KV Cache](https://algomaster.io/animations/ai-ml/ai-kv-cache) animations.

**Go deeper:**

- **Papers:** Vaswani and others, [Attention Is All You Need](https://arxiv.org/abs/1706.03762) (2017), the transformer, and [The Annotated Transformer](https://nlp.seas.harvard.edu/annotated-transformer/), which implements it line by line. On normalization: Ba and others, [Layer Normalization](https://arxiv.org/abs/1607.06450) (2016), and Xiong and others, [On Layer Normalization in the Transformer Architecture](https://arxiv.org/abs/2002.04745) (2020), on pre-norm. On positions, heads and serving: Su and others, [RoFormer](https://arxiv.org/abs/2104.09864) (2021), rotary positions; Ainslie and others, [GQA](https://arxiv.org/abs/2305.13245) (2023); Dao and others, [FlashAttention](https://arxiv.org/abs/2205.14135) (2022); Kwon and others, [PagedAttention](https://arxiv.org/abs/2309.06180) (2023), the KV cache in serving; Leviathan and others, [Speculative Decoding](https://arxiv.org/abs/2211.17192) (2022), Hard problem 5; and the [Gemma 3 Technical Report](https://arxiv.org/abs/2503.19786) (2025).
- **Gemma 3 1B's [configuration](https://huggingface.co/unsloth/gemma-3-1b-it/blob/main/config.json)**, the source of this chapter's comparison table.
- **PyTorch's documentation:** [scaled\_dot\_product\_attention](https://docs.pytorch.org/docs/stable/generated/torch.nn.functional.scaled_dot_product_attention.html), [MultiheadAttention](https://docs.pytorch.org/docs/stable/generated/torch.nn.MultiheadAttention.html), [AdamW](https://docs.pytorch.org/docs/stable/generated/torch.optim.AdamW.html) and [clip\_grad\_norm\_](https://docs.pytorch.org/docs/stable/generated/torch.nn.utils.clip_grad_norm_.html).
- **AlgoMaster:** AI Engineering's [LLM Decoding: Greedy, Sampling, Beam Search](https://algomaster.io/learn/ai-engineering/how-llms-generate-text) and [How LLMs Are Trained: Pretraining to RLHF](https://algomaster.io/learn/ai-engineering/llm-training-pipeline), and the [GPT Generation Loop](https://algomaster.io/animations/ai-ml/ai-gpt-generation-loop), [RoPE](https://algomaster.io/animations/ai-ml/ai-rope), [Layer Norm](https://algomaster.io/animations/ai-ml/ai-layer-norm), [Grouped Query Attention](https://algomaster.io/animations/ai-ml/ai-grouped-query-attention), [Flash Attention](https://algomaster.io/animations/ai-ml/ai-flash-attention) and [Speculative Decoding](https://algomaster.io/animations/ai-ml/ai-speculative-decoding) animations.
- **Kaggle:** its [Notebooks documentation](https://www.kaggle.com/docs/notebooks), for Hard problem 1's longer run on a GPU.

## Lab

The lab is in `labs/ch54-transformer/`:

```bash
cd labs/ch54-transformer
uv sync
uv run pytest
```

`uv sync` installs NumPy, PyTorch 2.16.0 and `regex`, which the tokenizer's pre-split needs for Unicode letter classes such as `\p{L}`: Python's own `re` module doesn't have them. The tests download nothing and don't read the book: they train on a repeated sentence and check against fixed values. The starter has these files:

- `attention.py`: `causal_mask`, `attention`, `split_heads`, `merge_heads`, `multi_head_attention` and `sinusoidal_positions`, which you write; `softmax`, complete
- `model.py`: `CausalSelfAttention.forward`, `Block.forward`, `TinyGPT.forward` and `generate`, which you write; `KVCache`, `MLP`, the layers' setup and `position_vectors`, complete
- `train.py`: `get_batch`, `estimate_loss` and `train`, which you write; `Config`, `warmup_cosine` (Chapter 53's, copied) and `make_optimizer`, complete
- `bpe.py` and `sampling.py`: Chapter 40's tokenizer and sampler, ported to Python, complete; `fixtures/chapter40.json` holds the JavaScript reference's output for them
- `data.py` and `experiments.py`: complete
- five test files: 22 tests in all; `conftest.py` holds the stand-in for a GPU that two of them use

At the start, 19 tests fail: the three that check the ports pass. Steps 1 to 5 pass 6, 9, 15, 19 and 22.

### Step 1: attention

Write `causal_mask` and `attention` in `attention.py`:

```python
def attention(q, k, v, mask=None):
    """Scaled dot-product attention: returns (out, weights).

    scores = q @ k's last two axes swapped, divided by sqrt(d), the size of q's last axis: one score
    per pair of positions, (..., T, T). Keep q's dtype: divide by math.sqrt(d), a Python float.
    np.sqrt(d) is a float64 NumPy number, and NumPy 2 makes a float32 array divided by it float64.
    Where mask is False, set the score to -inf, so that position gets weight 0. weights = softmax of
    the scores along the last axis: each row sums to 1. out = weights @ v, (..., T, d). mask, when
    given, is (T, T) and broadcasts over the leading axes.
    """
    raise NotImplementedError("attention: not written yet (Step 1)")
```

```bash
uv run pytest test_attention.py -k "causal or attention_matches or stable"
```

In these shapes, `...` stands for any number of axes in front: none for one sequence, (B,) for a batch of B sequences, (B, H) for a batch with H heads. The tests compare your attention with PyTorch's `scaled_dot_product_attention` on one sequence, a batch and a batch of heads, check that changing the last positions changes nothing before them, and multiply the queries by 10,000 to make sure nothing overflows. Float32 inputs must give float32 outputs: divide by `math.sqrt(d)`, a Python float, because `np.sqrt(d)` is a float64 NumPy number, and NumPy 2 turns a float32 array divided by it into float64, which does twice the work.

<details><summary>Hint: the last two axes</summary>

`np.swapaxes(k, -1, -2)` transposes only the last two axes, whatever comes before them, so `q @ np.swapaxes(k, -1, -2)` works for every shape the tests use. `np.where(mask, scores, -np.inf)` broadcasts a (T, T) mask over the leading axes; the given `softmax` then gives those positions exactly 0.

</details>

### Step 2: heads and positions

Write `split_heads`, `merge_heads`, `multi_head_attention` and `sinusoidal_positions`:

```python
def multi_head_attention(x, w_qkv, w_out, n_heads, causal=True):
    """Multi-head self-attention over x, (..., T, C), with no biases.

    qkv = x @ w_qkv, (..., T, 3C); q, k and v are its first, second and third C columns. Split each
    into n_heads heads with split_heads, run attention on every head at once (with causal_mask(T)
    when causal), merge the heads back with merge_heads, and return that @ w_out, (..., T, C).
    """
    raise NotImplementedError("multi_head_attention: not written yet (Step 2)")
```

```bash
uv run pytest test_attention.py
```

The multi-head test loads your two weight matrices into PyTorch's `nn.MultiheadAttention` and compares the outputs, with and without the mask. `nn.MultiheadAttention`'s mask means the opposite of yours: True there marks a position that may *not* be attended to. `F.scaled_dot_product_attention`'s boolean mask, which you'll build in Step 3, means the same as yours.

<details><summary>Hint: splitting heads</summary>

Reshape (..., T, C) to (..., T, H, D), so each position's C numbers become H rows of D, then swap the T and H axes with `np.swapaxes(..., -3, -2)`. A reshape straight to (..., H, T, D) runs without error and mixes positions into heads.

</details>

### Step 3: the model

Write `CausalSelfAttention.forward`, `Block.forward` and `TinyGPT.forward` in `model.py`:

```python
    def forward(self, x, cache=None):
        """x is (B, T, C); returns (B, T, C).

        q, k, v = self.qkv(x) split into its three C-wide parts, each reshaped to heads: (B, n_head,
        T, C // n_head). Without a cache, run F.scaled_dot_product_attention with is_causal=True.
        With one (this layer's dict, as in KVCache.layers), put the cached keys and values in front
        of the new ones (torch.cat on the positions axis), store the result back in the dict, and
        let new token t, at position cache length + t, see every key up to and including its own: a
        boolean attn_mask of shape (T, past + T), made on x's device, True where it may look. Use
        dropout_p=self.dropout only in training. Merge the heads back to (B, T, C), then apply
        self.proj and self.drop.
        """
        raise NotImplementedError("forward: not written yet (Step 3)")
```

```bash
uv run pytest test_model.py test_generate.py::test_the_cache_holds_every_position
```

One test zeroes the output layers of both parts of a block and requires the block to return its input exactly: that holds for pre-norm with additions, and fails if the norm comes after the addition. Another feeds tokens through the cache one at a time, then several at once, and requires the same logits as one pass over all of them. Another checks where dropout runs: after the embeddings, inside attention and after each part, and nowhere in evaluation mode, with a cache or without.

<details><summary>Hint: the cache's mask</summary>

With `past` positions cached and T new ones, new token t sits at position past + t and may see keys 0 to past + t. `torch.ones(T, past + T, dtype=torch.bool, device=x.device).tril(diagonal=past)` is exactly that: `tril` keeps the lower-left triangle and clears the rest, and `diagonal=past` moves its edge `past` columns to the right, so row t is True through column past + t. Make it on `x`'s device: a mask on the CPU fails beside tensors on the Mac's GPU.

</details>

### Step 4: training

Write `get_batch`, `estimate_loss` and `train` in `train.py`:

```python
def get_batch(ids, block_size, batch_size, rng):
    """A batch of training windows: (x, y), two (batch_size, block_size) int64 tensors.

    ids is a 1-D array of token ids. Draw batch_size starts from rng.integers(0, len(ids) -
    block_size), so every window and its one-token shift fit; x is ids[s:s + block_size] for each
    start s, and y is ids[s + 1:s + block_size + 1]: at every position, the token that comes next.
    """
    raise NotImplementedError("get_batch: not written yet (Step 4)")
```

```bash
uv run pytest test_train.py
```

One test trains a 2-layer model on "the cat sat on the mat. " repeated, and needs its validation loss under 0.2 after 300 steps, with the rate set before every step and the gradients clipped. Another trains at a rate of 0 on one batch, so the weights stay put: the gradients the last step gets must be that batch's alone, and two runs with dropout must draw the same masks, the random choices of which numbers to drop.

On your Mac the experiments run on its GPU, but a new tensor, such as `get_batch`'s, starts on the CPU, and PyTorch refuses to compute with one of each. So `train` moves the model and every batch to its `device`, and `estimate_loss` and Step 5's `generate` put their tokens where the model is. The tests check that without a GPU, on PyTorch's *meta* device, whose tensors have a shape but no numbers.

### Step 5: generating

Write `generate`:

```python
def generate(model, prompt, max_new_tokens, temperature=1.0, top_k=0, top_p=1.0, seed=0, use_cache=True):
    """Extends prompt, a list of token ids, by max_new_tokens tokens; returns the whole list.

    Use evaluation mode, and put the model back in the mode it was in at the end. Draw with
    sampling.sample from one seeded_random(seed). Each step needs the logits of the last position,
    with the context cut to the last block_size tokens, in a tensor on the model's device,
    next(model.parameters()).device. Without the cache, run the model on that whole context every
    step. With it, run the model on the whole context once into a new KVCache, then on just the
    newest token, while the sequence still fits in block_size; once it doesn't, every step's context
    starts at a new place, so its positions all change, and each step must start a new cache from
    the cut context. Both ways choose exactly the same tokens.
    """
    raise NotImplementedError("generate: not written yet (Step 5)")
```

```bash
uv run pytest
```

All 22 tests pass. One generates 40 tokens with and without the cache, greedily and sampled, with both kinds of positions, and requires the same tokens: past the model's 24-token window too, where the cache must be rebuilt every step. Another checks that, with the cache, each step feeds the model one token, and that a prompt longer than the window is cut to its last 24. A third compares every sampling setting with a loop written by hand.

### Step 6: train on this book

```bash
uv run python experiments.py data
uv run python experiments.py all
```

`data` trains the BPE once (2 seconds in the sandbox) and saves its merges in `data/`. `all` runs every table in this chapter, about an hour in the sandbox, of which the character model takes 17; on your Mac the experiments pick MPS, and your times go in your notes. For a shorter first run, set `STEPS=1000` (as in `STEPS=1000 uv run python experiments.py chars`); `DEVICE=cpu` compares the CPU with MPS. If your Mac can't finish in an evening, run the same commands in a free Kaggle GPU notebook, as Hard problem 1 does. Choose the T4 if Kaggle offers a choice: PyTorch 2.16's Linux wheels are built for CUDA 13, which no longer supports older GPUs such as the P100. Losses are seeded but will differ a little from the chapter's, on other hardware and as the book grows.

## Break it

1. **Forget the scale.** In `attention`, leave out `/ math.sqrt(d)`. Two tests fail: `shape (5, 8), causal False`, against PyTorch's `scaled_dot_product_attention`, and `shape (7, 12), causal True`, against `nn.MultiheadAttention`. Unscaled scores grow with d, so the softmax is sharper than PyTorch's and the outputs differ. A model trained this way still learns, but its softmax *saturates* sooner: one weight gets nearly everything, and the gradients are near 0.
2. **Reshape straight to heads.** In `split_heads`, reshape (..., T, C) to (..., H, T, D) directly, without the swap. Two tests fail, the first with `head 2 of position 0 holds features 4 and 5`. The test's numbers are their own places in memory: for position 0 of the second sequence you got 36 and 37 where it expects 28 and 29, position 1's features instead of position 0's. A reshape keeps the numbers in memory order, so (T, C) read as (H, T, D) cuts across positions: head 2's "position 0" holds another position's features. Only the swap of the T and H axes keeps each position's numbers together.

   The picture draws it with the numbers 0 to 23, the test's first sequence.

   ![A straight reshape gives head 2 another position's numbers](../images/ch54-split-heads.png)

   The test's second sequence starts at 24, so its 28 and 29 are the picture's 4 and 5, and its 36 and 37 are the picture's 12 and 13.
3. **Normalize after the addition.** In `Block.forward`, write `x = self.ln1(x + self.attn(x, cache))` and the same for the MLP (the original transformer's "post-norm"). One test fails: `with both parts' output layers at 0, a pre-norm block returns its input unchanged: x + attn(ln1(x)), then + mlp(ln2(x)); no norm after the additions`. Post-norm trains, and was the original transformer's choice, but it normalizes the residual path itself, so deep stacks need a careful warmup to train stably (Xiong and others, [On Layer Normalization in the Transformer Architecture](https://arxiv.org/abs/2002.04745), 2020); pre-norm leaves a clean path from the output back to the embeddings.
4. **Restart the positions.** In `TinyGPT.forward`, always start the positions at 0, even with a cache. Three tests fail. One says `token 5 fed alone with the cache: its logits must equal the full pass's at position 5`. Another says `learned positions, {'temperature': 0}: the cache must not change a single token, even after the sequence passes the block size of 24`. The third says `learned, {'temperature': 0.8, 'top_k': 5, 'top_p': 0.9, 'seed': 3}, cache True: each step samples the last position's logits with sampling.sample and these settings, from one seeded_random(seed)`. With the cache, the new token is the only input, so starting at 0 gives it the first position's vector, whatever its real place.

## Check

**1. Why does attention divide the scores by sqrt(d)?**

<details><summary>Answer</summary>

A dot product of two vectors of d numbers, each with variance 1, has variance d, so the scores grow with d. Large scores push the softmax toward one weight of 1 and the rest 0, where its gradient is nearly 0 and the model stops learning which positions to attend to. Dividing by sqrt(d) brings the scores back to variance 1, whatever d is.

</details>

**2. What would go wrong if training left out the causal mask?**

<details><summary>Answer</summary>

Each position could attend to the token it's asked to predict, the next one, which sits in the same window. The model would learn to copy it, the training loss would fall almost to 0, and generation would fail, since the next token doesn't exist yet when generating. The mask makes training at every position at once the same task as generating one token at a time.

</details>

**3. Why does the lab's KV cache stop helping once a sequence passes 128 tokens?**

<details><summary>Answer</summary>

The model's positions are absolute: a token's key depends on its position in the window. Once the sequence is longer than the window, each step drops the oldest token, so every remaining token moves one position earlier, and every cached key is wrong. The cache must be rebuilt from the window every step, which is a full pass. Rotary positions fix only the position part: a token's keys in later blocks were computed while it could still see tokens that have since dropped out. So models that slide a window are trained with a banded mask, each token seeing only the last W tokens at every layer, and then a cache that drops its oldest entries matches training exactly.

</details>

**4. Four heads of 32 numbers cost the same as one head of 128. What do the four buy?**

<details><summary>Answer</summary>

Each head has its own softmax, so each can put its weight in a different place: one on the previous character, another on the start of the word, another on an opening bracket. A single head's softmax gives one weighted average per position, so attending strongly to two places at once blurs both.

</details>

**5. The character model's validation loss is lower than the BPE model's. Is it the better model?**

<details><summary>Answer</summary>

Not by that number: the losses are per token, and a BPE token is about 2.4 characters, so predicting one is a harder task than predicting one character. Divide each model's total loss on the validation text by the text's characters, as bits per character, and compare those: that's the same quantity for both. Here the BPE model wins, 1.89 against 2.05.

</details>

## Hard problems

**1. Kaggle: a bigger model, longer.** Train a model of 6 blocks, 192 numbers and 6 heads, with a context of 256 (2,742,720 weights with characters), for 20,000 steps on a Kaggle GPU notebook, and the same for as long as your Mac allows. Done when your write-up compares validation bits per character, time per step on each device, and a sample from each at temperature 0.8.

**2. Rotary positions.** Replace the learned position vectors with rotary positions: rotate each pair of a query's and a key's numbers by an angle of position × 10000 \*\* (-2i / D), inside attention, before the dot product. Here i counts the pairs from 0, and D is the size of a head. Done when your model trains to within 0.05 of the learned one's validation loss, and your test shows the score between two tokens depends only on their distance. Past the window, a cache that drops its oldest entries must give the same tokens as one pass over the whole sequence with a banded mask, each token seeing itself and the 127 before it at every layer.

<details><summary>Answer</summary>

Rotate a query at position m by angle mθ and a key at position n by nθ, and their dot product depends on the positions only through m - n, since turning both vectors by the same extra angle leaves their dot product unchanged. So a cached key's rotation stays correct when the window slides: rotate each key once, by its absolute position. That fixes positions, not context. With the full causal mask, a token's keys in the second block depended on tokens that have since dropped out, so a rolling cache and a fresh pass over the cut window disagree. With a banded mask, each token attends to the same keys in one pass over the whole sequence as it does token by token, so a cache that keeps each layer's last 128 keys and values reproduces that pass exactly. The keys still carry older tokens' influence through the earlier blocks, as in sliding-window attention.

</details>

**3. Attention's backward pass.** Write attention's backward pass in NumPy: given the gradient of the output, the gradients of q, k and v, through the softmax and the mask. Done when they match PyTorch's autograd to 1e-10 on a batch of heads, with the causal mask.

<details><summary>Answer</summary>

With S = q k^T / sqrt(d), P = softmax(S) (masked) and out = P v: dv = P^T dout and dP = dout v^T. Then dS = P × (dP - r), where r is each row's sum of dP × P (all products here elementwise), and dq = dS k / sqrt(d), dk = dS^T q / sqrt(d). The masked positions have P = 0, so they get no gradient on their own. The softmax's backward is the step to check numerically first, with Chapter 49's numeric gradient.

</details>

**4. Look inside.** For the trained character model, record each head's attention weights on a sentence from a held-out chapter, and print, for each head, which earlier position it attends to most for each character. Done when your write-up names at least two heads with a clear job, such as "the previous character" or "the last space", with the evidence.

**5. Speculative decoding.** Train a 1-block model as a fast *draft* model. To generate greedily with the 4-block model, let the draft propose 4 tokens. Have the big model score all 4 in one pass with its cache. Keep the proposed tokens up to the first one the big model would have chosen differently, and take the big model's own token there. Done when your output is token for token the big model's greedy output, and your write-up gives the speedup and the share of draft tokens kept.

<details><summary>Answer</summary>

The big model's pass over the 4 proposals checks them all at once, so every accepted token saves a full step. Greedy decoding makes acceptance simple: a proposal is kept when it equals the big model's argmax, its highest-scored token, at that position, so the output can't differ. When a proposal is rejected, the big model's cache must be cut back to the last accepted token. Sampled decoding needs the paper's acceptance rule, which keeps the big model's distribution exactly. Say the draft gave its token probability q, and the big model gives it p. Keep the token always if p is at least q, and otherwise with probability p / q. After a rejection, draw the token from the probabilities the big model has above the draft's, scaled to add up to 1.

</details>

## Write-up

In `notes/ch54.md`, write three things. First, attention in your own words, with the shapes of q, k, the scores and the output for one head of your model. Second, your experiment tables, with your Mac's times per step and your own samples, and one sentence under each table on what surprised you. Third, the KV cache's memory for a model you use at work or through an API, from its published configuration: layers, key-value heads, head size, bytes per number and context length.

## At work

Find an LLM feature in your product, or one your team calls through an API.

1. Find its context length in use, and what happens to the oldest tokens of a long conversation (cut, summarized, retrieved).
2. Find whether the prompt's fixed prefix (system message, instructions) is cached, and what that saves in time or cost.
3. Find what its latency is made of: time to the first token (prefill) and time per token after it (decode).

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find user data kept in prompts or caches longer than it should be, raise it through your team's usual channel, never in this repo.
