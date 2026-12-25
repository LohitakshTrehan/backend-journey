# Plan: a new Chapter 48, "Serving models at scale"

**Status: approved by the owner and carried out on 2026-12-25.** Three things came out differently: the lab has its own `check.mjs`, because Chapter 25's knows only a web server's arithmetic; `createCache` comes half written, to keep the week to 8 to 10 hours; and `plan` takes an `efficiency`, because the arithmetic alone is a floor. The chapter, ERRATA and AGENTS.md hold what was built; the rest of this file is the plan as approved. The owner asked for the draft after a search of the book: it has nothing on batching requests for a model, on splitting one model across GPUs, or on a model serving a million users.

## 1. What changes, in short

- A new Chapter 48 ends Part V, right after Chapter 47. It takes one week, 8 to 10 hours.
- Chapters 48 to 60 become 49 to 61. Their text, order and labs stay the same.
- Everything after Part V moves one week. Parts I to IV don't move.
- The second audit in `prompts/audit-parts-5-6-rest.md` takes in the new chapter.

| Part | Chapters | Weeks | Hours in total | Finish by |
| --- | --- | --- | --- | --- |
| V · AI engineering | 40–47 → **40–48** | 51–61 → **51–62** | 70–90 → **78–100** | Mar 5 → **Mar 12, 2028** |
| VI · ML foundations, optional | 48–54 → **49–55** | 62–75 → **63–76** | 84–112, as now | Jun 11 → **Jun 18, 2028** |
| VII · Low-level design, optional | 55–60 → **56–61** | 76–84 → **77–85** | 56–74, as now | Aug 13 → **Aug 20, 2028** |

The core plan grows from 61 weeks to 62. The optional weeks stay at 23.

## 2. The new chapter

**The point:** a GPU spends most of its time reading the model's weights, and one read can serve many users at once. So the memory each user's conversation takes, more than arithmetic, often decides how many users one GPU can hold.

### Lesson

1. **You already know the other end.** One `requestAnimationFrame` callback collects many updates and paints once. A model server does the same with users.
2. **Where the time goes.** Chapter 40's prefill and decode again, now for many users, and why serving one at a time wastes the GPU.
3. **Batching.** One at a time, a fixed batch, then continuous batching, where a new request joins between two tokens.
4. **GPU memory.** Weights, then the KV cache for each user: how many fit. Cache blocks handed out like pages, a shared prefix stored once, 4-bit weights, models with fewer key-value heads, and what a server does when memory runs out.
5. **Latency.** Time to first token, time between tokens, and why a long prompt makes everyone else wait. Cutting the prompt into chunks, separate machines for prefill and decode, and speculative decoding.
6. **One model on several GPUs.** Full copies, splitting each layer, and splitting the layers between GPUs, with when each fits.
7. **A million users.** From users online to tokens a second to GPUs. Routing by prefix, limits and shedding (Chapter 28), and scaling when a new copy has gigabytes of weights to load first.
8. **Rent or run.** A hosted API against your own GPUs, with the costs of each.

Every option gets an example and its pros and cons, as in the rest of Part V.

### Lab: `labs/ch48-serving/`

Node, no dependencies and no GPU. The scheduler runs on simulated time, like Chapter 28's scaler, so every test gives the same result every time.

1. Work out the KV cache's bytes per token, and how many users fit in a GPU's memory.
2. Build a server that runs one request at a time, then fixed batches, and measure both.
3. Build continuous batching: requests join and leave between tokens.
4. Hand out the cache in blocks, share a common prefix, and pause a request when memory runs out.
5. Cut long prompts into chunks, and compare the time between tokens before and after.
6. Write the estimate for a million users, checked by Chapter 25's `check.mjs`.
7. On the Mac: send 1, 2, 4 and 8 questions at once to Ollama with `OLLAMA_NUM_PARALLEL` set, and record your own numbers.

Around 15 to 18 tests; the exact count comes from the finished lab. The starter must fail and the reference must pass, as everywhere.

**Then, as in every chapter:** Break it (three or four failures, with their exact output), five Check questions, a write-up, and an At work task: add a serving estimate to the pitch you wrote in Chapter 47.

**Hard problems:**

1. A router that sends requests with the same prefix to the same copy, without overloading it.
2. Prefill and decode on separate machines, in the simulator.
3. Speculative decoding in the simulator, and when it slows the server down.
4. vLLM on a free Kaggle GPU, with the model split across two GPUs if Kaggle still offers a pair.
5. A design drill through Chapter 39's kit: an assistant for a million people at once.

