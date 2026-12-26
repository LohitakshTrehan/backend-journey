# 48 · Serving models at scale: batching, GPU memory and a million users

One GPU can answer hundreds of people at once, if their requests share its work and their conversations fit in its memory. You'll build the scheduler inside a model server, watch it fail in the ways real ones do, and work out how many GPUs a million people need.

## You already know the other end

A browser's main thread is one expensive worker that everyone wants. So is a GPU. The program in charge of it is a *model server*: it loads a model and answers requests for it, as Chapter 40's Ollama does. Its *scheduler* decides whose work the GPU does next, and its tricks are ones you know:

| On the frontend | In a model server |
| --- | --- |
| `requestAnimationFrame`: many state changes, one paint | Batching: many users' tokens, one pass through the model |
| A long task on the main thread freezes every click | A long prompt, read whole, freezes every other answer |
| Splitting that task into chunks that give the thread back | Reading the prompt in chunks, between everyone else's tokens |
| A shared chunk of the bundle, downloaded once for every page | A shared start of the prompt, kept in memory once for every user |
| The browser discards a background tab when memory runs short, and reloads it when you come back | The server drops a conversation's cache when memory runs short, and reads it again later |

## One pass, many users

Chapter 40 split an answer into two phases. *Prefill* reads the whole prompt in one pass through the model, and *decode* writes one token per pass. It ran them for one person. This chapter calls them *reading* a prompt and *writing* an answer, and asks what happens when thousands of people want both at once.

A GPU (graphics processing unit) is the chip that runs most large models: thousands of small arithmetic units, with fast memory of its own. Before a unit can use a number, the GPU has to *fetch* it from that memory. This chapter uses one GPU and one model for every number: NVIDIA's H100, a common server GPU, and Meta's Llama 3.1 8B, whose 8.03 billion weights are published for anyone to run. By its [datasheet](https://www.nvidia.com/en-us/data-center/h100/), an H100 SXM has 80 GB of memory, and fetches 3.35 TB a second from it. (SXM is the version built into servers of four or eight GPUs. The one sold as a plug-in card has other numbers.) It does about 990 trillion 16-bit operations a second. (The datasheet says 1,979 teraFLOPS, trillions of operations a second, but that counts *sparsity*, a trick that skips multiplications by zero.)

Now write one token for one person. The pass needs two things from the GPU:

- **Fetching the weights from memory.** At 2 bytes a weight they're 16 GB, so fetching them all takes 16 GB ÷ 3.35 TB a second = 4.8 ms.
- **The arithmetic.** The model multiplies each weight by one of the token's numbers (Chapter 40's vector), and adds the product to a running sum. So each token takes about 2 operations per weight, a multiplication and an addition: 16 billion, or 0.016 ms.

The arithmetic units are done in a third of a percent of the time, and then they wait for memory. A second person's token needs the same weights, already on their way past, so its arithmetic fits into the wait. So does a third's. Divide the two times, 4.79 ms by 0.0162 ms: about 295 tokens fit into one fetch of the weights before arithmetic becomes the slower part.

What each person does add is their own KV cache (Chapter 40): what the model worked out about every token so far, kept so that it isn't worked out again. Every pass looks back through it. So the least time a pass can take is

- the time to fetch everyone's cache,
- plus the slower of two things that happen at once: fetching the weights once, or the arithmetic for all the pass's tokens.

The cache is counted on its own because looking back is a separate step. To write one token, it does so little arithmetic for each number it fetches that memory is its slower half. Batching doesn't shorten it, either. A weight fetched once serves everyone's token, but a cached number serves only the conversation it belongs to.

That's the formula in [All About Transformer Inference](https://jax-ml.github.io/scaling-book/inference/), a chapter of Google DeepMind's free book on scaling models, and it's the lab's `passMs`. With 2,000 tokens of conversation each:

| Users writing at once | One pass | Tokens a second, each | Tokens a second, all |
| --- | --- | --- | --- |
| 1 | 4.9 ms | 205 | 205 |
| 8 | 5.4 ms | 185 | 1,476 |
| 32 | 7.3 ms | 137 | 4,385 |
| 64 | 9.8 ms | 102 | 6,529 |
| 128 | 14.8 ms | 68 | 8,643 |
| 213 | 21.5 ms | 47 | 9,925 |

With 64 people on it, the GPU writes 32 times as much, and each of them still gets 102 tokens a second, far faster than anyone reads. That's why one person per GPU is the most expensive way to run a model, and why every large service batches. (213 is as many as fit in the memory, as a later section works out.)

To check a row by hand, take 32 people. One token's cache is 128 KiB, as the same section works out, and a KiB is 1,024 bytes. So 32 conversations of 2,000 tokens are 8.4 GB, and fetching them takes 2.5 ms. Fetching the weights takes 4.8 ms. The arithmetic for 32 tokens, 0.5 ms, happens during that fetch, so it adds nothing. The pass takes 7.3 ms, and 137 of those fit in a second. Each person gets 137 tokens, and all of them together get 32 times that.

These numbers are a floor, the least a pass can take. A real server also schedules, copies and waits, and gets less. The lab uses the floor because it's simple and its trade-offs are the real ones; Step 7 measures a real server.

Two things are left out. When a pass reads a prompt, all its tokens look back at once, and the arithmetic of that grows with the square of the prompt. Twice the prompt has twice the tokens, and each of them has twice as many before it to look at, so it's four times the work. At 2,000 tokens it adds 3%, but at 50,000 it nearly doubles the time to read them. And some models use only a part of their weights for each token. In a *mixture of experts*, a layer holds many small networks and sends each token to a few of them. So for these models, 2 operations per weight is too many.

## Three ways to batch

A *batch* is the set of requests that share a pass. The question is who decides who's in it, and when:

| Way | How it works | Pros | Cons |
| --- | --- | --- | --- |
| One at a time | The next request waits for the whole of the last answer | Simplest; the fastest possible answer for the one being served | The arithmetic units sit idle almost all the time, and the queue grows without end |
| Fixed batches | Take up to a set number of waiting requests, run them together, and take the next lot when all are done | Easy to build; shares every pass. An offline job, where nobody is waiting, can live with it | A finished answer's slot stays empty until the longest one ends, and a new request waits for the whole batch |
| Continuous batching | Decide again before every pass: finished requests leave, waiting ones join | No slot waits for somebody else's answer, and a new request starts within a pass or two | The server has to track every request's memory, and reading a new prompt slows the answers already running |

The third is what model servers do today. It comes from [Orca](https://www.usenix.org/conference/osdi22/presentation/yu), a 2022 paper that called it iteration-level scheduling (its iteration is one pass); NVIDIA calls it in-flight batching. Because answers vary so much in length, the difference is large: on a 175-billion-weight model, Orca reported 36.9 times the throughput of NVIDIA's fixed-batch server at the same latency.

The same six requests go to a fixed server and to a continuous one. Each server has three *slots*, places in the batch for one request. Press **Start again**, go through it a pass at a time with **Next** and **Back**, then try **All the same length**.

![A fixed batch waits for its longest answer; a continuous one lets the next in at once](../images/ch48-batching.png)

*[Click here to play with this interaction](../assets/ch48-batching/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9a1ca13e-02ae).*

The lab runs all three on the same thousand requests, 12 a second, with prompts of 100 to 2,000 tokens and answers of 20 to 800:

| Server | Tokens a second | Wait for the first token, median |
| --- | --- | --- |
| One at a time | 205 | 932 s |
| Fixed batches of 128 | 4,460 | 4.5 s |
| Continuous, up to 128 | 4,684 | 0.025 s |

Twelve answers a second, of about 400 tokens each, is about 4,900 tokens a second, and no server can write more than it's asked for. The first writes 205, so its queue grows for as long as requests arrive. The last two write nearly as many tokens as each other, because both keep up with the load. (They're a little under 4,900, because the clock runs until the last answer ends, after requests have stopped arriving.) But the median wait falls from 4.5 seconds to 25 milliseconds, with the same GPU and the same 128 slots. The fixed server isn't short of arithmetic. Of its 128 places, 81 sit empty on average: their answers are done, or nobody was there to take them when the batch began. A new request may not sit down until the last answer of the batch is written.

