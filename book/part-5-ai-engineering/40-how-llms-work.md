# 40 · How LLMs work, for engineers: tokens, context windows and sampling

A large language model (LLM) is a function that reads a list of tokens, which are words and pieces of words, and returns, for every token it knows, a score for coming next; everything you'll build on one in Part V is engineering around that loop. You'll write a tokenizer, a sampler, a context budget and a cost meter, then measure three real models on your own laptop.

## You already know the other end

Every AI feature you've shipped in a browser sat on top of the pieces this chapter opens up:

| On the frontend | Inside the model |
| --- | --- |
| `text.length`, and `Intl.Segmenter` for what a user sees as one character | Tokens: the units a model reads and bills by, usually a word or a piece of one |
| A response streamed through a `ReadableStream`, chunk by chunk | An answer written one token at a time, each one fed back in to choose the next |
| The viewport: what's on screen at once | The context window: everything the model can read at once, the answer included |
| `Math.random()`, and a seeded generator in a test | Sampling: a random choice among likely tokens, repeatable with a seed |
| A bundle's size, and a smaller one after minifying | The size of a model's *weights*, the billions of numbers that training sets, and a smaller copy after *quantizing* them: storing each in about 4 bits instead of 16 |
| Time to first byte, then download time | Time to read the prompt, then time per token written |
| A price per API request | A price per million tokens, with output costing more than input |

## One loop: read, score, pick, repeat

A model never sees text. Its tokenizer turns the prompt into token ids: whole numbers, each standing for a piece of text in the model's vocabulary. The model reads them all and computes one score, a *logit*, for every token in its vocabulary: how well that token would fit next. A sampler turns the scores into one choice. That token is added to the end of the input, and the model runs again. It stops at a special end token, or at a limit you set.

![Each new token runs the model again](../images/ch40-loop.png)

The loop has two phases, and they run at very different speeds:

- **Prefill** reads the whole prompt in one pass. All of its tokens are known from the start, so none has to wait for another to be written, and a processor works on many at once. Take Gemma 4 E2B, the small Google model that Part V's labs use. *Ollama*, a program that downloads models and runs them on your own machine, ran it on this book's 4-core cloud machine, with no GPU. It read a 6,852-token prompt in 20.3 seconds: about 337 tokens a second. (A GPU is the graphics chip that runs most large models, because it does thousands of sums at once.)
- **Decode** writes one token per pass, because each token depends on the one before. Every pass reads all of the model's weights from memory, gigabytes of them, and does only a little arithmetic with each. So *memory bandwidth*, how many bytes a second the processor can read from memory, sets the speed, not arithmetic. Prefill reads the weights too, but one reading serves many tokens. The same machine wrote about 8 tokens a second.

Two numbers describe a model's speed, the same two a page's network waterfall shows: time to first token (loading the model, then prefill) and tokens per second after it. A long prompt hurts the first; a long answer hurts the second.

Move **Prompt** and only the grey part grows; move **Answer** and only the blue part does. Three hundred written tokens take over six times as long as two thousand read ones. The times are worked out from the two speeds above, so they're approximate.

![One pass reads the prompt; then every token of the answer is a pass](../images/ch40-read-write.png)