### Read alongside

Every page below loaded with its expected title on 2026-12-25. Papers and docs are read before the lesson quotes them.

- **Core, this week**
  - AlgoMaster AI Engineering: [Self-Hosting LLMs with vLLM and Ollama](https://algomaster.io/learn/ai-engineering/self-hosting-models) and [LLM Latency Optimization Techniques](https://algomaster.io/learn/ai-engineering/latency-optimization).
  - AlgoMaster animation: [KV Cache](https://algomaster.io/animations/ai-ml/ai-kv-cache).
  - Hugging Face: [Continuous batching from first principles](https://huggingface.co/blog/continuous_batching).
  - DDIA chapter 1, "Describing Performance", page 13-17, for percentiles (the range Chapter 44 cites).
- **Go deeper**
  - AlgoMaster: [Scaling LLM Apps: Queues and Rate Limits](https://algomaster.io/learn/ai-engineering/scaling-ai-applications), [LLM Caching: Semantic and Prompt Caching](https://algomaster.io/learn/ai-engineering/caching-strategies-for-llm-applications), and the [Quantization](https://algomaster.io/animations/ai-ml/ai-quantization), [Grouped Query Attention](https://algomaster.io/animations/ai-ml/ai-grouped-query-attention) and [Speculative Decoding](https://algomaster.io/animations/ai-ml/ai-speculative-decoding) animations.
  - Papers: [Orca](https://www.usenix.org/conference/osdi22/presentation/yu) (continuous batching), [PagedAttention](https://arxiv.org/abs/2309.06180) (vLLM), [Sarathi-Serve](https://arxiv.org/abs/2403.02310) (chunked prompts), [DistServe](https://arxiv.org/abs/2401.09670) (separate prefill and decode), [GQA](https://arxiv.org/abs/2305.13245) and [Speculative Decoding](https://arxiv.org/abs/2211.17192).
  - *How To Scale Your Model*, [All About Transformer Inference](https://jax-ml.github.io/scaling-book/inference/), and NVIDIA's [Mastering LLM Techniques: Inference Optimization](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/).
  - vLLM's docs: [Automatic Prefix Caching](https://docs.vllm.ai/en/latest/design/prefix_caching.html), [Optimization and Tuning](https://docs.vllm.ai/en/latest/configuration/optimization.html) and [Parallelism and Scaling](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html).
  - Jordan has no life and Stanford CS329Z, if a current video covers serving. Neither has been searched for this yet.

### Pictures

Five, in the house style of 2026-12-25, each checked in every state and reviewed by an agent that didn't build it:

1. **Fixed against continuous batching** (interactive): the same requests on both servers, token by token, with the idle slots showing.
2. **What fills the GPU** (interactive): weights and each user's cache, with sliders for users and conversation length.
3. **A long prompt stops everyone** (interactive): the same moment with the prompt whole, then in chunks.
4. **Three ways to use four GPUs** (interactive): full copies, split layers, layers divided between GPUs.
5. **A million users' path** (still): from the router to the copies, with the place each limit bites.

### What can't be checked here

- The sandbox has no GPU, so the chapter quotes no GPU speeds of its own. A quoted figure names its source and is labeled approximate.
- The Mac's numbers are the learner's own, as in Chapter 40. The Mac can't run one model across several GPUs: that part is explained and calculated.
- Hard problem 4 depends on what Kaggle offers when you reach it.

## 3. The exact edits, page by page

Each lands in the living doc first, then in `book/`.

### Start here

| Where | Now | After |
| --- | --- | --- |
| Intro | about 61 weeks | about 62 weeks |
| Roadmap title and alt text | then AI engineering by week 61 | then AI engineering by week 62 |
| Roadmap, Part V | Weeks 51–61 · Ch. 40–47; "fine-tuning, agents" | Weeks 51–62 · Ch. 40–48; "fine-tuning, agents, serving" |
| Roadmap, Part VI | Weeks 62–75 · Ch. 48–54 | Weeks 63–76 · Ch. 49–55 |
| Roadmap, Part VII | Weeks 76–84 · Ch. 55–60 | Weeks 77–85 · Ch. 56–61 |
| Timeline paragraph | the core plan takes 61 weeks | the core plan takes 62 weeks |
| Timeline table | rows V, VI and VII | as in section 1 |
| Contents paragraph | 60 chapters; week 62 to week 75; week 76 to week 84 | 61 chapters; week 63 to week 76; week 77 to week 85 |
| Tabs list | (40 to 47), (48 to 54), (55 to 60) | (40 to 48), (49 to 55), (56 to 61) |
| Contents table | rows 48 to 60 | the row below, then the same rows numbered 49 to 61 |
| Lab setup, GPU notebook | Chapters 52 and 53 | Chapters 53 and 54, and Chapter 48's Hard problem 4 |
| Lab setup, Maven | Part VII (Chapter 55) | Part VII (Chapter 56) |
| Before each chapter | rows "48 to 54" and "55 to 60" | a row for 48, then "49 to 55" and "56 to 61" |
| Working through the repo | 39, 40 and 48 to 60; Chapters 56, 58, 59 and 60 | 39, 40 and 48 to 61; Chapters 57, 59, 60 and 61 |
| Companions, DDIA | Chapter 54 | Chapter 55 |
| Companions, Google's ML course | Chapters 48, 49 and 51; Chapter 50 | Chapters 49, 50 and 52; Chapter 51 |
| Companions, Karpathy | Chapters 51 to 53 | Chapters 52 to 54 |
| Companions, 3Blue1Brown | Chapters 48 and 51 to 53 | Chapters 49 and 52 to 54 |
| Companions, Rules of ML | Chapter 54 | Chapter 55 |
| Companions, Kaggle | Chapters 52 and 53 | Chapters 53 and 54 |

The new contents row:

> | 48 | V | Serving models at scale | A model server's scheduler on simulated time: fixed, then continuous batching, with the KV cache in blocks; then the GPUs a million users need | DDIA ch. 1, page 13-17; AlgoMaster AI Engineering: Self-Hosting LLMs with vLLM and Ollama, LLM Latency Optimization Techniques | Not started |

The new "Before each chapter" row:

> | 48 | Nothing new | Ollama, for its last step | Alone, with your Chapter 25 lab for the estimate |

### Part V's page

- "Part V runs from week 51 to week 61" → "week 51 to week 62".
- After "It ends when you pitch an AI feature for your own product, built on what the chapters taught." comes: "Then its last chapter works out what serving that feature to a million people would take."
- A new table row: `48 · Serving models at scale | 8–10 | 62`.
- "Chapters 40, 41 and 43 to 45 run a little over a 6 to 8 hour week." → "Chapters 40, 41, 43 to 45 and 48 run a little over a 6 to 8 hour week."
- "Chapter 40's lab stands alone in `labs/ch40-llm/`" → "The labs of Chapters 40 and 48 stand alone, in `labs/ch40-llm/` and `labs/ch48-serving/`".
- The map stays: it draws the notes app, which Chapter 48 doesn't change.

### Part VI's and Part VII's pages

- Part VI: week 63 to week 76. Chapters 49 to 55 in weeks 63–64, 65–66, 67–68, 69–70, 71–72, 73–74 and 75–76.
- Part VII: week 77 to week 85. Chapter 56 in week 77, 57 in 78, 58 in 79–80, 59 in 81, 60 in 82–83 and 61 in 84–85.
- Every chapter number in their text goes up by one, and both maps get new numbers and new screenshots.

### Pointers in three chapters

- **Chapter 40,** after the paragraph that introduces the KV cache: "Chapter 48 works out how many users' caches fit on one GPU."
- **Chapter 54** (Transformers, now 53), in the "serving bottleneck" bullet: "(Chapter 48)" after "servers page it in blocks".
- **Chapter 28** stays as it is. Chapter 48 points back to it.

## 4. The renumbering

**The rule:** a chapter number from 48 to 60 goes up by one wherever it names a chapter, highest first, so 60 becomes 61 before 59 becomes 60.

**What it touches:**

- 13 doc tabs: their names and first headings. Links between tabs follow by themselves.
- 13 chapter files and 57 pictures in `book/`, 13 folders in `labs/`, and about 150 mentions in the text of 17 pages.
- Lab names inside `pyproject.toml`, `uv.lock` and `pom.xml`, comments in the labs, and the code blocks that quote them.
- `README.md`, `book/README.md`, `labs/README.md`, `tools/postprocess_book.py`, `tools/solution.mjs`, `tools/arm-test.sh`, `tools/stub_java.py` and `.github/workflows/part7-arm.yml`.
- `AGENTS.md`: the tab list, test counts, lab descriptions and promises.
- `prompts/audit-part-7.md` and its progress file, and the one mention in each of `audit-part-3.md` and `audit-part-4.md`.
- **`reference-solutions`:** the same 13 folders in `solutions/labs/`, its README, its copies of the ARM workflow and `arm-test.sh`, and the new lab's solution. It is still never merged into `main`.

**What a search and replace would get wrong**, so each is done by hand:

- `labs/ch53-transformer/data.py` picks its held-out chapters by file number. Its `"50-"` must become `"51-"`, and its test's file names with it, or the model would train on a chapter it should be tested on.
- `tools/solution.mjs` lists the chapters with sealed follow-ups, `[56, 58, 59, 60]`, and accepts chapters 1 to 60. They become `[57, 59, 60, 61]` and 1 to 61.
- Numbers that aren't chapters stay: Chapter 44's "53 questions", week numbers (section 3 lists them), page ranges, counts, and port 8054.

**What keeps the old numbers:** ERRATA's rows, AGENTS.md's dated decisions and progress entries, and the finished prompts and reports. They record what was true on their dates. ERRATA and AGENTS.md each get a line at the top of the affected section: "Entries before the renumbering of 2026-12-25 call Chapters 49 to 61 by their old numbers, 48 to 60."

**How it's checked:**

- A scan for any chapter number, folder or file name still on the old numbering, with each one left explained.
- Every Python and Java lab: the starter fails and the reference passes, with today's counts.
- `node tools/solution.mjs` for every chapter from 48 to 61.
- Every local link, quoted code block and picture; every tab exported identical to `book/`.
- `tools/check_gold.py`, and that the new chapter answers none of Chapter 44's off-topic questions.
- One ARM run, only if a Java lab's code changes. Renaming its folder doesn't count.

## 5. The audit prompt: `prompts/audit-parts-5-6-rest.md`

These edits land in the same commit as the new chapter, so the prompt never names a chapter that isn't there.

- **Title and first paragraph:** "the other ten chapters" → "the other eleven chapters". "Chapters 40, 42, 44 and 45 in Part V, and 48 to 53 in Part VI" → "Chapters 40, 42, 44, 45 and 48 in Part V, and 49 to 54 in Part VI".
- **A correction:** the prompt says none of its chapters cites DDIA. Chapters 42, 44 and 45 do, and so will 48. The sentence becomes: "Chapters 42, 44, 45 and 48 cite DDIA. Upload the PDF if you want those page ranges checked again."
- **The job,** a new paragraph:

> **Chapter 48, Serving models at scale, has never been audited.** It was added after this prompt was first written, and had only the review that every new chapter gets. So give it a first audit, not a second: its own technical reviewer, every claim and formula checked against the papers and docs it cites, every link opened, every Break it reproduced, and its pictures walked state by state.

- **Group A** becomes "Part V's other chapters", with a new bullet:

> **48, Serving models at scale:** the KV cache arithmetic against real model configurations; the scheduler's order when requests arrive, finish and run out of memory in the same step; blocks freed once and only once, shared prefixes included; a paused request losing no token; chunked prompts giving the same tokens as whole ones; time to first token and time between tokens measured from the right moments; and the estimate for a million users, unit by unit.

- **Groups B and C** take the new numbers: 53 and 54, then 49 to 52 and 40.
- **Reviewers:** "in group A, 42 alone, 44 with 45, and 48 alone".
- **What this audit can't close** gains: parallel requests to Ollama on the Mac, and vLLM on a Kaggle GPU.
- **The progress file** gains "Chapter 48: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed" under Group A, "48 alone" in its reviewers line, and the new numbers in Groups B and C.

## 6. The order of work

1. The renumbering, on both branches, checked as in section 4, then committed and pushed. Until step 3, the book has no Chapter 48.
2. The lab: reference, starter, tests, and wrong implementations the tests must catch.
3. The chapter in the living doc, with its pictures, exported to `book/`, and the audit prompt's edits.
4. Fresh reviews: one technical reviewer, one who reads as the owner will, and one for the pictures. Every finding is reproduced and fixed.
5. ERRATA, AGENTS.md, the indexes, and a report to the owner.

## 7. Choices made for you

Each is a recommendation. Say so if you want another.

| Choice | Picked | Instead of | Why |
| --- | --- | --- | --- |
| Place | The end of Part V | Before Chapter 47 | Chapter 47's code, tests and database files keep their numbers |
| Lab language | Node | Python or Go | The rest of Part V is in Node, and nothing here needs a library |
| Lab shape | A simulator, then your Mac | Renting a GPU | It's free, it gives the same result every time, and it shows the scheduler's own decisions |
| Length | One week, 8 to 10 hours | Two weeks | Splitting a model across GPUs is explained and calculated, not built |