## What fills the memory

So put everyone in one batch? Memory stops you first. Two things live in it: the weights, once, and a cache for each conversation.

What is in one token's cache? A model is a stack of identical *layers*. In each one, the new token searches the conversation for what matters to it, and it runs several searches at once, called *heads*. For each search, every earlier token keeps two short lists of numbers: a *key*, which says what the token has to offer, and a *value*, which it hands over when the search picks it. Those keys and values are the KV cache. The search's own side is the *query*, and it isn't kept. In Chapter 40's "the river bank", `bank` sends out a query, the key of `river` fits it best, and `bank` takes in the value of `river`. Chapter 54 builds all three.

Llama 3.1 8B has 32 layers, keeps 8 sets of keys and values in each, and every key and value is 128 numbers of 2 bytes. So that's 2 × 32 × 8 × 128 × 2 = 131,072 bytes: 128 KiB for one token. The first 2 is for a key and a value, and the last is for the bytes in a number. A conversation of 8,000 tokens takes 1 GB, for one person.

A server keeps some memory back for its *working buffers*: the numbers a pass works out on the way and then throws away. If it may use 90% of the 80 GB, that's 72 GB, and 56 GB is left beside the weights: room for about 427,000 tokens of cache, however they're shared out.

The bar is one GPU's memory: 8 GB kept back for the working buffers, then the weights, then a blue slice for each person's cache. Drag **Tokens in each conversation**, then try **4-bit weights**. Last, try **32 key-value heads**: one set of keys and values for each of the model's 32 searches in a layer.

![The weights are paid for once; every conversation pays for its own cache](../images/ch48-memory.png)

*[Click here to play with this interaction](../assets/ch48-memory/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9a1ca13e-02ae).*

There's a second lesson in those 56 GB. Each pass fetches the caches of everyone in it. When the memory is full, that takes 17 ms, and the weights another 4.8. So a full GPU can't write faster than about 47 tokens a second for each person, whether it holds 200 middling conversations or 13 long ones.

Six ways to fit more people in:

| Way | What it does | Pros | Cons |
| --- | --- | --- | --- |
| Hand out memory in blocks | Give each conversation small blocks as it grows, not one piece sized for the longest answer | Almost nothing is wasted; needed for sharing | The model's code must follow a list of blocks that lie anywhere in memory |
| Share the start | Store the tokens many prompts begin with once | Saves memory, and the time to read them | Only helps when prompts start the same |
| Fewer key-value heads | Several searches (*query heads*) share one set of keys and values. The name is *grouped-query attention* | Llama has 32 searches a layer and keeps 8 sets, so its cache is 4 times smaller | Chosen when the model is trained, not by you |
| Smaller weights | Store them in 4 bits instead of 16 (Chapter 40's quantization) | 12 GB back, room for about a fifth more people here; faster passes | A small loss in quality: check it with Chapter 44's evals |
| A smaller cache | Store its numbers in 8 bits instead of 16 | Twice the people | Also a small loss in quality |
| Shorter conversations | Summarize, or drop the oldest turns (Chapter 40's `fitToBudget`) | Works on any server, hosted ones too | The model forgets what you cut |

The first two are the server's job, and the lab builds both.

**Blocks.** When a request arrives, nobody knows how long its answer will be. Older servers reserved one piece of memory for the longest answer allowed, and most of it was never used. The [vLLM paper](https://arxiv.org/abs/2309.06180) measured systems where only 20% to 38% of the cache memory held real tokens. vLLM, an open-source model server that many teams run, borrowed the fix from operating systems. It cuts the memory into small blocks, of 16 tokens in the lab, and hands them out one at a time. It's what an operating system does for programs: it gives them *pages*, small pieces of a fixed size, which needn't sit next to each other. vLLM calls its version *PagedAttention*. The most a conversation can waste is the end of its last block.

**Sharing the start.** Most prompts from one product begin the same way: the system message, the definitions of the tools it may call (Chapter 46), a few examples. A token's cache depends only on the tokens up to it, so two prompts that start with the same 3,000 tokens have the same cache for them. The server stores those blocks once, and reads them once. This is *prefix caching*, and it's behind the lower price of Chapter 40's cached input tokens.

To find a shared block, the server gives each full block a name, its key: a hash of its own tokens and the key of the block before it. It's how Git names a commit, by its content and its parent. (These keys have nothing to do with the keys inside the cache.) So two blocks have the same key only when everything before them is the same too, and one different token near the start changes every key after it. The lab runs this twice. First, every prompt starts with the same 3,000-token system message. Then one extra token goes in front of it, different for each request, as a request ID or an exact timestamp would be:

| 3,000 shared tokens | Prompt tokens read | Tokens a second | Wait for the first token, median |
| --- | --- | --- | --- |
| At the start of every prompt | 1.0 million | 3,772 | 0.05 s |
| After one token that differs | 4.1 million | 2,633 | 21 s |

One misplaced token, and the GPU goes from comfortable to drowning. So put what never changes first, and what changes most last. One warning: a prompt that shares a prefix gets its first token sooner, so timing can tell one customer that another has sent the same text. vLLM lets you mix a secret into each customer's keys, a *salt*, so that nobody shares with anyone else.

**When it runs out.** Answers grow, so a server that fits everyone now may not in ten seconds. When a conversation needs a block and there is none, somebody has to give theirs up. The usual choice is the request admitted last, because the others have waited longer. The server can copy its cache out to the computer's ordinary memory and back later (*swapping*), or throw it away and read the prompt again, with the part of the answer already written, when there's room (*recomputing*). vLLM recomputes by default, because, its docs say, that has the lower overhead. By this chapter's numbers, reading 2,000 tokens again takes about 32 ms. The user sees the answer stop, then go on; no token is lost or written twice. In the lab's `pausing` experiment, a cache of only 80,000 tokens causes 284 pauses over a thousand requests, and the longest stop is half a second.

## What each user feels

A throughput number hides what people notice. They notice two things: how long nothing happens, and whether the text then flows.

- **Time to first token** is the wait in the queue plus reading the prompt.
- **The gap** is the time between one token and the next. Papers call it *inter-token latency*, or *time per output token*. Below about 100 ms it reads as a steady stream; a gap of a second reads as a freeze.

As in Chapter 1, look at the slow end, not the average: a mean hides the freezes (Ref: DDIA: chapter 1 page 13-17). Papers judge a server by its *goodput*: the most requests a second it can take while, say, 99% of them stay under both limits.

Continuous batching has a weakness that a mean would hide. A new prompt is read beside everyone else's next token, in one pass, and that pass lasts as long as the prompt needs. Reading 2,000 tokens takes 32 ms, which nobody sees. Reading a pasted report of 50,000 tokens takes 0.8 seconds, even at the floor, and every answer on that GPU stops for all of it.

Here 64 people share a GPU, each with an answer being written, when somebody sends a prompt of 50,000 tokens. Compare **Read it whole** with **In parts of 4,096** and **In parts of 1,024**, the most tokens that one pass may work on. Look at the gaps between the blue marks, and at when the long prompt gets its first token.

![A long prompt read whole freezes everyone; read in parts, it only slows them](../images/ch48-chunks.png)

*[Click here to play with this interaction](../assets/ch48-chunks/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9a1ca13e-02ae).*

*Chunked prefill* gives each pass a limit on its tokens. The people who are writing go first, one token each, and what's left of the limit goes to the prompt, so a long one is read over many passes. It comes from a paper called [Sarathi-Serve](https://arxiv.org/abs/2403.02310), and vLLM does it by default. In the lab, one prompt in 20 is 50,000 tokens long:

| Most tokens in a pass | Gap, p99 | Longest gap | First token, p99 |
| --- | --- | --- | --- |
| No limit | 35.5 ms | 842 ms | 0.9 s |
| 4,096 | 72.7 ms | 78.3 ms | 1.0 s |
| 1,024 | 25.2 ms | 26.7 ms | 1.1 s |
| 512 | 16.7 ms | 18.0 ms | 1.5 s |

The freeze is gone, and the long prompts pay with a later first token. Each extra pass fetches every cache again, the long prompt's own included.

The second row holds a trap: the p99 got worse while the longest gap got ten times better. Without a limit, about 1 gap in 200 is a slow one, too few for the p99 to notice, but the worst of them last 0.8 seconds. At 4,096, each long prompt becomes 13 passes of about 70 ms. Now 1 gap in 25 is a little slow, so the p99 sees them, and nobody freezes. So decide what your users must never see, and measure that, not the number that's easiest to improve.

Two more ways to help, each with its price:

| Way | How it works | Pros | Cons |
| --- | --- | --- | --- |
| Separate GPUs for reading and writing | One group of GPUs reads prompts, and sends each finished cache over the network to another group that only writes | A long prompt can't slow anyone's writing; each group is sized for its own job | Two groups to balance, and a gigabyte to move for every 8,000 tokens; the [DistServe](https://arxiv.org/abs/2401.09670) paper studies when it pays |
| Speculative decoding | A small *draft* model guesses the next few tokens, and the big one checks them all in one pass, keeping the ones it agrees with | Two to three times faster in the [paper that proposed it](https://arxiv.org/abs/2211.17192), and the text stays as good as the big model's own | It spends arithmetic to save fetching. When hundreds of short conversations keep the arithmetic busy already, every wrong guess slows everyone down |

Speculative decoding works for the reason batching does: checking four guesses costs one fetch of the weights, as one token does. It's like an optimistic update: go ahead with the likely result, and let the slow side correct it.

Say the text so far is "The cat", and the draft model guesses `sat`, `on`, `the`, `sofa`. The big model reads `cat` and all four guesses in one pass, which gives its own choice after each word. It agrees with `sat`, `on` and `the`, but after them it would have written `mat`. So the server keeps the first three, writes `mat` in place of the fourth, and has four tokens from one pass of the big model. If the first guess had been wrong, it would still have one. When answers are sampled (Chapter 40), a guess is kept or refused by a rule of chance, and the paper shows that the rule changes no token's probability.

## One model on several GPUs

There are two reasons to use more than one GPU: too many people, or a model that doesn't fit. They need different answers.

Here are three ways to use the same four GPUs. The picture opens on **Split every layer**. Compare it with **Four copies** and **Divide the layers**: look at which weights each GPU holds, which batch it works on, and what crosses between them.

![Copy a model that fits on one GPU; split one that is too big](../images/ch48-split.png)

*[Click here to play with this interaction](../assets/ch48-split/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#9a1ca13e-02ae).*

| Way | How it works | Use it when | Costs |
| --- | --- | --- | --- |
| Copies (*replicas*) | Each GPU holds the whole model and serves its own users, behind a load balancer | The model fits on one GPU | The weights are stored once per copy; each copy has a cache of its own |
| Split every layer (*tensor parallelism*; a tensor is a grid of numbers, such as a layer's weights) | Each GPU holds a slice of every layer. All of them work on the same pass, and swap results inside every layer | The model doesn't fit on one GPU, or one answer must be faster | They wait for each other many times a pass, so they need very fast links, such as NVIDIA's NVLink inside one machine |
| Divide the layers (*pipeline parallelism*) | The first GPU holds the first layers, the next one the next, and each hands its result on | The model doesn't fit in one machine, or can't be cut evenly for the GPUs you have | One answer gets no faster, because it still visits every layer in turn; GPUs sit idle unless there are enough batches to keep each one busy |

[vLLM's advice](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html) is the table read from the top: don't split a model that fits; split every layer across the GPUs of one machine; and divide the layers between machines. Inside one machine, it says to try dividing the layers when the heads can't be shared out evenly, such as 32 heads on three GPUs, or when the GPUs have no fast links. Big services mix them: many copies, each split over a few GPUs.

Fitting isn't enough, though. Llama 3.1 70B, the same model with nearly nine times the weights, is 141 GB in 16 bits, so two H100s hold it. But at 90% of their 160 GB, only 3 GB is left for conversations. This model has 80 layers instead of 32, so each token's cache is 320 KiB, and 3 GB holds about 8,800 tokens: one person with a long chat. Four H100s leave 147 GB, room for about 448,000 tokens. The first two GPUs paid for the weights, and the next two for the users.

## A million users

"A million concurrent users" can mean two things, and they're far apart. A million people may have the assistant open, or a million answers may be on their way at the same moment. Always ask which.

Take the first. The lab's `estimates/million-users.md` works it out in five steps, each a line of arithmetic from Chapter 25:

1. **Questions.** A person asks, reads and thinks, so say one question every 2 minutes. A million people ask 8,333 a second.
2. **Answers one GPU can hold.** You promise 25 tokens a second, faster than people read. Say a prompt is 2,000 tokens, the first 1,000 of them the same for everyone, and an answer is 400. With the shared ones stored once, and 1,400 of each answer's own, the cache's 427,000 tokens have room for 304. But with 304 in every pass, each gets 30 tokens a second by the arithmetic of `passMs`, and a real server is slower than that floor. Say it reaches half. At 25 tokens a second, a pass may take 40 ms, so by `passMs` it must take no more than 20. The weights take 4.8 of those. Each answer's 2,400 tokens of cache take 0.094, because every answer looks back through the shared tokens too, though they're stored once. The 15.2 ms that are left hold 161 answers. Speed is the limit here, not memory.
3. **Answers in flight.** At that speed, 400 tokens take 16 seconds. By Little's law, 8,333 a second × 16 seconds = about 133,000 answers are being written at any moment, when every GPU is as full as it can be.
4. **GPUs.** At 161 on each, that's 825 GPUs for writing. Reading the prompts, less the 1,000 tokens everybody shares, keeps 270 more busy. That's 8.3 million new tokens a second, each with 2 operations for every weight, on GPUs that reach half of their 990 trillion.
5. **Room for bursts.** Add the two and run them at 70% of what they can do, because queues grow quickly above that (Chapter 25): 1,095 ÷ 0.7 is 1,565.

Change one assumption at a time, and see which ones matter:

| A million people | Answers being written, with every GPU full | Answers one GPU can hold | GPUs to run |
| --- | --- | --- | --- |
| One question every 2 minutes | 132,749 | 161 | 1,565 |
| One question every 10 minutes | 26,550 | 161 | 313 |
| Every one of them waiting for an answer, always | 995,615 | 161 | 11,732 |
| Prompts of 8,000 tokens instead of 2,000 | 132,749 | 46 | 6,827 |
| Nothing shared at the start | 132,749 | 161 | 1,951 |
| A server that reaches all of the arithmetic's speed | 111,593 | 304 | 718 |

All approximate, and two of the inputs are guesses: how often people ask, and how much of the arithmetic's speed a server reaches. The answer follows both closely, so measure them before anything else. Prompt length counts twice, in the caches that every pass fetches and in the reading, so the retrieved text you add in Chapter 43 has a price in GPUs.

A sum like this can also be checked by running it. The last row says that each of its GPUs, flat out, takes 16.6 questions a second. The lab sends that load to the server you build, and it keeps up, with about 140 answers being written on average. Sent 70% of it, 49 are, and each of them gets its words twice as fast. So the spare 30% isn't only for bursts: it's also what makes every ordinary answer quick.

This is the way from a million people to the GPUs, with the numbers that size it. The *front door* is the server every question reaches first, and it refuses some when it has too many. The *router* chooses which copy of the model answers.

![A million people are up to 133,000 answers at once, and 1,565 GPUs](../images/ch48-million.png)

The GPUs are the easy part to count. Around them you need what earlier chapters built, with a twist each:

- **Routing.** A plain load balancer sends each request to any copy, so a customer's long system message is read again on every one. Sending requests with the same start to the same copy lets its cache work, as long as one popular start can't bury one copy (Chapter 20's hot key). Hard problem 1 builds this router.
- **A short queue, then a refusal.** When every slot is full, a queue only makes people wait longer for the same work. Keep it short, answer 503 with `Retry-After`, and drop the least important requests first, as in Chapter 28.
- **Scaling ahead.** A new copy of a web server starts in seconds. A new GPU has to be found, booted, and loaded with 16 GB of weights, or 141, so it's minutes at best. Scale on a schedule and on early signs, such as the queue and the share of the cache in use, not when it's already full.
- **A smaller answer.** Under pressure, a shorter limit on answers or a smaller model serves more people than an error page does. Chapter 47's fallback chain is the place for it.

## Rent or run?

Everything above is somebody's job. It doesn't have to be yours:

| Choice | You pay for | Pros | Cons |
| --- | --- | --- | --- |
| A hosted model, by the token | What you use | No servers; the largest models; scales with no work from you | Your users' text leaves your systems; limits on requests a minute; the provider can change or retire a model |
| Rented GPUs, your own server | The hour, busy or not | Any open model, your own fine-tune, your own limits; text stays in your account | You run everything in this chapter, and pay for the idle hours |
| Your own GPUs | The hardware, power and people | Cheapest at a large, steady load | Months to buy, and yours when a better chip comes out |

The middle one has a break-even you can work out. On December 25, 2026, one H100 SXM rented for about $4.40 an hour at [Runpod](https://www.runpod.io/pricing), and $4.90 at [Lambda](https://lambda.com/pricing). The lab's requests, about 1,050 tokens read and 410 written, cost:

| Way | Price | One answer |
| --- | --- | --- |
| A rented H100, at the 21 answers a second the lab's server can reach with 256 slots | $4.60 an hour, for 75,600 answers | $0.00006 |
| `gemini-2.5-flash-lite`, at Chapter 40's prices | By the token | $0.00027 |

For the $4.60 an hour, you could buy about 17,000 hosted answers. So the rented GPU is cheaper only if it does more than about a quarter of that work, averaged over every hour of the month. A server that reaches half the floor's speed when it's busy must be busy for almost half of all hours, nights included. And this compares price only, of two different models: check with Chapter 44's evals that both answer well enough.

Chapter 47's pitch assumed that one GPU server finishes 1.5 answers a second. Now you can work that number out. On this chapter's GPU and model, its 2,300 tokens read and 200 written come to about 16 answers a second, at the floor. Reading takes 37 ms of arithmetic. Writing fetches a cache of about 2,400 tokens 200 times, which is another 19 ms. Each of those 200 passes also fetches the weights, but the memory holds 170 such answers, and one answer's share of that is under 6 ms. Together that's about 62 ms of the GPU for each answer. The pitch assumed a smaller model on a server at $0.70 an hour, about a seventh of an H100's price, and a real server is slower than the floor. Its guess may still be low, and a load test would tell.

## What the lab builds

The lab is in `labs/ch48-serving/`, in Node with no dependencies and no GPU. You write the arithmetic of one pass (`kvBytesPerToken`, `cacheTokens` and `passMs`), a server with fixed batches (`serveFixed`), one with continuous batching (`serve`), and the cache's memory in blocks with shared prefixes (`createCache`). Then `serve` learns to pause a request and to read long prompts in chunks, and `plan` counts the GPUs a crowd needs. Everything runs on simulated time, as Chapter 28's scaler did, so minutes of traffic take a second or two, and every run gives the same numbers as this chapter. The last step puts parallel questions to a real model on your Mac.

## Read alongside

**Core, this week:**

- **AlgoMaster** AI Engineering, with Premium: [Self-Hosting LLMs with vLLM and Ollama](https://algomaster.io/learn/ai-engineering/self-hosting-models). Its free [KV Cache](https://algomaster.io/animations/ai-ml/ai-kv-cache) animation shows what each token adds.
- **DDIA** chapter 1, "Describing Performance", page 13-17, on percentiles, and why the mean hides the slow requests.
- **Free:** the vLLM team's [launch post](https://vllm.ai/blog/vllm), short, with pictures of its blocks.

**Go deeper:**

- **Free:** Hugging Face's [Continuous batching from first principles](https://huggingface.co/blog/continuous_batching), which builds the idea from attention up. [All About Transformer Inference](https://jax-ml.github.io/scaling-book/inference/), the source of the lab's arithmetic, with worked problems. NVIDIA's [Mastering LLM Techniques: Inference Optimization](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/). vLLM's docs on [Automatic Prefix Caching](https://docs.vllm.ai/en/latest/design/prefix_caching.html), [Optimization and Tuning](https://docs.vllm.ai/en/latest/configuration/optimization.html), and [Parallelism and Scaling](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html). The vLLM authors' talk, [Fast LLM Serving with vLLM and PagedAttention](https://www.youtube.com/watch?v=5ZlavKF_98U).
- **AlgoMaster:** [LLM Latency Optimization Techniques](https://algomaster.io/learn/ai-engineering/latency-optimization), [Scaling LLM Apps: Queues and Rate Limits](https://algomaster.io/learn/ai-engineering/scaling-ai-applications) and [LLM Caching: Semantic and Prompt Caching](https://algomaster.io/learn/ai-engineering/caching-strategies-for-llm-applications), with Premium; and the [Quantization](https://algomaster.io/animations/ai-ml/ai-quantization), [Grouped Query Attention](https://algomaster.io/animations/ai-ml/ai-grouped-query-attention) and [Speculative Decoding](https://algomaster.io/animations/ai-ml/ai-speculative-decoding) animations.
- **Papers:** [Orca](https://www.usenix.org/conference/osdi22/presentation/yu), continuous batching; [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180), vLLM; [Sarathi-Serve](https://arxiv.org/abs/2403.02310), prompts read in chunks; [DistServe](https://arxiv.org/abs/2401.09670), separate GPUs for reading and writing; [GQA](https://arxiv.org/abs/2305.13245), fewer key-value heads; and [Fast Inference from Transformers via Speculative Decoding](https://arxiv.org/abs/2211.17192).

## Lab

The lab is a Node lab with no dependencies, in `labs/ch48-serving/`. It needs no GPU and no services until its last step, which uses Chapter 40's Ollama:

```bash
cd labs/ch48-serving
node --test
```

The starter has these files:

- `gpu.mjs`: `kvBytesPerToken`, `cacheTokens` and `passMs`, which you write; the H100's and Llama 3.1 8B's numbers, complete
- `fixed.mjs`: `serveFixed`, which you write
- `server.mjs`: `serve`, which you write in Steps 3 to 5
- `cache.mjs`: `createCache`, half of which you write; `blockKey` and `unlimitedCache`, complete
- `plan.mjs`: `usersPerGpu` and `plan`, which you write
- `workload.mjs`, which makes up requests and measures a run, `experiments.mjs`, `check.mjs` and `load.mjs`: complete
- `estimates/`: a worked estimate for a million people, and a template for yours
- `serving.test.mjs`: 19 tests, which all fail at the start

The tests use a toy GPU whose numbers are easy: fetching the weights takes 10 ms, each token's arithmetic 1 ms, and fetching one token's cache 0.01 ms. So you can check every time in them on paper. If a loop of yours never ends, the tests stop after 10 seconds and say which one was running.

### Step 1: what a pass costs

Write the three functions in `gpu.mjs`:

```js
// The KV cache's bytes for one token: every layer keeps kvHeads keys and kvHeads values, and each key or
// value is headDim numbers of valueBytes bytes.
export function kvBytesPerToken({ layers, kvHeads, headDim, valueBytes }) {
  throw new Error('kvBytesPerToken: not written yet (Step 1)');
}
```

```js
// How many tokens of KV cache fit beside the weights, when the server may use this share of the GPU's
// memory. A whole number, rounded down. A RangeError when the weights alone don't fit in that share.
export function cacheTokens(gpu, model, { use = 0.9 } = {}) {
  throw new Error('cacheTokens: not written yet (Step 1)');
}
```

```js
// The least time one pass can take, in milliseconds. tokens is how many tokens the pass works on: one
// for each request that's writing, and every prompt token it reads. cached is how many tokens of KV
// cache its requests have between them. First the GPU fetches all that cache from memory. Then two things
// happen at once, so only the slower one counts: it fetches the weights, once, however many tokens there
// are, and it does 2 operations per weight for each token.
export function passMs(gpu, model, { tokens, cached }) {
  throw new Error('passMs: not written yet (Step 1)');
}
```

```bash
node --test
```

3 of the 19 tests pass. Now see what your three functions say about the real GPU:

```bash
node experiments.mjs memory
```

The first table is the memory section's numbers, and the second is the table of one pass for many users. Before you go on, see what the doublings buy: from 32 users to 64, half as many tokens again; from 64 to 128, a third. Each new person brings a cache to fetch, and the weights' share of the pass is already small.

<details><summary>Hint 1: units</summary>

Work in seconds and bytes, and multiply by 1,000 once, at the end. `gpu.bytesPerSecond` divides bytes; `gpu.opsPerSecond` divides operations. The weights are fetched once whatever `tokens` is, so `tokens` appears only in the arithmetic.

</details>

### Step 2: fixed batches

Write `serveFixed` in `fixed.mjs`:

```js
// Serves requests in batches of up to `size`, on simulated time. requests is sorted by arriveMs; each is
// { id, arriveMs, prompt, output }, where prompt and output are arrays of tokens. When the GPU is free,
// it takes the requests that have arrived, oldest first, up to `size`; it doesn't wait for more. When
// none has arrived, the clock jumps to the next arrival.
//
// A batch's first pass reads every prompt in it, and writes each request's first token. Each later pass
// writes one token for every request in the batch that isn't finished. Nobody joins until the whole
// batch is done.
//
// A pass costs passMs(gpu, model, { tokens, cached }). In the first pass, tokens is every prompt token
// and cached is 0. In a later one, tokens is the number of unfinished requests, and cached is what they
// have in the cache: a prompt, and every token written so far but the last, which this pass reads.
//
// Returns { served, passes }: served has { id, arriveMs, tokenMs } per request, in the order given, where
// tokenMs holds the time each of its tokens was ready; passes has { startMs, ms, tokens, running }, where
// running is how many requests the pass wrote a token for.
export function serveFixed(requests, { gpu, model, size }) {
  throw new Error('serveFixed: not written yet (Step 2)');
}
```

The clock is a variable. It starts at 0, and each pass moves it on by `passMs(...)`. Nothing sleeps.

```bash
node --test
```

5 of the 19 tests pass. A batch of 1 is the server that runs one request at a time, so you've written two servers.

<details><summary>Hint 1: the shape</summary>

An outer loop takes a batch: move the clock to the next arrival if it's in the future, then take requests while they've arrived and there's room. An inner loop runs passes until nobody in the batch has tokens left to write. Keep each request's `tokenMs` array from the start: its length tells you how many tokens the request has written.

</details>

<details><summary>Hint 2: what's in the cache</summary>

After the first pass, the cache holds the prompt, and the request has written one token that isn't in it yet. The second pass reads that token, so it's in the cache for the third. In the pass numbered `n` from 0, a request has `prompt.length + n - 1` tokens in the cache, for `n` of 1 or more.

</details>

### Step 3: continuous batching

Write `serve` in `server.mjs`. Its comment describes the finished server, so read all of it, and build it in three steps:

```js
// Serves requests (sorted by arriveMs, as in fixed.mjs) on simulated time. Before each pass:
//
// 1. Every running request that has read its whole prompt will write a token, so the last token it wrote
//    needs room in the cache: cache.append(id, token). When there's no room, pause the request admitted
//    last, and try again. Stop when there is room, or when the request you just paused is the one that
//    asked.
// 2. Waiting requests that have arrived are admitted, oldest first, up to maxRunning at once:
//    cache.admit(id, tokens), which returns how many of its tokens the cache already holds, or null when
//    it doesn't fit. The first one that doesn't fit stops it: nobody overtakes.
// 3. The requests that write take one token each, all of them, always. What is left of passTokens goes
//    to reading prompts, in the order admitted, a part of a prompt when the whole doesn't fit. A
//    request whose prompt is read to the end writes its next token in the same pass.
//
// After the pass: cache.commit(id, count) for each request in it, with how many of its tokens the cache
// now holds; its tokens get the time the pass ended; and a request that has written all its output
// leaves (cache.release).
//
// A paused request gives up its cache (cache.release) and goes back to the front of the queue. When it's
// admitted again, it reads its prompt and every token it had written, as if they were one prompt, and
// goes on from there. When the oldest one doesn't fit with nobody else running, it never will: that's a
// RangeError, `request 8 needs more cache than the GPU has`, with its id.
//
// The pass's cost is passMs, with `cached` the tokens its requests had in the cache before it. When
// nothing is running and nothing has arrived, the clock jumps to the next arrival.
//
// Returns { served, passes, paused }: served and passes as in fixed.mjs, where a pass's `running` counts
// the requests it worked on; and how many times a request was paused.
export function serve(requests, { gpu, model, maxRunning = 256, cache = unlimitedCache(), passTokens = Infinity }) {
  throw new Error('serve: not written yet (Step 3)');
}
```

In this step, leave out pausing and `passTokens`. With `unlimitedCache()`, `append` always succeeds, and with no limit, a prompt is read whole in the pass that starts right after it's admitted. Do call the cache's functions where the comment says, because Step 4 replaces the unlimited cache with yours. `cache.admit` returns how many of the request's tokens the cache already holds, so start reading after those. Here it's always 0.

```bash
node --test
```

8 of the 19 tests pass. Then put the three servers side by side:

```bash
node experiments.mjs batching
```

It's the chapter's table, with the gaps too. In the continuous rows, compare **Gap, p50** with **Longest gap**: the longest is many times the median. That's new prompts being read beside everyone else's tokens, and Step 5 is about it. **Slots in use** may surprise you: the continuous server of 128 uses fewer than the fixed one. It isn't wasting them. Its answers leave sooner, so fewer are there at once: Little's law again.

<details><summary>Hint 1: one request's state</summary>

For each request, keep `tokens`, everything the cache must hold for it (at first, its prompt), and `read`, how many of those it already holds. A request is reading while `read` is less than `tokens.length`. Before a pass, a request that has read everything adds the last token it wrote to `tokens`. After that, every running request has something to read: one token if it's writing, and a prompt if it's new.

</details>

<details><summary>Hint 2: the loop</summary>

While anyone is waiting or running: jump the clock if nobody is running; add each writer's last token; admit; count `tokens` and `cached`; move the clock. Then, for each request in the pass, move `read` on, and if it has now read everything, record a token. Remove a request when its `tokenMs` is as long as its `output`.

</details>

### Step 4: memory in blocks

`createCache` in `cache.mjs` is half written. Its state, `commit` and `stats` are complete; you write `admit`, `append` and `release`:

```js
// Memory for `blocks` blocks of `blockTokens` tokens each. Every block is in use by one or more
// requests, idle (no request uses it, but it still holds a prefix a later one may share), or free.
//
// - admit(id, tokens): room for a request's tokens, all at once. The full blocks at its start that the
//   cache already holds are shared, not taken again, but at least one token is always left to read: the
//   model needs a pass to write anything. Returns how many tokens are shared, or null, changing nothing,
//   when there isn't room for the rest.
// - append(id, token): room for one more token, in a new block when the last one is full. Returns false,
//   changing nothing, when it needs a block and there is none.
// - commit(id, count): the request's first `count` tokens have been read into the cache, so every full
//   block among them can be shared from now on. If another block already has the same key, that one
//   stays the shared one.
// - release(id): the request is done, or paused. A block nobody uses any more goes idle if it can be
//   shared, and free if it can't.
// - stats(): { used, idle, free }, in blocks. They add up to `blocks`.
//
// A new block comes from the free ones first. When none is free, the block that has been idle longest
// gives up what it holds. A request's blocks go idle last one first, so the start of a prompt, the part
// most likely to be shared, is the last to go.
export function createCache({ blocks, blockTokens = 16 }) {
  // A block is { key, users }: its key once it can be shared, else null, and how many requests use it.
  const requests = new Map(); // id -> { tokens, blocks, committed (how many blocks), parent (the last one's key) }
  const shared = new Map(); // key -> block, for every block that can be shared
  const idle = new Set(); // the idle blocks, the one that has been idle longest first
  let free = blocks; // how many blocks are free

  // A new block with one user. Ask only when one is free or idle.
  function take() {
    if (free > 0) free--;
    else {
      const [oldest] = idle;
      idle.delete(oldest);
      shared.delete(oldest.key);
    }
    return { key: null, users: 1 };
  }

  return {
    admit(id, tokens) {
      throw new Error('admit: not written yet (Step 4)');
    },
    append(id, token) {
      throw new Error('append: not written yet (Step 4)');
    },
    commit(id, count) {
      const r = requests.get(id);
      while ((r.committed + 1) * blockTokens <= count) {
        const start = r.committed * blockTokens;
        const key = blockKey(r.parent, r.tokens.slice(start, start + blockTokens));
        const block = r.blocks[r.committed];
        if (!shared.has(key)) {
          block.key = key;
          shared.set(key, block);
        }
        r.parent = key;
        r.committed++;
      }
    },
    release(id) {
      throw new Error('release: not written yet (Step 4)');
    },
    stats: () => ({ used: blocks - free - idle.size, idle: idle.size, free }),
  };
}
```

```bash
node --test
```

12 of the 19 tests pass, all but one of this step's. The one left is about pausing, so teach `serve` to pause: rule 1 of its comment, and the paragraph about a paused request. Run the tests again, and 13 pass. Run the two experiments that need it:

```bash
node experiments.mjs sharing pausing
```

`sharing` is the chapter's table. `pausing` gives the same thousand requests a cache of 160,000, 120,000 and 80,000 tokens. The GPU has room for 427,000, so this is a server with too many users for its memory. Watch what grows as the cache shrinks: not the median gap, but the wait for the first token and, in the last row, the longest gap.

<details><summary>Hint 1: three places for a block</summary>

A block is in use, idle or free. `users` counts who uses it, and it moves to another place only when that count reaches 0 or leaves it. A JavaScript `Set` remembers the order things were added, so `take` finds the block that's been idle longest at the front of `idle`. Free blocks hold nothing, so a number is enough for them.

</details>

<details><summary>Hint 2: refusing without changing anything</summary>

In `admit`, find the shared blocks first, without touching their counts, and work out how many new ones you need. The new ones can come from the free blocks and the idle ones, except for idle blocks you're about to share. If that's too few, return `null` before you change anything.

When it does fit, `commit` goes on from where the shared blocks end. So the request's record needs how many you shared, `committed`, and the key of the last one, `parent`, which the next block's key is made from.

</details>

<details><summary>Hint 3: pausing</summary>

Go through the running requests in the order they were admitted. While `cache.append` says no, take the last running request, release it, set its `tokens` to its prompt and everything it has written, and put it back at the front of the queue. Stop when `append` succeeds, or when the one you removed is the one that asked. Rule 2 then works for it as for any other request.

</details>

### Step 5: read long prompts in chunks

Add rule 3 to `serve`: writers first, one token each, then as much of the waiting prompts as `passTokens` has left. The writers never go over the limit by themselves, because a request starts writing only in a pass that had room for it.

```bash
node --test
```

16 of the 19 tests pass. One of the new ones runs 60 random loads through the whole server, with too little memory and a small `passTokens`. It checks what must always hold: every token once and in order, no pass over its limit, all the memory given back, and nobody overtaken.

```bash
node experiments.mjs chunks
```

<details><summary>Hint 1: who gets what</summary>

Make a `Map` from request to how many tokens it gets in this pass. Give each writer 1. Then go through the readers in order, and give each the smaller of what it needs and what's left, until nothing is left. Everything after that, the cost, `commit` and recording tokens, works from the map.

</details>

### Step 6: a million people

Write `usersPerGpu` and `plan` in `plan.mjs`:

```js
// The most users one GPU can write for at once. Each has contextTokens tokens in the cache; the first
// sharedTokens of them are the same for everyone, so they're stored once. Each must get at least
// tokensPerSecond tokens a second. efficiency is the share of passMs's speed that the real server
// reaches: at 0.5, a pass takes twice as long as passMs says. Every pass still fetches the whole
// contextTokens for each user, the shared ones too.
//
// Returns { users, each, limit }: each is the tokens a second each of them really gets with that many on
// the GPU, which can be more than they were promised; limit is 'memory' when one more user wouldn't fit
// in the cache, and 'speed' when one more would fit, but would make every pass too slow. users is 0 when
// not even one can be served, for the reason limit gives, and then each is 0 too.
export function usersPerGpu(gpu, model, { contextTokens, sharedTokens = 0, tokensPerSecond, efficiency = 1, use = 0.9 }) {
  throw new Error('usersPerGpu: not written yet (Step 6)');
}
```

```js
// The GPUs for onlineUsers people, each asking a question every secondsBetweenQuestions on average, with
// a prompt of promptTokens, whose first sharedTokens are the same for everyone, and an answer of
// outputTokens, written at tokensPerSecond or faster.
//
// - questionsPerSecond: how many arrive.
// - usersPerGpu: usersPerGpu's users, each with the prompt and the whole answer in the cache.
// - answering: how many answers are being written at any moment, when every GPU has as many as that.
//   Little's law (Chapter 25): how many arrive a second, times how many seconds each takes to write.
// - writingGpus: answering divided by usersPerGpu. Not rounded.
// - readingGpus: the GPUs kept busy by nothing but reading prompts: the prompt tokens that arrive a
//   second, less the shared ones, times the arithmetic each needs, 2 operations per weight, at this
//   efficiency. Not rounded.
// - gpus: the two added, divided by targetUtilization, rounded up, plus spares.
//
// A RangeError when one GPU can't serve even one of these users. Adding the two kinds of GPU is
// cautious: a pass can read prompts with arithmetic that writing leaves unused.
export function plan({
  onlineUsers, secondsBetweenQuestions, promptTokens, sharedTokens = 0, outputTokens, tokensPerSecond,
  efficiency = 1, targetUtilization = 0.7, spares = 0, gpu = H100, model = LLAMA_8B,
}) {
  throw new Error('plan: not written yet (Step 6)');
}
```

```bash
node --test
node check.mjs estimates/million-users.md
node experiments.mjs million
```

All 19 tests pass. The second command checks the worked estimate, number by number, with your own `plan`, as Chapter 25's checker did for web servers. The third prints the chapter's table of what-ifs, then runs one of the plan's GPUs in your own server.

Now write your own. Copy `estimates/template.md` to `estimates/my-feature.md`, and put in the numbers for the feature you pitched in Chapter 47. Work out each of the six claims by hand, and check it. Leave `efficiency` at 0.5 until you've measured one. The checker always counts H100s running Llama 3.1 8B; for another GPU or model, call `plan` yourself, with your own `gpu` and `model`.

### Step 7: a real server

Your simulator says what should happen. Ollama is a real model server, and it batches too, when you let it. Stop the one that runs in the background, and start one that takes four requests at a time:

```bash
brew services stop ollama
OLLAMA_NUM_PARALLEL=4 ollama serve
```

In a second terminal, in the lab's folder, with other apps closed and the laptop plugged in:

```bash
node load.mjs
```

It asks Gemma 4 E2B one question, then 2, 4 and 8 at once, and prints what each asker saw. On this book's 4-core cloud machine, with no GPU and shorter answers (`TOKENS=60 node load.mjs`), it printed:

| At once | First token, p50 | First token, slowest | Tokens a second, each | Tokens a second, all |
| --- | --- | --- | --- | --- |
| 1 | 0.2 s | 0.2 s | 6.4 | 6.4 |
| 2 | 0.2 s | 0.2 s | 6.3 | 12.5 |
| 4 | 0.3 s | 0.7 s | 5.0 | 17.8 |
| 8 | 0.3 s | 13.1 s | 5.2 | 19.6 |

Four people got nearly three times the work out of the same machine, and each lost a fifth of their speed. With eight, the last four waited for a slot: that's a queue, not a slower model. Your Mac's numbers will differ, so record your own.

Then compare your first row with the floor. Chapter 40 put it at about 45 tokens a second for this model on an M1. What share of it did your Mac reach? That share is the `efficiency` of Step 6's estimate, for one person on one laptop. For a real service, measure it on the server and GPU you'd run, with many people at once. When you're done, press Ctrl+C in the first terminal, and start the usual one again:

```bash
brew services start ollama
```

## Break it

1. **Let the short ones go first.** In `serve`, when the oldest waiting request doesn't fit in the cache, admit the first waiting one that does. Two tests fail, the one of any load with `seed 1: first tokens come in the order of arrival`. Then run `node experiments.mjs pausing`. In its first row the median wait falls from 665 ms to 82 ms, which looks like a win, while the p99 rises from 2.8 s to 13 s, and pauses go from 177 to 461. The long prompts are paying for it: something short always fits first.
2. **Read before you write.** In rule 3, give `passTokens` to the prompts first, and what's left to the writers. Tests 14 and 15 fail, the first with `request 0 writes 1, and 10 are left for the prompt`. In `node experiments.mjs chunks`, a limit of 1,024 now makes the longest gap 1.1 s, worse than the 842 ms of no limit at all. A prompt of 50,000 tokens fills 48 passes in a row, and the writers get nothing until it's done.
3. **Plan for the prompt and forget the answer.** In `experiments.mjs`, change the three cache sizes in `pausing()` to one, `[2_000]`: room for the longest prompt, and nothing for its answer. The run stops with your `RangeError`, at request 8: ours says `request 8 needs more cache than the GPU has`. That request read its prompt, started its answer, and could never finish it.
4. **Send three times as much.** In `experiments.mjs`, change `perSecond: 12` to `perSecond: 36` in `batching()`. The best server writes less than two thirds more, 7,680 tokens a second instead of 4,684, because that's all it can do. The median wait goes from 25 ms to 8.6 s, and with a longer run it would keep growing. No scheduler fixes that. More GPUs do, or Chapter 28's load shedding.

## Check

**1. One GPU writes 205 tokens a second for one user, and over 6,000 for 64. Each token needs the same arithmetic. Where does the rest come from?**

<details><summary>Answer</summary>

From time the GPU spent waiting. For one user, a pass is nearly all fetching: the 16 GB of weights come out of memory in 4.8 ms, and one token's arithmetic takes 0.016 ms. Sixty-four users share that one fetch, and their arithmetic fits inside it. What they don't share is their caches, which is why the pass gets longer, from 4.9 ms to 9.8 ms, and each user slows down.

</details>

**2. Your product's system message is 3,000 tokens and starts with a request ID. What does that cost, and what's the fix?**

<details><summary>Answer</summary>

A block's key depends on every token before it. The ID is different every time, so no two prompts have the same first block, and nothing after it can be shared either: the server reads and stores all 3,000 tokens for every request. Move the ID to the end of the message, or leave it out, because the model has no use for it. What never changes goes first. (The current time, to the second, is a smaller mistake: prompts sent in the same second still share. In the lab's load of 10 a second, it makes the server read a third more prompt tokens, not four times as many.)

</details>

**3. Answers start fast and the median gap is 9 ms, but some users say the text freezes for a second now and then. What's happening, and what are two ways to fix it?**

<details><summary>Answer</summary>

Someone sent a very long prompt, and the server read all of it in one pass, together with everyone else's next token. Limit the tokens in a pass, so the prompt is read in chunks between tokens. Or read prompts on other GPUs and send the finished caches over. Look at the longest gap, or a percentile far out: the median can't show it. (Pauses are the other suspect. If the server reports many, its cache is too small for its users.)

</details>

**4. A model's weights are 75 GB, and your GPU has 80 GB. A teammate says it fits. What do you say?**

<details><summary>Answer</summary>

It loads, but it can't serve. With some memory kept for working buffers, there's little or nothing left for anyone's cache. Store the weights in fewer bits, or split every layer over two or more GPUs in one machine: each then holds half the weights, and most of what's added is room for users. Dividing the layers would also fit, but no answer gets faster, so it's mostly for models that outgrow a whole machine.

</details>

**5. "It has to work for a million users," says the product manager. Which three numbers do you ask for before you count GPUs?**

<details><summary>Answer</summary>

How often each person asks, which turns people online into questions a second. How long the prompts and answers are, which gives the memory each person takes and how long each answer is in flight. And how fast the answer must start and flow, the promise that limits how many can share a GPU. In the chapter's estimate, asking every 10 minutes instead of every 2 cuts the GPUs from 1,565 to 313.

</details>

## Hard problems

**1. A router that knows what's cached.** Run four copies, each with its own `createCache` and `serve`. Write your own version of `makeRequests`, because it gives everyone the same start: 1,200 requests, 60 a second, from 200 customers. Each customer has a 6,000-token system message of their own. Questions are 100 to 500 tokens, and answers 20 to 400. Split them over the copies in turn, then by a hash of the customer: hash the customer's number, as Chapter 20 hashes a key, and let the result choose the copy, so one customer always gets the same one. Then let one customer send half of all the requests. Done when your write-up compares prompt tokens read, and the first token's p50 and p99, for both ways of routing, and for a third of your own. With the busy customer, yours must do two things at once: read less than three quarters of the prompt tokens that taking turns reads, and keep its p99 under half of the hash's.

<details><summary>Answer</summary>

Routing in turn read 5.5 million prompt tokens in our run, and by the customer's hash 1.6 million, with a median first token of 70 ms instead of 9 seconds. But with the busy customer, the hash sent 714 of the 1,200 requests to one copy, and its p99 rose to 19 seconds. Taking turns kept its p99 at 6.9 seconds, but read 3.3 million tokens. The third way is a hash with a limit: count what each copy has been given, and when the chosen one has more than 1.25 times the average, take the next. It read 2.1 million tokens, with a p99 of 7.0 seconds, and the best median of the three: 145 ms, against 188 for the hash and 304 in turn. It's the bounded version of Chapter 20's consistent hashing.

</details>

**2. Separate GPUs for reading and writing.** Give four GPUs 1,500 requests, 15 a second: prompts of 100 to 4,000 tokens, every 20th of 30,000, and answers of 20 to 800. First, four that each do both, with `passTokens` of 1,024. Then one that only reads, one prompt after another, and three that only write; a finished cache travels between them at 50 GB a second. Done when a table shows both, the p99 gap of the second is under half of the first's, and you can say how many requests a second the reading GPU can take before it's the one that's full.

<details><summary>Answer</summary>

In our run the p99 gap fell from 34 ms to 10, and the median first token rose from 46 ms to 236, because one GPU reads everybody's prompts and they queue for it. The longest gap got worse, from 35 ms to 104: a cache of 30,000 tokens takes 79 ms to travel, and its reader waits for it between the first token and the second. An average prompt here is about 3,450 tokens. At 0.0162 ms each, that's 56 ms, so one GPU can read about 18 prompts a second at most, and long before that the queue grows. That's the price of this design: two groups to size, and the right split changes when people start pasting longer documents.

</details>

**3. Guess ahead.** Add speculative decoding to the arithmetic. A draft model with a tenth of the weights and a tenth of the cache writes 4 guesses, one small pass each. The big model then checks them in one pass of 5 tokens per user. If each guess is right with probability *a*, a round writes 1 + *a* + *a*² + *a*³ + *a*⁴ tokens on average. The first always counts, because the big model writes it, and each one after needs one more right guess: *a*² is the chance that the first two are both right. With *a* at 0.5, that's about 1.9 tokens a round. Done when you've found a load where it more than doubles each user's speed, and one where it makes everyone slower, and explained both with `passMs`.

<details><summary>Answer</summary>

For one user with 2,000 tokens and guesses right 80% of the time, the time per token falls from 4.9 ms to 2.0. With 750 users of 500 tokens each and guesses right half the time, it rises from 26.8 ms to 44.5. (More than about 750 don't fit, because the draft model's weights and caches need memory too.) The first load has idle arithmetic, so checking five tokens costs what one does. In the second, arithmetic already sets the pass's length, and three fifths of the checking is thrown away.

</details>

**4. The real thing.** Serve a small open model with vLLM on a free GPU notebook, such as Kaggle's. Start with the model in vLLM's [quickstart](https://docs.vllm.ai/en/latest/getting_started/quickstart.html), and load it with [`vllm bench serve`](https://docs.vllm.ai/en/latest/benchmarking/cli.html) at rising request rates until the first token's p99 climbs. If the notebook has two GPUs, try `--tensor-parallel-size 2`, which splits every layer over both. Done when your write-up has the table, names the rate where it broke, and compares one row with `passMs` for that GPU's memory speed. Check what the notebook offers first: this one wasn't run for the book.

**5. Design it.** In 60 minutes, on paper: an assistant that a million people have open at once, in three regions, with long documents pasted in by some. Use Chapter 39's template. Done when the doc has your `plan` numbers, a promise for the first token and for the gap, and at least two ways of handling the long documents, with the pros and cons of each. It must also say what happens when a region is lost, and what it all costs a month. Then review it with Chapter 39's rubric.

<details><summary>Answer</summary>

There's no single right design, but a strong one decides these in the open. Which number sizes it: memory for each user, or reading prompts, which wins when many paste documents. Whether long documents get GPUs of their own, so they can't slow the chats. How a request finds the copy that holds its prefix. What's refused first when it's full, and what the user sees then. And how much spare each region keeps to take another's users, which with three regions is half as much again.

</details>

## Write-up

In `notes/ch48.md`, write three things. First, one pass in your own words: what it fetches, what it computes, and which takes longest, the weights, the caches or the arithmetic, for 1 user, for 64, and for a full GPU. Second, your experiment tables, and your Mac's from Step 7, with one sentence under each on what surprised you. Third, your estimate for the feature you pitched in Chapter 47: the number that decides it, and the assumption you trust least.

## At work

For an AI feature at work that serves its own model, or could:

1. Find out what limits it when it's busy: memory for the cache, reading prompts, or writing. Its dashboards probably show the queue, the share of the cache in use, and the time to first token.
2. Read one of its prompts from the start, and find the first token that differs between users. Everything after it is read again for everyone.
3. Add a serving estimate to the design doc you wrote in Chapter 47: the crowd, the GPUs or the monthly bill, and what happens at twice the load.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names or capacity numbers. If you find one customer's text being shared with another's through a cache, raise it through your team's usual channel, never in this repo.