*[Click here to play with this interaction](../assets/ch40-read-write/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#6fbb8937-cf1b).*

So that the model doesn't redo the whole prompt for each new token, it keeps the intermediate results of every token it has read so far: the *KV cache*. It's memoization, as with `useMemo`. K and V stand for key and value, two short lists of numbers that each token leaves in every layer for later tokens to look up; Chapter 48 explains both. The cache grows with every token in the window, so a long context costs memory as well as time. Chapter 48 works out how many people's caches fit on one GPU.

## Tokens

A model needs a fixed vocabulary: its last layer has one output per token, and its first turns each token id into a list of numbers. Three ways to cut text into units, with "unhappiness, 1234":

|  | By character (or byte) | By word | By subword (BPE) |
| --- | --- | --- | --- |
| Example | `u` `n` `h` `a` `p` ...: 17 units, the space included | `unhappiness` `,` `1234`: one unit each | `un` `happiness` `,` `  123 ` `4`: common pieces whole, rare ones in parts, the space going with the digits after it |
| Pros | A tiny vocabulary, and every text works | Few units per text | Few units per text, and any text still works |
| Cons | Long sequences: every token costs a pass, and the window fills fast | Millions of words, and a new word or a typo has no token | The split depends on the training text, so it differs between models |

Almost every model now uses the third way. *Byte-pair encoding* (BPE) starts from bytes and learns *merges* from a large text: count every pair of adjacent tokens, merge the most frequent pair into a new token, and repeat until the vocabulary is the size you want. Because it starts from UTF-8 bytes, any text at all can be encoded: a word it never saw falls back to smaller pieces, down to single bytes. Before counting, the text is cut into pieces, a word with its leading space, a run of digits or of punctuation, so that no token ever spans two words.

Encoding a new text replays the merges in the order they were learned. That order matters: in "abc", if `b`+`c` was learned before `a`+`b`, the result is `a` and `bc`, not `ab` and `c`. Decoding is simpler: each token stands for some bytes, and the bytes join back into the text.

Six words are enough to watch it learn. Press **Back** and **Next merge**, and watch the counts: each merge changes which pair is the most frequent. Under the six words, the same merges cut a word that wasn't among them.

![Common pieces become one token, one merge at a time](../images/ch40-merges.png)

*[Click here to play with this interaction](../assets/ch40-merges/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#6fbb8937-cf1b).*

Vocabularies differ a lot, so token counts don't transfer between model families:

| Tokenizer | Vocabulary | Notes |
| --- | --- | --- |
| GPT-2 (2019) | 50,257 | The first byte-level BPE in wide use |
| Qwen3 | 151,936 in its configuration | Alibaba's family of models, with its own BPE |
| Gemma 4 | about 262,000 | Shared by every Gemma 4 size; starts from characters, and uses bytes only for the ones it doesn't know; many languages get whole-word tokens |
| Your lab's BPE, trained on this book | 1,024 | English prose from one book |

A bigger vocabulary means fewer tokens per text, so a cheaper and faster answer, but a bigger table of token vectors inside the model. The lab's experiments count the same texts with each tokenizer. On this book's cloud machine, Gemma 4 needed 8 tokens for a short Hindi sentence that your 1,024-token BPE, trained only on English, needed 79 for: one per byte. Gemma also gives every digit its own token, so "1234567890" is 10 tokens. That's why a long number costs more than it looks. Tokenizers that cut numbers into chunks of uneven length make arithmetic harder for a model; one token a digit, as Gemma does, is one way around that. Cut into threes from the left, 1234 is `123` `4` and 234 is `234`, so the digits you'd add to each other sit in different places. A [2024 study](https://arxiv.org/abs/2402.14903) found that GPT-3.5 and GPT-4 did arithmetic much better when commas made them cut from the right: `1,234`.

Two practical rules follow. Count tokens with the tokenizer of the model you call: Gemini's API has a `countTokens` method, and Ollama returns `prompt_eval_count` with each answer. (That's the whole prompt; `prompt_eval_cached_count` says how much of it Ollama still had from an earlier call.) A guess of four characters a token is only a rough average for English. And a model can stop in the middle of a character, since a token can hold part of an emoji's four bytes, so a stream of tokens must be decoded with care: Chapter 41 meets this.

## Inside the model, briefly

You don't need the mathematics to build on a model, but a rough picture explains its costs:

1. **Embeddings.** Each token id picks a row from a table: a list of numbers, a vector, that stands for the token. Qwen3 4B's vectors hold 2,560 numbers each.
2. **Layers.** Dozens of layers each update every token's vector. In *attention*, each token looks back at the tokens before it and mixes in what's relevant: in "the river bank", `bank` takes meaning from `river`. Then a small *neural network*, a few rounds of multiplying by learned numbers and adding up, works on each token alone. Chapter 54 builds attention, and Chapter 52 a network.
3. **Logits.** The last token's vector is compared with every token in the vocabulary, giving one score each. Each token in the vocabulary has a vector of its own here. The two lists are multiplied number by number and the products added up: the better the lists match, the higher the score.

The numbers in those tables and layers are the *parameters*, another word for the weights: about 2 billion in a small model, hundreds of billions in a large one. Training sets them by showing the model trillions of tokens of text. After each guess, it nudges the numbers a little, so that the token that really came next would score higher the next time. (Chapter 49 shows how it knows which way to nudge.) A second round of training on conversations teaches it to answer questions. Each conversation is laid out with a *chat template*: special tokens that mark where the *system message* (the app's own instructions to the model), each user turn and each answer start. That's why "hello" costs Gemma 4 two tokens sent raw (one start token, one word), and ten sent as a chat message.

Gemma 4's small models count parameters in a new way. E2B means 2.3 billion *effective* parameters: with its *per-layer embeddings*, tables each layer looks up rather than computes with, it holds 5.1 billion. The lookups are cheap, so it runs about as fast as a 2-billion-parameter model while storing more.

Some models can *think*: they were trained to write their reasoning before the answer, in tokens you can show or hide. Asked a classic trick question about a bat and a ball, Gemma 4 E2B answered in 5 tokens with thinking off and 324 with it on, taking 29 seconds instead of 6.5 on the cloud machine. Both answers were right; thinking pays off on harder problems, and every thinking token is time and money. Some models can't stop: Qwen3 4B, as Ollama ships it, thinks by default, and with thinking turned off it wrote its reasoning into the answer itself, 459 tokens of it.

## The context window

The context window is the most tokens a model can read at once: the system message, the conversation, any documents, and the answer it's writing. Gemma 4 E2B and E4B allow 128K tokens, Qwen3 4B 256K by Ollama's listing, and EmbeddingGemma, Chapter 42's model, 2K.

The window you get is smaller than the model's limit unless you ask. Ollama loads 4,096 tokens by default on a machine with under 24 GiB of GPU memory, which includes a 16 GB Mac, because the KV cache for 128K tokens takes gigabytes. On the cloud machine, Ollama 0.40 refused a 6,852-token prompt outright: `400 the prompt is longer than the context length currently available to the model`. With `num_ctx: 8192` in the options, Ollama's setting for the window's size, the same prompt was answered. The same Ollama treated Qwen3 4B differently: it cut the prompt to 2,050 tokens, the first 4 and the last 2,046, which left about half the window for the answer, logged a warning on the server, and answered without the fact at the start. So check what your server does with a prompt that's too long, and check the token count it reports.

A long window is expensive even when it fits. Every request pays for every token in it, prefill takes longer, and the KV cache takes memory. So applications keep the window small on purpose. Four ways to handle a conversation that outgrows it:

**Drop the oldest messages,** the lab's choice. Example: keep the system message and the question, then as many recent turns as fit.

- Pros: simple, cheap, and the newest context, usually the most relevant, stays.
- Cons: the model forgets what was said early on, such as the user's name.

**Summarize the older turns.** Example: when the history passes 3,000 tokens, ask the model to summarize the oldest half into 200.

- Pros: the gist survives.
- Cons: an extra model call, and details the summary left out are gone.

**Retrieve only what's relevant,** Chapter 43's subject. Example: store every turn and document as searchable chunks, and send the five that best match the question.

- Pros: unlimited history, and small prompts.
- Cons: a search system to build, and a fact the search misses is invisible to the model.

**Use a model with a longer window.**

- Pros: no engineering.
- Cons: cost and latency grow with every token, and models use facts in the middle of a long prompt less well than those near its start or end, as the paper [Lost in the Middle](https://arxiv.org/abs/2307.03172) measured.

## Sampling: choosing the next token

The model's scores become probabilities through *softmax*: raise e to each score, and divide each by the total. At temperature 1, a score 1 higher means a token is about 2.7 times as likely. Here e is a fixed number, about 2.718, and e to any power is above 0, so even a token with a negative score gets some chance.

Say three tokens score 2, 1 and 0. Raising e to each gives 7.39, 2.72 and 1, which add up to 11.11, so the probabilities are about 67%, 24% and 9%. A *temperature* divides the scores first. At 0.5 they become 4, 2 and 0, and the probabilities 87%, 12% and 2%: sharper. At 2 they become 1, 0.5 and 0, and the probabilities 51%, 31% and 19%: flatter.

Then a *sampler* chooses. Picture the probabilities laid end to end on a line from 0 to 1. A random number between 0 and 1 lands on one of them, and a longer stretch is hit more often. The common settings:

| Setting | What it does | Example | Pros | Cons |
| --- | --- | --- | --- | --- |
| Greedy (temperature 0) | Always the most likely token | Extraction, classification, a yes or no | Repeatable, focused | Repetitive in long text; one early wrong token can't be avoided |
| Temperature | Divides every score before softmax: below 1 sharpens, above 1 flattens | 0.2 for code, 1.0 for brainstorming | One knob for how adventurous | High values pick nonsense from the *long tail*: the thousands of tokens that each have a tiny chance |
| Top-k | Keeps only the k most likely tokens | k = 64, Gemma 4's recommended setting | Cuts the long tail | A fixed k is too many when one token is certain, too few when many fit |
| Top-p (nucleus) | Keeps the smallest set of likeliest tokens whose probabilities add up to p | p = 0.95 | Adapts: one token when the model is sure, many when it isn't | Needs a sort of the vocabulary every step |
| Seed | Fixes the random draws | `seed: 42` | The same prompt and settings repeat their answer | Only on the same software and hardware |

Try them on a real model's scores. On December 25, 2026, Gemma 4 E2B was sent the start of two sentences, raw, and the picture shows the ten tokens it found likeliest to come next. **Top-k** goes no higher than 10 here, so it always cuts every other token first. **Top-p** then adds up shares of what's left, in the column on the right, and stops at the first total that reaches its setting. Switch from **Saw a ...** to **A cup of ...**: the same **Top-p** keeps seven tokens where many fit, and two where the choice is clear. Then set **Top-p** to 1.00 and **Top-k** to 3, and three stay in both.

![Top-k and top-p cut the list; temperature reshapes what's left](../images/ch40-sampling-knobs.png)

*[Click here to play with this interaction](../assets/ch40-sampling-knobs/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#6fbb8937-cf1b).*

An *engine* is the program that loads a model's weights and does its arithmetic. Engines apply these settings in different orders, and the order changes the result. llama.cpp, the engine Ollama runs this chapter's models on, applies top-k and top-p first and temperature last, so temperature reshapes only the tokens that survived. The transformers library of Hugging Face, a site where people publish models, applies temperature first, so a high temperature lets more tokens into the top-p set. The lab follows llama.cpp, and Ollama's server log confirms the order, printing each request's chain as `top-k -> ?typical -> top-p -> ?min-p -> ?xtc -> temp-ext`. A question mark means that a step is switched off (these three are other ways to cut the list), and `temp-ext` is temperature.

Gemma 4's *model card*, the page where its makers describe it and how to use it, recommends temperature 1.0 with top-p 0.95 and top-k 64. For answers that must be the same each time, such as sorting messages into fixed groups, or grading another model's answers (Chapter 44), use temperature 0. Even then, a hosted model can vary slightly, because the order of floating-point additions changes with how requests are batched together on the server. The order matters in any language. In your browser's console, `(0.1 + 0.2) + 0.3` is 0.6000000000000001, and `0.1 + (0.2 + 0.3)` is 0.6.

Hosted models are taking these settings away. Gemini's documentation says that Gemini 3.5 Flash, 3.5 Flash-Lite and later Flash models, and all Gemini 4 models, ignore `temperature`, `top_p` and `top_k`: a value in range is accepted with a 200 and no warning, and has no effect. So with those models, a setting you send isn't proof of how the answer was sampled, and repeatable answers need other means, such as Chapter 44's checks on many answers.

Ollama can also return each token's *log probability*: the natural logarithm of the probability the model gave it, and the runners-up. A number's *natural logarithm* is the power you raise e to, to get that number: `Math.log` in JavaScript, and `Math.exp` goes back. For a probability of 100% it's 0, and smaller ones are further below that: 99% is -0.01, 30% is -1.2, and 1% is -4.6. A token chosen at 99% is the model being sure; one at 30%, with close rivals, is a guess. The lab's experiments print the first token's top five candidates.

## Size, memory and speed

A model's memory is mostly its weights: parameters times bytes per parameter. Models are usually released with 16 bits, 2 bytes, per weight, so a 4-billion-parameter model is 8 GB. *Quantization* stores each weight in fewer bits, as image compression stores fewer colors: Ollama's default for these models, `Q4_K_M`, uses about 4.5 to 5 bits per weight, with a small loss in quality. Four bits can only say one of 16 values. So the weights are cut into groups of 32, each group keeps a starting point and a step size, and each weight is stored as the nearest of 16 steps. Those extra numbers take the other half bit, and the `M`, for medium, means that some of the weights keep 6 bits. On top of the weights come the KV cache, which grows with the window, and *working buffers*, room for the numbers of the pass in progress.

Ollama's listing gives the sizes that matter on a 16 GB laptop:

| Model | Download | Window | Input |
| --- | --- | --- | --- |
| `gemma4:e2b-it-q4_K_M`, the main model | 4.6 GB | 128K | Text, images |
| `gemma4:e4b-it-q4_K_M`, for comparison | 6.6 GB | 128K | Text, images |
| `qwen3:4b`, for comparison | 2.5 GB | 256K | Text |
| `embeddinggemma`, Chapter 42 | 622 MB | 2K | Text |

The sizes are for GGUF files, the one-file format llama.cpp loads (weights and settings together), here with weights at 4 bits, which is why the book names Gemma 4 by its full tags. In `e2b-it-q4_K_M`, `it` means instruction-tuned, the second round of training on conversations, and the rest is the size and the quantization. On Apple silicon, Ollama 0.40 serves the short names, `gemma4:e2b` and `gemma4:e4b`, from another engine, built on MLX, Apple's machine learning library for its own chips. Their downloads are 7.5 and 9.5 GB, and its sampler applies temperature before top-p. The full tags get the same files on every machine: the ones this chapter measured. A loaded model needs more memory than its download, for the KV cache and working buffers: the lab's experiments measure it.

Decode reads every weight once per token, so a rough ceiling on writing speed is memory bandwidth divided by the bytes read per token. An M1's memory moves about 68 GB a second. E2B's layers hold roughly 1.5 GB at 4 bits, so at one token a pass it can't write much more than about 45 tokens a second: 68 divided by 1.5. (Most of the rest of its 4.6 GB is the per-layer tables, which it only looks up.) One thing can beat that ceiling. Ollama 0.40's E2B and E4B come with a small *draft* model, which guesses up to three tokens ahead for the big one to check in one pass; Chapter 48 explains why that's faster. Even so, real speeds are lower: roughly 15 to 25 tokens a second for E2B, 12 to 20 for Qwen3 4B and 10 to 18 for E4B, all approximate. Published figures for the M1 disagree widely, which is why you'll measure your own. Reading a prompt is faster per token but adds up: roughly 5 to 20 seconds for 2,000 tokens, so a question with retrieved documents takes 15 to 40 seconds to answer on a laptop.

A laptop with no fan slows down when it's hot or saving power. Run one model at a time, plugged in, with Low Power Mode off and other apps closed, and keep each run short. Measured on an M1 MacBook Air on battery in Low Power Mode, a 3-minute CPU load slowed by 19%.

## Images as input

A model that takes images turns each one into tokens too: a *vision encoder*, a small model of its own, cuts the image into small squares called patches and turns them into vectors, which join the text's tokens in the window. Gemma 4 lets you choose how many tokens an image gets, from 70 to 1,120: few for a caption, many for reading the text in a scanned page. In the lab's experiment, one diagram added about 266 tokens to the prompt, and the model described it correctly. Gemma 4's model card also lists audio for E2B and E4B; Ollama's listing shows text and images only.

## What it costs

Hosted models charge per million tokens, and output costs more than input, often four to six times, because writing runs one token per pass. Thinking tokens are billed as output. On December 19, 2026, Gemini's paid prices included:

| Model | Input, per million tokens | Output, per million tokens |
| --- | --- | --- |
| `gemini-2.5-flash-lite` | $0.10 | $0.40 |
| `gemini-3.1-flash-lite` | $0.25 | $1.50 |
| `gemini-3.8-flash` | $0.75 ($1.50 from January 1, 2027) | $3.75 ($7.50 from January 1, 2027) |

Models retire too, so check the provider's list before you build on one. On December 26, 2026, [Google's list](https://aistudio.google.com/docs/deprecations) gave `gemini-3.1-flash-lite` a shutdown date of May 7, 2027, and named `gemini-3.5-flash-lite` ($0.30 in, $2.50 out) as its replacement.

A question answered from documents might send 2,000 tokens and get 300 back. With `gemini-2.5-flash-lite` that's 2,000 × $0.10 / 1,000,000 + 300 × $0.40 / 1,000,000 = $0.00032; a million such answers cost $320. With Gemini 3.8 Flash they cost $2,625 at December 2026's price, and $5,250 from January 1, 2027. Cached input, a long *prefix* (the start of a prompt) that the provider has kept from an earlier call, is billed at a lower price, which is why the lab's `costMicros` takes it apart.

Like Chapter 34's ledger, the lab keeps money in whole units: micro-dollars, millionths of a dollar. A cost is the price per million tokens times the token count, divided by a million and rounded up once at the end, so a bill is never undercounted.

Local models have no bill, but cost time and the laptop's attention, and they're much smaller than the hosted ones. Gemini's free tier costs nothing, and in return Google may use your prompts to improve its products, with people reading some of them. So in Part V, only public text, such as this book, goes to Gemini's free tier.

## Gemini Nano in Chrome, optionally

Chrome can download a small model, Gemini Nano, and offers a Prompt API to call it from a page or an extension. A page creates a session and prompts it:

```js
const session = await LanguageModel.create();
console.log(await session.prompt('Name one color. Answer with one word.'));
console.log(`${session.contextUsage}/${session.contextWindow} tokens used`);
```

It's on the web from Chrome 148, needs 22 GB of free disk, and either a GPU with more than 4 GB of memory or 16 GB of RAM with 4 cores. On the web, its sampling settings are presets; numbers for temperature and top-k need an origin trial. It runs on the user's device, so it's free and private, but it can't be the lab's model: it only runs in a browser, makes no embeddings of whole texts, which Chapter 42 needs, and returns no log probabilities. Try it in Step 6 if your Chrome offers it, and compare its answers with Gemma's. Chapter 47 returns to it, for a feature that runs on the device first.

## What the lab builds

The lab is in `labs/ch40-llm/`, in Node with no dependencies. You write a byte-level BPE tokenizer (`train` and `encode`), a sampler (`softmax`, `topK`, `topP` and `sample`), `fitToBudget`, which keeps a conversation inside a window, `costMicros`, and `speedOf`, which reads Ollama's timings. Then `experiments.mjs`, complete, runs Gemma 4 E2B, Qwen3 4B and Gemma 4 E4B one at a time through Ollama, and prints tables of tokens, speed, thinking, sampling, an image and an overlong prompt, for your write-up.

## Read alongside

**Core, this week:**

- **AlgoMaster** AI Engineering: [What are Large Language Models (LLMs)?](https://algomaster.io/learn/ai-engineering/what-are-llms), [Tokenization](https://algomaster.io/learn/ai-engineering/tokenization), [How LLMs Generate Text](https://algomaster.io/learn/ai-engineering/how-llms-generate-text), [Understanding LLM Parameters](https://algomaster.io/learn/ai-engineering/understanding-llm-parameters) and [Understanding AI Application Costs](https://algomaster.io/learn/ai-engineering/understanding-ai-application-costs).
- **Stanford CS329Z**, Part V's companion: lecture 2, "LLMs for Builders", [slides](https://web.stanford.edu/class/cs329z/slides/lecture02.pdf), on decoding, attention, context length and training. Its video is linked from [the course page](https://cs329z.stanford.edu/).
- **Free:** Andrej Karpathy's [Let's build the GPT Tokenizer](https://www.youtube.com/watch?v=zduSFxRajkE), which builds BPE as the lab does. 3Blue1Brown's [Transformers, the tech behind LLMs](https://www.youtube.com/watch?v=wjZofJX0v4M) and [Attention in transformers, step-by-step](https://www.youtube.com/watch?v=eMlx5fFNoYc). Ollama's [Context length](https://docs.ollama.com/context-length), and Gemini's [Understand and count tokens](https://aistudio.google.com/docs/tokens).

**Go deeper:**

- **AlgoMaster** AI Engineering: [Transformer Architecture (Simplified)](https://algomaster.io/learn/ai-engineering/transformer-architecture), [The LLM Training Pipeline](https://algomaster.io/learn/ai-engineering/llm-training-pipeline), [Self-Hosting Models](https://algomaster.io/learn/ai-engineering/self-hosting-models) and [Vision Models and Image Understanding](https://algomaster.io/learn/ai-engineering/vision-models-and-image-understanding).
- **Free:** Karpathy's [Deep Dive into LLMs like ChatGPT](https://www.youtube.com/watch?v=7xTGNNLPyMI) and his [minbpe](https://github.com/karpathy/minbpe) code. Hugging Face's [Byte-Pair Encoding tokenization](https://huggingface.co/learn/llm-course/chapter6/5). Jay Alammar's [The Illustrated Transformer](https://jalammar.github.io/illustrated-transformer/). Google's Machine Learning Crash Course: [Introduction to Large Language Models](https://developers.google.com/machine-learning/crash-course/llm). The [Gemma 4 model card](https://gemma.ai/models/gemma-4/model-card/), Gemini's [pricing](https://aistudio.google.com/docs/pricing) and [text generation](https://aistudio.google.com/docs/text-generation) pages, and Chrome's [Prompt API](https://developer.chrome.com/docs/ai/prompt-api).
- **Kaggle:** the [5-Day Gen AI Intensive Course with Google](https://www.kaggle.com/learn-guide/5-day-genai), a free course from Google on generative AI.
- **Papers:** [Neural Machine Translation of Rare Words with Subword Units](https://arxiv.org/abs/1508.07909), which brought BPE to neural machine translation; [Attention Is All You Need](https://arxiv.org/abs/1706.03762), the transformer; and [The Curious Case of Neural Text Degeneration](https://arxiv.org/abs/1904.09751), which introduced top-p sampling.

## Lab

The lab is a Node lab with no dependencies, in `labs/ch40-llm/`. Its tests need nothing else; its experiments need Ollama, which you install in Step 5:

```bash
cd labs/ch40-llm
node --test
```

The starter has these files:

- `bpe.mjs`: `train` and `encode`, which you write; `splitWords`, `vocabulary`, `decode` and `tokenText`, complete
- `sampling.mjs`: `softmax`, `topK`, `topP` and `sample`, which you write; `argmax` and `seededRandom`, complete
- `budget.mjs`: `fitToBudget`, which you write
- `cost.mjs`: `costMicros`, which you write; `dollars`, complete
- `speed.mjs`: `speedOf`, which you write
- `ollama.mjs` and `experiments.mjs`: complete
- five test files: 23 tests in all

All 23 tests fail at the start.

### Step 1: learn the merges

Write `train` in `bpe.mjs`:

```js
// Learns up to vocabSize - 256 merges from text. Each round counts every adjacent pair of tokens
// inside each word (a word seen 50 times counts 50 times), merges the most frequent pair, and
// replaces it everywhere. Ties go to the pair with the smaller left id, then the smaller right id.
// Training stops early when no pair occurs at least twice. Returns the merges, in order. Throws a
// RangeError for a vocabSize below 256, which has no room for the bytes.
export function train(text, { vocabSize }) {
  throw new Error('train: not written yet (Step 1)');
}
```

Count the words first: a word that appears 50 times is one entry with a count of 50, not 50 copies. Then, each round, count every adjacent pair inside every word, weighted by the word's count, pick the best, and replace it everywhere with `mergePair`, the complete helper below `train`.

```bash
node --test --test-name-pattern='^train' bpe.test.mjs
```

<details><summary>Hint 1: the data</summary>

`splitWords(text)` gives the pieces. Keep a `Map` from piece to count, then turn it into `[{ ids: [...new TextEncoder().encode(piece)], count }]`. Each round, a `Map` from a pair to its count works; a key such as `left * 1_000_003 + right` is faster than a string. Every id is far below 1,000,003, so no two pairs get the same key. Stop when the best pair's count is below 2.

</details>

<details><summary>Hint 2: ties</summary>

Compare by count, then by the left id, then by the right id. In the first test, round 2 has `a`+`b` and `aa`+`a` tied at 3: `a` is 97 and `aa` is 256, so `a`+`b` wins.

</details>

### Step 2: encode and decode

Write `encode`:

```js
// Encodes text as token ids. Within each piece from splitWords, it starts from the bytes and applies
// merges in the order they were learned: at each step, of the adjacent pairs that have a merge, the
// one learned first (the lowest rank) is merged, everywhere in the piece, until none is left.
export function encode(text, merges) {
  throw new Error('encode: not written yet (Step 2)');
}
```

```bash
node --test bpe.test.mjs
```

All five pass. The last test trains on a short English text, then round-trips Hindi, Chinese, emoji, tabs and new lines through `encode` and the complete `decode`: they all survive, because every byte is a token.

<details><summary>Hint 1: the lowest rank</summary>

Make a `Map` from each pair to its index in `merges`, its rank. For each piece, start from its bytes; find the adjacent pair with the lowest rank; if there is none, the piece is done; otherwise `mergePair` it with the token `256 + rank`, and look again. Add a finished piece's ids to the result with a loop: `push(...ids)` passes each one as an argument, and a very long piece has more of them than a call can take.

</details>

### Step 3: sample

Write `softmax`, `topK`, `topP` and `sample` in `sampling.mjs`:

```js
// Picks a token index from logits. Temperature 0 means greedy: the argmax, and no draw. Otherwise:
// top-k, then top-p, then softmax at the temperature, then one draw from random(), a number in [0, 1):
// walk the tokens in index order, adding up probabilities, and take the first token whose running
// total passes the draw. Rounding can leave the whole total a hair below the draw: then take the last
// token that was kept.
export function sample(logits, { temperature = 1, topK: k = 0, topP: p = 1, random = Math.random } = {}) {
  throw new Error('sample: not written yet (Step 3)');
}
```

```bash
node --test sampling.test.mjs
```

One test draws 20,000 times from a seeded random source, and checks that each token comes up about as often as its probability says. Another checks the order: top-p must cut before temperature flattens.

<details><summary>Hint 1: softmax without overflow</summary>

`Math.exp(1000)` is `Infinity`, and `Infinity / Infinity` is `NaN`. Subtract the largest logit from each before dividing by the temperature: every exponent is then at most 0, and the result is the same, because the common factor cancels in the division.

</details>

<details><summary>Hint 2: top-p</summary>

Take softmax at temperature 1, sort the indexes by probability, highest first (ties by index), and keep adding until the total reaches `p`. Set every other logit to `-Infinity`, which softmax turns into probability 0.

</details>

### Step 4: the budget and the bill

Write `fitToBudget` in `budget.mjs` and `costMicros` in `cost.mjs`:

```js
// Keeps a conversation within a model's window. messages is [{ role, content }], oldest first, with
// roles 'system', 'user' and 'assistant'; the last message is the question being asked now. count(text)
// returns a text's tokens, and each message costs perMessage more, for the chat template's markers
// around it. reserve is the room kept for the answer.
//
// Every system message is kept, and so is the last message. Then the newest earlier messages are kept,
// newest first, while they fit, and the oldest are dropped, whole: a message that doesn't fit stops
// the search, so nothing older than it is kept. The kept history must start with a user message, as
// chat templates expect, so a leading assistant message is dropped too. Returns { messages (in their
// original order), dropped (how many), tokens (the kept messages' total) }. Throws a RangeError if the
// system messages and the last message alone don't fit.
export function fitToBudget(messages, { contextTokens, reserve = 0, count, perMessage = 4 }) {
  throw new Error('fitToBudget: not written yet (Step 4)');
}
```

```js
// The cost of one call, in whole micro-dollars, rounded up. usage is { inputTokens, cachedInputTokens,
// outputTokens, thinkingTokens }: inputTokens counts every input token, cached ones included, and
// cachedInputTokens says how many of them the provider had cached. price is { input, cachedInput,
// output }, each in micro-dollars per million tokens (Gemini 2.5 Flash-Lite's $0.10 per million input
// tokens is 100,000); cachedInput defaults to input. Rounds once, at the end, and up, so a bill is
// never undercounted. Throws a RangeError for a count that isn't a whole number of 0 or more, or for
// more cached tokens than input tokens.
export function costMicros(usage, price) {
  throw new Error('costMicros: not written yet (Step 4)');
}
```

```bash
node --test budget.test.mjs cost.test.mjs
```

<details><summary>Hint 1: walking back from the question</summary>

Start the total with the last message and every system message. Then walk the other messages from newest to oldest, adding each while the total stays within `contextTokens - reserve`, and stop at the first that doesn't fit. Drop assistant messages from the front of what you kept until it starts with a user message, subtracting their cost.

</details>

<details><summary>Hint 2: rounding once</summary>

Add up tokens times price per million for each kind (input that wasn't cached, cached input, output plus thinking), then divide the total by 1,000,000 and round up with `Math.ceil`. All the products stay below 2^53, so plain numbers are exact.

</details>

### Step 5: read Ollama's timings, then install Ollama

Write `speedOf` in `speed.mjs`:

```js
// From one /api/generate or /api/chat response. Ollama gives durations in nanoseconds:
// load_duration, prompt_eval_duration, eval_duration and total_duration, with prompt_eval_count and
// eval_count tokens. prompt_eval_count is the whole prompt, and prompt_eval_cached_count is the part
// Ollama still had from an earlier call, but prompt_eval_duration covers reading only the rest: leave
// the cached tokens out of the reading speed. Returns { promptTokens, promptPerSecond, outputTokens,
// outputPerSecond, loadSeconds, totalSeconds }. promptTokens is the whole prompt. A speed is null when
// its duration is 0 or missing, and a count that's missing is 0.
export function speedOf(r) {
  throw new Error('speedOf: not written yet (Step 5)');
}
```

```bash
node --test
```

All 23 pass. Now install Ollama, start it, and download the three models: about 14 GB, so leave it running.

```bash
brew install ollama
brew services start ollama
ollama pull gemma4:e2b-it-q4_K_M
ollama pull qwen3:4b
ollama pull gemma4:e4b-it-q4_K_M
```

Ollama 0.40 needs macOS 14 or later. Ask it something, to check:

```bash
ollama run gemma4:e2b-it-q4_K_M "Explain a cache in one sentence."
```

### Step 6: run the experiments

Quit other apps, plug in, and turn Low Power Mode off. Then run the experiments on the main model first:

```bash
node experiments.mjs > results-e2b.md
```

It trains your tokenizer on this book's text, then prints six tables: tokens per text, speed and memory, thinking on and off, sampling, an image as input, and a prompt longer than the window. Then the other two, one at a time. Close Chrome before E4B, which took about 9 GB of memory once loaded on the cloud machine:

```bash
MODELS=qwen3:4b node experiments.mjs > results-qwen.md
MODELS=gemma4:e4b-it-q4_K_M node experiments.mjs > results-e4b.md
```

Each model is unloaded when its runs are done. If an experiment fails, the terminal says why, and the others still run and print their tables. Look at what the tables show:

- **Tokens.** Which texts cost each tokenizer the most? Your BPE, trained on English, spends a token per byte on Hindi; Gemma doesn't.
- **Speed.** Read speed against write speed, and how each model's write speed compares with the bandwidth ceiling from the lesson.
- **Thinking.** How many tokens the reasoning took, and the seconds they cost.
- **Sampling.** Temperature 0 twice: the same answer. The same seed twice at temperature 1.5: the same answer too. The first token's top five candidates show how sure the model was.
- **The window.** With the default window, Gemma refuses the long prompt with a 400, while Qwen3's is cut to fit, and its answer misses the fact. With `num_ctx: 8192`, both read it whole.
- **Memory.** The last column is the size Ollama reports. It can leave out weights read straight from disk: on the cloud machine it said 0.5 GB for E2B. Activity Monitor's Memory column for `ollama` is a second opinion.

If your Chrome offers the Prompt API, paste the snippet from the lesson into the console of any page and compare Gemini Nano's answer with Gemma's.

## Break it

1. **Let softmax overflow.** In `softmax`, don't subtract the largest logit. The softmax test fails with `huge logits must not overflow to NaN: subtract the largest first: [NaN,NaN] should be [0.2689,0.7311]`. The top-p test fails too, because `topP` calls `softmax`.
2. **Apply temperature first.** In `sample`, apply softmax at the temperature before top-p, as Hugging Face's order does. The order test fails with `token 2 was cut by top-p before temperature flattened the rest`, with `2 !== 1`.
3. **Merge left to right.** In `encode`, merge the first pair that has a merge rather than the one learned first. The order test fails with `merge the pair learned first, wherever it is in the piece`: `abc` became `ab` and `c`, `[257, 99]` instead of `[97, 256]`.
4. **Overfill the window.** Run `node experiments.mjs context`. The prompt is about 6,850 tokens. Unless your Ollama loads a bigger window by default, the first row is a refusal. It reads `error 400: the prompt is longer than the context length currently available to the model; shorten the prompt, adjust the context length in settings, or use a model with a longer context length`, and the second, with `num_ctx` 8192, answers `PELICAN`.

## Check

**1. Why is reading a 2,000-token prompt much faster per token than writing a 2,000-token answer?**

<details><summary>Answer</summary>

Prefill reads all the prompt's tokens in one pass, so the processor works on many tokens at once and is limited by arithmetic. Decode writes one token per pass, because each token depends on the one before, and every pass reads all the weights from memory, so memory bandwidth limits it. That's also why providers charge more for output.

</details>

**2. A user writes in Hindi. Why might the same answer cost more tokens than in English, and how do you find out how many?**

<details><summary>Answer</summary>

A tokenizer's merges come from its training text. If that text had little Hindi, Hindi words fall back to small pieces, down to one token per byte, and Devanagari takes three bytes per character in UTF-8. A tokenizer trained on many languages, such as Gemma's, has whole-word tokens for them. Count with the tokenizer of the model you'll call: the provider's token-counting method, or the count the model returns with its answer.

</details>

**3. What does temperature 0 mean, and why might two calls at temperature 0 to a hosted model still differ?**

<details><summary>Answer</summary>

Temperature 0 means greedy: always the most likely token, with no random draw. On a hosted model, requests are batched with other people's, which changes the order of floating-point additions in the model's arithmetic, and so the last digits of the scores. When two tokens are nearly tied, that can flip the choice, and the rest of the answer follows a different path. The same holds for a seed: it repeats an answer only on the same software and hardware.

</details>

**4. A chat keeps its whole history. After 40 turns, answers get slow and expensive, then the API refuses. What's happening, and what are your options?**

<details><summary>Answer</summary>

Every request sends the whole history, so each costs more tokens and more prefill time than the last, until the prompt passes the context window and the request is refused. Drop the oldest turns (the lab's `fitToBudget`), summarize them into a short note, retrieve only the turns that matter for each question (Chapter 43), or use a model with a longer window, which only delays the problem and costs more per request.

</details>

**5. Why is a 4-bit quantized model smaller and faster to run, and what do you give up?**

<details><summary>Answer</summary>

Each weight takes about 30% of the bytes of a 16-bit one (4.5 to 5 bits, with the groups' extra numbers), so the model fits in less memory, and decode, which reads every weight for every token, moves fewer bytes per token, so it writes faster. The cost is precision: each weight is rounded to one of a few values, which loses a little quality, more on hard tasks and for small models. Chapter 44's evals are how you check whether that loss matters for your feature.

</details>

## Hard problems

**1. A tiny next-token model.** Using your tokenizer with a 4,096-token vocabulary, count, over every chapter but one, how often each token follows each pair of tokens: a *trigram* model, of three tokens in a row (Chapter 35's trigrams were three characters). Generate text with your `sample`, at temperatures 0.5, 1 and 1.5. Then score the held-out chapter, the one you didn't count: the average, over its tokens, of the negative log probability your model gave each one. Lower is better. A token the model was sure of adds 0, and one it gave 1% adds 4.6, so the score measures how surprised the model was. (Chapter 49 trains with this score, and calls it cross-entropy.) Done when your write-up compares that score with a model that ignores context (each token's overall frequency), shows samples at each temperature, and says what a trigram model can't do that attention can.

<details><summary>Answer</summary>

The trigram model scores better than the frequency-only one, because "the cache" predicts "is" better than chance does, but it has no memory beyond two tokens: it can't keep a subject across a sentence, let alone a chapter. About half of the held-out chapter's trigrams never appeared in training. Each would get probability 0, and the score would be infinite, unless you add *smoothing*: a small probability for what you never counted. One kind is *backing off*: when a trigram has no count, use the pair's, and then the single token's. Attention removes the fixed window: each token can draw on any earlier one, weighted by relevance.

</details>

**2. Train faster.** Your `train` recounts every pair every round. Make it keep the counts up to date instead: when a merge replaces a pair, only the pairs next to it change. Done when it trains a 4,096-token vocabulary on the whole book at least ten times faster than your first version, and a test shows both versions learn exactly the same merges.

<details><summary>Answer</summary>

Keep each pair's count and the set of words it occurs in. A merge of `a`+`b` into `X` changes only words that contain it: in each, subtract the counts of the pairs around each occurrence (`p`+`a`, `a`+`b`, `b`+`n`) and add the new ones (`p`+`X`, `X`+`n`), times the word's count. Do this one occurrence at a time, on the word as already changed. In `abab`, the second occurrence's `p` is the new `X`, and working from the old word would subtract `b`+`a` twice. To pick the best pair fast, keep the counts in a heap (Chapter 35) with *lazy deletion*: leave an outdated entry where it is, and throw it away when it reaches the top. The ties must still break the same way, or the merges drift apart.

</details>

**3. A streaming decoder.** A model streams tokens one at a time, and a token can end partway through a character: an emoji is four bytes, often split across two tokens. Write `createStreamDecoder(merges)`, whose `push(id)` returns only whole characters and keeps the rest for the next token. Done when a test streams emoji and Hindi through it a token at a time and gets the text back exactly, never a U+FFFD, the character a decoder writes in place of bytes it can't read.

<details><summary>Answer</summary>

`TextDecoder` already does this: make one with `{ ignoreBOM: true }`, as `decode` does, so a text that starts with U+FEFF, the invisible *byte order mark* some files begin with, keeps it, and call `decode(bytes, { stream: true })` for each token. It keeps an incomplete sequence at the end for the next call. Chapter 41 meets the same problem one level up: a network chunk can end in the middle of a UTF-8 character, or of a line of server-sent events.

</details>

**4. A real tokenizer.** Load Qwen3's own tokenizer in Node, with `AutoTokenizer.from_pretrained('Qwen/Qwen3-4B')` from the `@huggingface/transformers` package, and count the experiment's texts without special tokens (`add_special_tokens: false`). Done when your counts match the experiments' Qwen3 column, and your write-up shows three words that your BPE and Qwen's split differently, with a reason for each.

**5. Confidence from log probabilities.** Ask E2B 20 short questions with known answers, at temperature 0, with `logprobs: true`. Done when your write-up says whether the answer's lowest token probability, or its average, separates the right answers from the wrong ones, with the numbers.

<details><summary>Answer</summary>

Low probabilities often mark guesses, so they're a useful signal to show a "this may be wrong" hint or to retrieve more context, but not a guarantee: a model can be confidently wrong, especially on a fact it learned wrongly. A threshold needs checking against labeled answers, which is what Chapter 44 builds.

</details>

## Write-up

In `notes/ch40.md`, write three things. First, the loop from a prompt to an answer, as a numbered list in your own words: tokens, prefill, logits, sampling, decode. Second, your experiment tables, with one sentence under each on what surprised you. Third, a cost estimate for an AI feature you might build at work: tokens in and out per request, requests a day, and the monthly bill at two prices, in micro-dollars and in dollars.

## At work

For an AI feature at work, or one your team is considering:

1. Find which model it calls, how many tokens a typical request sends and receives, and what that costs a month.
2. Find what happens when a request's input outgrows the model's window: an error, a silent cut, or a summary.
3. Find which sampling settings it uses, and whether anything depends on an answer repeating exactly.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find user data sent to a model under terms that let the provider keep or train on it, raise it through your team's usual channel, never in this repo.
