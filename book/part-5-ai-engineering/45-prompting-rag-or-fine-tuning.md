# 45 · Prompting, RAG or fine-tuning?

There are three ways to make a model do what a feature needs: tell it in the prompt, hand it the facts when it's asked, or change its weights, the numbers it computes with. You'll try all three on two tasks, answering questions from this book and turning a note into strict JSON, and see that each one fixes a different kind of problem.

## You already know the other end

You've made the same choices for years, about data and behavior in a frontend.

| You know | In this chapter |
| --- | --- |
| Props and config: change what a component does per use, no rebuild | A prompt: change what the model does per call |
| A Storybook story that shows the pattern to copy | Few-shot examples in the prompt |
| A JSON schema or TypeScript types at an API boundary | Structured output: the reply held to a schema |
| Fetching data when the page renders, not bundling it | RAG: the facts fetched for each question |
| Shipping a whole dataset in the bundle | A long prompt: the whole document, every call |
| Compiling defaults into the build: fast at runtime, slow to change | Fine-tuning: behavior trained into the weights |
| A senior engineer's reviews that teach a junior the house style | Distillation: a big model labels examples for a small one |
| A test that reads its expected value from the code it tests | Contamination: the eval's questions in the training data |

## Two kinds of problem

A feature asks a model for two different things, and they need different fixes.

- **Knowledge:** facts the model must state, such as "Cloud Run waits 10 seconds after SIGTERM". The model either has them in front of it or it doesn't; a model that doesn't will often invent an answer that sounds right.
- **Behavior:** how it answers, such as replying with one JSON object and nothing else, using only the tags in a list, or writing in your product's voice. The model may know how, and still not do it reliably.

Prompting can steer behavior, and can carry a little knowledge. RAG and long prompts carry knowledge, fetched or pasted in at question time. Fine-tuning changes behavior well, and knowledge badly. A 2023 study compared RAG with unsupervised fine-tuning, which trains on the documents' own text. RAG did better, for facts the model had seen in *pretraining* (Chapter 40's first round of training, on trillions of tokens) and for new ones, and a model learned a new fact from fine-tuning far better when it saw the fact stated many ways. This chapter fine-tunes on questions and answers written from each passage, rather than on the passages' text (Hard problem 3 adds the many restatements the study recommends). It tries both kinds of problem on two tasks: the knowledge task is Chapter 44's 53 questions about the book, and the form task turns a free-text note into JSON.

| Option | Example | Pros | Cons |
| --- | --- | --- | --- |
| Zero-shot prompt | "Turn the note into JSON with these keys" | Free to change, works with any model | The model may not follow it every time |
| Few-shot prompt | The same, after three worked examples | Shows the format instead of describing it | Every call pays for the examples, in tokens and time |
| Structured output | The server holds the reply to a JSON schema | Parses unless cut off at the token limit; no wasted calls | Only the schema's rules; not every server or model offers it |
| Long prompt | The chapters the answer is in, then the question | No retrieval to build; the model sees the context around each fact | Costs and reads the whole text on every call; needs a big context window |
| RAG | Chapter 43: five passages, then the question | Fresh facts, cited, at a fraction of a long prompt's tokens | Retrieval can miss; more moving parts |
| Fine-tuning (by LoRA, a cheap way explained below) | A small model trained on 500 labeled notes | Consistent behavior from a small, cheap, fast model | Needs data and training runs; poor at new facts; must be redone for a new base model |

## Prompting, before anything else

Prompting is the first thing to try, because a prompt is free to change and to roll back. Three techniques matter here.

**Zero-shot.** The instructions alone. A *shot* is a worked example, and here there are none. The form task's prompt, `FORM_SYSTEM`, names the three keys, says what goes in each, and says how to resolve "tomorrow" or "March 14" against today's date; the user's message gives today's date, the user's tags, each with what it's for, and the note. Models follow it unevenly: in the sandbox, every model, E4B included, wrapped its JSON in a Markdown fence, and a 1B model also added tags that aren't in the list and got dates wrong.

**Few-shot.** The same instructions, then a few worked examples as earlier turns of the conversation: a note as the user's message, and its correct JSON as the assistant's. Examples show the format more precisely than any description, and they show the hard cases, such as a note with two dates or none. The cost is input tokens on every call: the form task's three examples, each with its own copy of the tag list, add about 740 tokens to a prompt of about 350.

**Structured output.** The server can hold the model's reply to a JSON schema. At each step of generation, it allows only the tokens that keep the output valid: after `{"tags": [`, only a quote or a closing bracket, then only the tags the schema's `enum` lists. This is constrained decoding, and it works on Chapter 40's sampling step: the tokens the schema forbids get a probability of 0 before one is drawn. OpenAI's API calls it `response_format`, and the servers that copy its API (Ollama's `/v1`, llama.cpp's server, and vLLM, which serves models to many users at once) accept it; Gemini's API takes a response schema; Ollama's own API takes `format`. A schema guarantees the reply parses and has the right shape. It can't say "sorted". JSON Schema has a `date` format, but a server that supports it, such as llama.cpp's, checks the shape and not the calendar: 2027-02-30 passes. And a schema can't make the content right: a model forced into valid JSON can still put the wrong date in it. So the reply is still validated, as the form task's `validateNote` does.

In the picture, a reply is about to name its first tag. `bills` can't be written, because it isn't on the user's list, but `health` can, and it's wrong. Press **Next** to see that, or **Back** twice to start from an empty reply.

![A schema bans what breaks the shape, and lets through what's wrong](../images/ch45-schema.png)

*[Click here to play with this interaction](../assets/ch45-schema/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#641c1c13-083a).*

The lesson for the form task: try zero-shot, then few-shot, then a schema, and measure each. The experiment below does exactly that. Chapter 47 then ships the task as the notes app's suggestion feature: a title, tags and dates proposed for a note, for the user to accept.

## Long prompts: the whole document, every time

If the facts fit in the context window, you can skip retrieval and paste them in. Gemma 3 1B reads up to 32,768 tokens, Gemma 4 E2B 128K, and many Gemini models a million or more, which holds this whole book: 518,643 tokens by Gemma 3's tokenizer, as of Chapter 44.

The long way in the experiment puts the chapter that holds a question's answer in front of it: 6,000 to 17,500 tokens, about 9,000 for the middle question. That's a best case for long prompts: it assumes you already know which chapter to paste, which is retrieval's job, and it pastes no more than that chapter. For an off-topic question, which has no such chapter, it pastes the chapter retrieval ranked first.

Long prompts trade retrieval's failures for three costs:

- **Tokens.** Every question pays for the whole text. Chapter 40's arithmetic applies: 9,000 input tokens at Gemini 3.1 Flash-Lite's $0.25 per million (December 2026) is about 0.23 cents a question, against 0.05 cents for a RAG prompt of 2,000.
- **Time.** The model reads every token before it writes one. Reading is faster than writing (Chapter 40 measured E2B reading about 337 tokens a second on the sandbox's CPU, and writing about 8), but 9,000 tokens is still about 27 seconds there before the first word of the answer.
- **Attention.** Models use the start and the end of a long context better than the middle, and a fact buried in 9,000 tokens can be missed; the paper that measured this called it "lost in the middle".

Prompt caching softens the first two: a provider that has seen the same prefix recently charges less for it and reads it faster (Chapter 40's cached input tokens). It helps when many questions share one long document, as they would for a single contract or manual; it helps less here, where each question pastes different chapters.

## Fine-tuning: changing the weights

Fine-tuning continues a model's training on your examples. Each example is a conversation whose last turn is the answer you want; training nudges the weights so that, given the earlier turns, that answer becomes more likely. How the nudge is computed, gradient descent on the loss, is Part VI's subject; here it's enough to know the *loss*: how surprised the model is by each token of the right answer, on average.

The surprise at one token is its log probability (Chapter 40) with the sign turned around: 0 when the model was certain of it, and larger the less likely it thought it. The form task below starts at a loss of 3.47, which means that a typical right token got about a 3% chance. It ends at 0.19, about 83%.

Training lowers the loss on the training examples. You also watch it on examples held out of training, the *validation set*, to see whether the model learned the pattern or only memorized the examples.

Training takes more memory than answering does. For each weight it changes, it works out a *gradient*: how much the loss would move if that weight moved a little. Then an *optimizer*, the code that turns gradients into changes, nudges the weight. Adam, the usual one, also remembers two running averages for each weight, one of its gradients and one of their squares.

A model keeps its weights in *matrices*: grids of numbers, in rows and columns. The ways to fine-tune differ in what they change:

| Option | Example | Pros | Cons |
| --- | --- | --- | --- |
| Full fine-tune | Every one of Gemma 3 1B's billion or so weights | The most capacity to change | Memory for the weights, their gradients and the optimizer's state (Adam keeps two running averages per weight): several times the model's size; a full copy of the model per task |
| LoRA | Two small matrices beside each chosen weight matrix, about 4 million numbers in all | Trains on a laptop; the result is a file of about 16 MB, swapped in at load time | Less capacity than a full fine-tune; one more file to version |
| QLoRA | LoRA on a base model stored in 4 bits | A bigger model fits in the same memory | Slower steps; a little quality lost to the 4-bit base |
| Hosted fine-tuning | Supervised tuning for Gemini on Google Cloud (the platform that was called Vertex AI until 2026) trains on your uploaded data | No hardware | Your data leaves; the model lives with the provider, who can end the service: the Gemini API stopped offering it in 2025, and OpenAI closed its self-serve fine-tuning API in December 2026 |

**LoRA**, for low-rank adaptation, is what this chapter uses. A weight matrix W in a layer is, say, 1,152 numbers by 6,912: 1,152 rows of 6,912. The layer takes in a vector x of 6,912 numbers, and each row's dot product with x (Chapter 42) gives one of the 1,152 numbers that come out. That's written W·x. A full fine-tune would learn a change to every one of W's 8 million numbers. LoRA learns the change as the product of two thin matrices: B, 1,152 by r, and A, r by 6,912, with a *rank* r of 8. At rank 1, B is one column and A is one row, and their product is a multiplication table: a column of 1 and 2 with a row of 3 and 4 makes the grid 3, 4 over 6, 8. A higher rank adds up that many such grids. At rank 8, that's 64,512 numbers to learn instead of 8 million, and the layer computes W·x plus a scaled B·A·x. Training changes only A and B; W stays *frozen*, as it was. All the pairs of A and B together are called an *adapter*, which has nothing to do with Chapter 41's adapters, the modules that call a model's API. A *linear layer* is one multiplication by a weight matrix, and a *block* is one of Chapter 40's layers: attention, then a small network, each with a few linear layers inside. Across every linear layer of the last 16 of Gemma 3 1B's 26 blocks, that's about 4.0 million trainable numbers, 0.4% of the model. B starts at zero, so before training the adapter changes nothing.

![LoRA learns the change to W as two thin matrices, B times A](../images/ch45-lora.png)

The input reaches the output two ways: through W as before, and through A and B, whose result is scaled and added. Only the thin path learns.

How can so few numbers change 8 million? Each row of B·A is a mix of A's rows, and the rank is how many rows there are to mix. Try **Rank 1**, **Rank 2** and **Rank 3** on a toy W, with the scale left out.

![Two thin matrices change every number, but not freely](../images/ch45-rank.png)

*[Click here to play with this interaction](../assets/ch45-rank/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#641c1c13-083a).*

**QLoRA** stores the frozen W in 4 bits while A and B train as 32-bit floats. On a Mac, MLX trains a LoRA on a 4-bit model this way: `mlx-community/gemma-3-1b-it-qat-4bit` is Gemma 3 1B quantized with *quantization-aware training*. Google trained the model a little longer while imitating the rounding to 4 bits, so it learned weights that survive the rounding, and the 4-bit model loses little against the 16-bit one.

Training goes in *steps*. Each one takes a few examples, a *batch*, works out their average loss and its gradients, and moves the adapter's numbers once. The settings that matter, with the values the lab uses:

| Setting | Lab's value | What it does |
| --- | --- | --- |
| Rank | 8 | The thin matrices' width: more capacity, more memory |
| Scale | 20 | How strongly the adapter's output is added (MLX's default; Hugging Face's PEFT library, for *parameter-efficient fine-tuning*, sets it through a number called alpha, with alpha divided by rank equal to MLX's scale) |
| Layers | The last 16 of 26 | Which blocks get adapters |
| Learning rate | 1e-4 | How far each step moves the adapter's weights |
| Batch size | 4 | Examples per step |
| Iterations | 200 for the form task, about 1.7 passes over its 482 examples; 1,120 for the knowledge task, one pass over its 4,486 | Steps; with batch size and the data's size, how many epochs (passes over the data) |
| Mask the prompt | On | Count the loss on the answer only, not on the instructions, which every example repeats |

Too many epochs on too little data, and the model overfits: training loss keeps falling while validation loss rises, and the model starts repeating its training answers word for word. A learning rate too high fails sooner: each step overshoots, and the loss can rise from the first steps. Watch validation loss, and keep the adapter from the step where it was lowest: training saves one every so many steps, so that's a file to copy (Step 5 shows how). The lab's learning rate came from a pilot: 30 steps at each of 1e-5, 1e-4, 1e-3 and 1e-2, keeping the one whose validation loss was lowest at the end (Break it 4 shows what the others did).

## Where training data comes from

A fine-tune is only as good as its examples, and they come from four places:

| Source | Example | Pros | Cons |
| --- | --- | --- | --- |
| Written by hand | You label 300 notes | The best quality | Slow, and you can't write thousands |
| From your product's logs | Notes users corrected by hand | Real inputs, real corrections | Needs users, their consent and cleaning; private data |
| Generated by a model | A model writes questions about each chunk of the book | Thousands, fast | The model's mistakes become training data |
| Distillation | A big model, the *teacher*, labels inputs, and a small one, the *student*, learns from its labels | A small model that behaves like a big one on one task | The student learns the teacher's mistakes; check the teacher's labels by hand first |

Check the teacher's terms before you distill: some providers forbid training other models on their outputs. Gemma 4, the lab's teacher, is under the Apache 2.0 license, which puts no limit on training with its outputs. Gemma 3, the student, is under Google's Gemma Terms of Use: a fine-tune of it is a Model Derivative, and so is a model trained on Gemma 3's outputs to perform like it. Either way, the terms' use restrictions travel with the new model.

The lab uses the last two. For the knowledge task, Gemma 4 E4B wrote up to three questions with answers for each of the book's 1,584 chunks of prose, 4,719 pairs in all. Sixty more questions the book doesn't cover, each answered "The book doesn't cover that.", teach the fine-tune to refuse. For the form task, the notes are synthetic, made from templates by a seeded generator, so they're public and can go to any model; E4B labels the training notes (distillation), and the test notes are scored against the truth the generator knows.

A teacher is only as consistent as its instructions. The sandbox's first labeling run gave E4B the tag list as bare names, and its tags matched the generator's on 96 of the 500 labels that passed validation. It tagged 249 notes urgent because they had a deadline, filed tax papers under work, and left "family" off a pet's trip to the vet. Nothing it was told said otherwise, so a student trained on those labels would learn the teacher's guesses. Each tag now comes with what it's for, as a user would describe it ("urgent: only when the note itself says it's urgent or ASAP"), and the teacher's tags matched the generator's on 329 of the 532 labels that passed validation; 274 matched in every field. Most of what's left is the teacher's own mistakes, such as leaving "urgent" off 87 notes that say it: the reason to read a sample of its labels by hand. Write down what each label means before anyone, person or model, writes labels.

**Contamination** is the trap. If the training data holds the eval's own questions, the fine-tuned model can answer them from memory, and the eval measures recall of the test, not skill. It happens by accident: a model asked to write questions about a passage can write the same question a person wrote for the eval. So the lab's `contaminated` compares every training question with every eval question, by word n-grams: runs of n words in a row, case and punctuation ignored. Two questions that share a run of 6 words are near copies, and the training pair is dropped. A new question about the same fact, in other words, is kept: teaching the fact is the point, and a user's question won't match the eval's word for word either. When either question has fewer than 6 words, the pair is compared at the shorter one's length.

Word n-grams are one way to catch a copy. There are others:

| Check | Example | Pros | Cons |
| --- | --- | --- | --- |
| Exact match | The training question equals an eval question, after case and spaces | Trivial, no false alarms | Misses any reworded copy |
| Word n-grams | The lab's: 6 words in a row in common | Cheap; catches near copies | Misses a paraphrase; a common phrase can drop a good pair |
| Embedding similarity | Chapter 42's cosine similarity above a threshold, such as 0.9 | Catches paraphrases | An embedding model to run; the threshold needs tuning by hand |
| An LLM decontaminator | A model asked "is this the same question as that one?" | Catches the rephrasings the other checks miss | A model call per pair checked; its own mistakes |

Split training data from validation data by its source, not by the example: the three pairs from one chunk are near copies of each other, and with one in training and its sibling in validation, validation loss would fall for the wrong reason. The lab's `splitByGroup` sends every pair from a chunk to the same side.

## Training on a laptop, and serving the result

**MLX** is Apple's array library for Apple silicon: it does arithmetic on large grids of numbers, on the Mac's CPU and GPU. Its companion `mlx-lm` adds training and serving for language models. On a Mac with an M1 and 16 GB, a LoRA on a 1B 4-bit model fits comfortably; Gemma 4 E2B's would be tight, which is why it's Hard problem 1. MLX needs macOS 15 or later and a *native* Python 3.11 or later, one built for the Mac's ARM processor rather than for Intel's.

Training reads a folder with `train.jsonl` and `valid.jsonl`, one conversation a line, and writes an adapter to a folder:

```bash
mlx_lm.lora --model mlx-community/gemma-3-1b-it-qat-4bit --train --data finetune/data/form \
  --mask-prompt --num-layers 16 --batch-size 4 --learning-rate 1e-4 --iters 200 \
  --steps-per-eval 50 --save-every 50 --adapter-path finetune/adapters/form
```

`mlx_lm.server` then serves the base model with the adapter applied, in OpenAI's chat format:

```bash
mlx_lm.server --model mlx-community/gemma-3-1b-it-qat-4bit --adapter-path finetune/adapters/form --port 8080
```

That format is why the lab adds `models/openai.mjs`: one module reaches `mlx_lm.server`, llama.cpp's `llama-server`, vLLM, LM Studio (a desktop app that runs models) and Ollama's `/v1` routes. It has the same `stream` as Chapter 41's adapters, so any route or eval can take it; this chapter's commands choose it through `finetune/model.mjs`. One trap: `mlx_lm.server` applies `--adapter-path` only to requests that name the model `default_model`. A request that names the base model by its path gets the base model, without the adapter, and no error. The lab sets `MODEL_NAME=default_model`, and `MODEL_LABEL` to the name its reports should show.

Two other routes for a fine-tuned model, and why the lab doesn't take them:

- **Ollama.** It imports GGUF files (Chapter 40's one-file format), and safetensors (Hugging Face's file format for weights, which MLX's adapters use too) for some architectures. `mlx_lm.fuse` adds an adapter's changes into the base model's own weights, which makes one ordinary model of the two. But its `--export-gguf` writes GGUF only for unquantized Llama, Mistral and Mixtral models, and Ollama 0.40 refused to import Gemma 3 1B from safetensors (`unsupported MLX architecture: Gemma3ForCausalLM`).
- **A free GPU.** Google Colab and Kaggle notebooks give free GPU time, enough for a LoRA on a bigger model, or a full fine-tune of a small one, with Hugging Face's PEFT library (Hard problem 5). Only public data can go to someone else's notebook, and the free time runs out, so the lab trains on your own machine.

The book's own runs didn't use MLX, which needs Apple silicon for real speed: in the sandbox, on a CPU, MLX trained at 1 to 3 tokens a second. They used Hugging Face's PEFT, with the same recipe (the same data, rank, scale, layers, learning rate, batch size, iterations and prompt masking) on `unsloth/gemma-3-1b-it`, a copy of Gemma 3 1B in 16 bits that downloads without first accepting Google's license on Hugging Face (the license still applies). Your MLX numbers will differ in speed, and a little in quality, since your base is 4-bit: record them in your write-up.

The form task's results, from the sandbox: Gemma 3 1B prompted three ways and fine-tuned, beside Ollama's build of the same model and Gemma 4 E2B and E4B, on the 100 test notes, every one at temperature 0. "Valid JSON" means that the reply parses. "Valid object" means that it also keeps the rules: exactly the three keys, a title of at most 8 words, tags from the list, and real dates in order. Neither says that the content is right. "All right" needs a valid object with every field right, the title included: it must name what the note is about. "Past the fence" scores the same replies with a Markdown fence around the whole reply read past, much as Chapter 47's `parseObject` will in production:

| Model | Valid JSON | Valid object | Tags | Dates | All right | All right past the fence | Median time (s) | Tokens in |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Gemma 3 1B, zero-shot | 0% | 0% | 0% | 0% | 0% | 0% | 6.0 | 35,474 |
| Gemma 3 1B, few-shot | 100% | 80% | 9% | 38% | 6% | 6% | 3.9 | 109,374 |
| Gemma 3 1B, fine-tuned | 100% | 95% | 63% | 66% | 32% | 32% | 3.6 | 35,474 |
| gemma3:1b on Ollama | 0% | 0% | 0% | 0% | 0% | 0% | 5.8 | 35,874 |
| gemma3:1b with the schema | 99% | 83% | 0% | 5% | 0% | 0% | 4.8 | 35,874 |
| Gemma 4 E2B | 0% | 0% | 0% | 0% | 0% | 20% | 8.0 | 35,874 |
| Gemma 4 E4B, the teacher | 0% | 0% | 0% | 0% | 0% | 55% | 10.2 | 35,874 |

What the rows say:

- **"JSON only" never worked on its own.** Every zero-shot model wrapped every reply in a fence. Examples fixed the form (few-shot: 100% valid JSON), and so did the schema (99%), but neither fixed the content. Zero-shot, the base 1B put 6 to 8 tags on a note, some of them not in the list. Held to the list by the schema, it still chose 7 of the ten, where the truth averages 1.7. Few-shot brought it down to 2.3 a note, and only 9% of notes got the right ones.
- **The fine-tune fixed the form, and improved the content.** It wrote bare JSON every time, chose 1.5 tags a note on average, and got 32% of notes all right, ahead of E2B's 20% even with E2B's fence read past. It was also the fastest of the three rows on the same server (3.6 seconds at the median, against few-shot's 3.9 and zero-shot's 6.0), with a third of the few-shot prompt's tokens.
- **It still trails its teacher.** Past its fence, E4B got 55% of notes all right, close to how often its training labels matched the truth (52%). A student learns the teacher's habits and mistakes, and learns them imperfectly: the fine-tune's misses were mostly tags (63% right) and dates (66%), two of them dates that don't exist, 2027-01-32 and 2027-01-35.

Training took 19 minutes in the sandbox, at about 290 tokens a second on 4 CPU cores. Validation loss fell from 3.47 to 0.19 and was still falling at step 200, so the last step was also the best, and the adapter is a 16 MB file. The times in the table aren't comparable across rows run on different servers: the Gemma 3 1B rows ran on a small server built on Hugging Face's transformers library, the rest on Ollama.

The knowledge task's results: Chapter 44's 53 questions answered each way, graded by the correctness judge (E4B at temperature 0). Correct and partly are shares of the 45 answerable questions; the 8 off-topic ones should be refused. In the RAG rows, retrieval found nothing good enough for any off-topic question, so no model was asked them, and their median times count those quick refusals:

| Way | Model | Correct | Partly | Answerable refused | Off-topic refused | Median time (s) | Tokens in, on average |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Plain prompt | Gemma 3 1B | 13% | 9% | 11% | 38% | 3.9 | 74 |
| Plain prompt | Gemma 3 1B, fine-tuned | 4% | 7% | 2% | 88% | 2.0 | 74 |
| Long prompt | Gemma 3 1B | 49% | 18% | 0% | 50% | 17.9 | 9,592 |
| RAG | Gemma 3 1B | 53% | 7% | 0% | 100% | 6.3 | 1,262 |
| RAG | Gemma 3 1B, fine-tuned | 62% | 7% | 0% | 100% | 5.2 | 1,262 |
| Plain prompt | Gemma 4 E2B | 18% | 7% | 67% | 100% | 5.0 | 78 |
| RAG | Gemma 4 E2B | 91% | 4% | 0% | 100% | 11.0 | 1,266 |

The chart draws the Correct column. Compare the hollow dots first: fine-tuning alone didn't raise the score. Then follow each line to its blue dot.

![Every model jumped when it had the sources](../images/ch45-sources.png)

What the rows of the table say:

- **The fine-tune learned the book's voice, not its facts.** Asked plainly, it answered in one confident sentence, with a number where the book has one. The number was usually wrong: a new TCP connection "can send up to 1,024 packets" (the book says about 10), and Cloud Run "waits 100 ms" (10 seconds). It got no more right than the base model: 2 of 45 against 6, a gap no bigger than the one called chance below. Its validation loss fell from 6.7 to 2.4 in the first 200 steps, and only to 2.3 in the next 800. At 2.3, a typical right token still gets only about a 10% chance: the facts in the answers stayed hard to predict. What it did learn was a behavior, refusing a question the book doesn't cover (7 of 8, against the base model's 3), which the 55 refusals in its training set showed it (the other 5 of the 60 went to validation).
- **Without sources, a small model guesses.** The base 1B refused few of the questions it couldn't answer, and guessed instead, naming the winner of a football final the book never mentions. E2B, a bigger model, mostly refused instead, two thirds of the answerable ones: honest, though it still got only 18% right.
- **Sources did the work.** RAG took the 1B model from 13% to 53%, and E2B from 18% to 91%. The fine-tune plus RAG got 62%, 4 questions of 45 ahead of RAG alone (10 questions improved and 6 got worse): few enough to be chance (Check 4). If each of those 16 changes were a coin flip, a split at least as uneven as 10 to 6 would come up about 45% of the time. So it's no evidence that fine-tuning for facts pays.
- **The long prompt cost more for no more.** It got 49% right against RAG's 53%, 2 questions apart, while it read about 9,600 tokens a question, nearly eight times RAG's, and took nearly three times as long at the median. Given an off-topic question and the chapter retrieval ranked first, it refused only half the time: the 1B model found something to say. It did get the most answers partly right, 18%.

Knowledge training took 54 minutes on the same CPU, 1,120 steps at about 154 tokens a second; the best validation loss came at step 1,000, the adapter served here. The judge wasn't calibrated against a person's labels, and it's also the model that wrote the training answers, so treat a difference of a few questions as noise, and only the large ones as findings.

## Choosing

| If the problem is | Try first | Then | Avoid |
| --- | --- | --- | --- |
| Facts the model doesn't have, that change | RAG | A long prompt, for a few documents asked about often, with caching | Fine-tuning: stale on the next edit, and weak at facts |
| One document, asked about many times | A long prompt, cached | RAG, once it no longer fits or costs too much |  |
| A format the model gets wrong | Zero-shot, then few-shot, then a schema | Fine-tuning, when the prompt is long and the volume high | A bigger model, before measuring a cheaper fix |
| A big model's quality at a small model's cost | Distillation: the big one labels, the small one learns |  | Shipping before checking the teacher's labels |
| Tone, style or a narrow skill | Few-shot | Fine-tuning |  |

Measure each step with an eval, as Chapter 44 built and this chapter's two tasks do. The cheapest change that passes the eval wins.

A fine-tune that holds facts is derived data, like a search index or a cache: built from a source, it goes stale when the source changes, and has to be built again (Ref: DDIA: chapter 12 page 490-494). RAG reads the source at question time, so an edit counts at once.

## Read alongside

**Core, this week:**

- **DDIA** chapter 12, "Combining Specialized Tools by Deriving Data", page 490-494: a fine-tune is data derived from the book, like a search index.
- **AlgoMaster** AI Engineering: [What is RAG?](https://algomaster.io/learn/ai-engineering/what-is-rag), for its "Three Approaches to Grounding Models" and "When RAG Is Not the Right Choice"; [Anatomy of an Effective Prompt](https://algomaster.io/learn/ai-engineering/anatomy-of-an-effective-prompt), on few-shot examples; and [Structured Output from LLMs](https://algomaster.io/learn/ai-engineering/structured-output-from-llms). The course has no lesson on running a fine-tune: the newsletter's [How LLMs are Actually Trained](https://blog.algomaster.io/p/how-llms-are-actually-trained) shows where LoRA fits.
- **Stanford CS329Z:** "Optimization" ([slides](https://web.stanford.edu/class/cs329z/slides/lecture09.pdf), [video](https://www.youtube.com/watch?v=e_m99aR7_3Q)), on changing the prompt against changing the weights.
- **Papers:** [Fine-Tuning or Retrieval? Comparing Knowledge Injection in LLMs](https://arxiv.org/abs/2312.05934), a comparison like this chapter's, with unsupervised fine-tuning, and [LoRA: Low-Rank Adaptation of Large Language Models](https://arxiv.org/abs/2106.09685).
- **Free:** MLX's [LoRA guide](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/LORA.md), for the lab's commands, and Google's [Fine-tune Gemma 4 models](https://gemma.ai/tuning/), whose "RAG, LoRA, or full fine-tuning" section makes the same choice.

**Go deeper:**

- **Stanford CS329Z:** "What Data Do Agents Need?" ([slides](https://web.stanford.edu/class/cs329z/slides/lecture11.pdf), [video](https://www.youtube.com/watch?v=HbgZFwWj4vY)) and "Data Selection & Quality" ([slides](https://web.stanford.edu/class/cs329z/slides/lecture12.pdf), [video](https://www.youtube.com/watch?v=y2cwbmOy12U)).
- **Papers:** [QLoRA](https://arxiv.org/abs/2305.14314); [Does Fine-Tuning LLMs on New Knowledge Encourage Hallucinations?](https://arxiv.org/abs/2405.05904); [Lost in the Middle](https://arxiv.org/abs/2307.03172), on long prompts; [Rethinking Benchmark and Contamination for Language Models with Rephrased Samples](https://arxiv.org/abs/2311.04850), on what n-gram checks miss; [Distilling the Knowledge in a Neural Network](https://arxiv.org/abs/1503.02531); and [RAFT](https://arxiv.org/abs/2403.10131), on fine-tuning a model to answer from retrieved passages.
- **Free:** Hugging Face's [PEFT LoRA reference](https://huggingface.co/docs/peft/package_reference/lora), the library the book's own runs used, and the smol course's [LoRA and PEFT](https://huggingface.co/learn/smol-course/unit1/3a); Google's [Fine-tune Gemma 4 with LoRA and QLoRA](https://gemma.ai/tuning/qlora/), on a GPU. Also MLX's [server guide](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/SERVER.md); Ollama's [Structured Outputs](https://docs.ollama.com/capabilities/structured-outputs) and OpenAI's [Structured model outputs](https://developers.openai.com/api/docs/guides/structured-outputs); the [Gemma Terms of Use](https://gemma.ai/resources/terms/); and Google Colab's [FAQ](https://research.google.com/colaboratory/faq.html), for free GPU time.

## Lab

The lab adds `models/openai.mjs` and a `finetune/` folder to the notes app from the end of Chapter 44: the adapter for OpenAI's format, the training data for both tasks, and the commands that build the data, score the form task and run the comparison. It needs no new package, and its tests need no database or model, only a fake server that speaks OpenAI's format:

```bash
cp -R starters/ch45/. notes-app/
cd notes-app
node --test test/ch45.test.mjs
```

14 of the 15 tests fail at the start; the one that passes checks `chaptersFor`, which is complete. The starter has these files:

- `models/openai.mjs`: `stream`, which you write
- `finetune/data.mjs`: `ngrams`, `contaminated` and `splitByGroup`, which you write; `chatExample` and `writeJsonl`, complete
- `finetune/form.mjs`: `validateNote` and `scoreNote`, which you write; the prompt, the examples and the schema, complete
- `finetune/compare.mjs`: `plainPrompt` and `longPrompt`, which you write; the rest of the knowledge comparison, complete
- `finetune/knowledge.mjs`, `synth.mjs`, `make-form.mjs`, `eval-form.mjs`, `correct.mjs`, `model.mjs` and `report.mjs`: complete
- `finetune/data/knowledge/pairs.jsonl` and `finetune/data/form/labels.jsonl`: the pairs and labels E4B wrote in the sandbox, so you can skip hours of generation
- `test/ch45.test.mjs` and `test/fake-openai-server.mjs`: 15 tests, and the fake

### Step 1: an adapter for OpenAI's format

Write `stream` in `models/openai.mjs`. It's Chapter 41's Gemini adapter with a different event shape: each event's data is a chunk with a `delta`, the usage comes in its own chunk near the end, and the stream ends with the literal data `[DONE]`:

```js
    // POSTs to /v1/chat/completions with stream: true, stream_options.include_usage true, max_tokens set
    // to maxTokens, the system message first, temperature and reasoning_effort if there are any (the
    // call's, else the adapter's), and response_format if one is given (a JSON schema the server must
    // hold the reply to, where it supports one). Yields { type: 'text', text } for each
    // non-empty delta.content (never a delta's reasoning: that's thinking, not the answer), then one
    // { type: 'done', usage, finishReason } when the "data: [DONE]" event arrives. usage comes from the
    // chunk that has one (its choices are empty), the last if several do: inputTokens is prompt_tokens,
    // cachedInputTokens prompt_tokens_details.cached_tokens, thinkingTokens
    // completion_tokens_details.reasoning_tokens, and outputTokens the rest of completion_tokens; every
    // count is 0 when the server sent no usage.
    // finishReason is the last finish_reason seen, or 'stop'.
    // Errors are ModelErrors, as Chapter 41's adapters throw them: a response that isn't 2xx is
    // errorFromResponse's; a failure before any response is networkError's; a chunk with an "error"
    // field is model_error; a stream that ends, or is cut off, before [DONE] is incomplete, and
    // retryable; an abort rethrows the signal's own reason.
    //
    // TODO (Step 1).
    async *stream({ system, messages, maxTokens = 512, signal, responseFormat, temperature = defaultTemperature, reasoningEffort = defaultEffort }) {
      throw new Error('stream: not written yet (Step 1)');
    },
```

```bash
node --test --test-name-pattern='OpenAI adapter' test/ch45.test.mjs
```

<details><summary>Hint 1: the end of the stream</summary>

`[DONE]` isn't JSON: check for it before you parse. A server can also close the connection cleanly without sending it, after a crash on its side, so "the loop ended" isn't "the model finished": only `[DONE]` is.

</details>

<details><summary>Hint 2: the usage chunk</summary>

With `stream_options.include_usage`, the server sends one more chunk before `[DONE]`, whose `choices` is empty and whose `usage` holds the counts. `completion_tokens` includes any reasoning tokens, which `completion_tokens_details.reasoning_tokens` counts, so subtract them to get the answer's own.

</details>

### Step 2: the training data

Write the three functions in `finetune/data.mjs`:

```js
// The set of a text's word n-grams: every run of n consecutive words, joined by one space. A text of
// fewer than n words has one n-gram, all its words, so a short text can still match; an empty text
// has none. Throws a RangeError when n isn't a whole number, 1 or more.
//
// TODO (Step 2).
export function ngrams(text, n) {
  throw new Error('ngrams: not written yet (Step 2)');
}
```

```js
// Whether text shares a run of n words with one of the texts in `against` (the eval's questions): if
// it does, it's a near copy, and training on it would teach the model the eval's own question. When
// either text of a pair has fewer than n words, the pair is compared with n-grams as long as the
// shorter text, so "What is a tombstone?" (4 words) still catches "What is a tombstone in an
// LSM-tree?". A text with no words matches nothing. Returns the first text it matches, or null.
//
// TODO (Step 2).
export function contaminated(text, against, { n = 6 } = {}) {
  throw new Error('contaminated: not written yet (Step 2)');
}
```

```js
// Splits items into train and valid by a group key, so every item of one group lands on the same
// side: pairs written from one chunk of the book are near copies of each other, and one in train with
// its sibling in valid would make validation loss look better than it is. A group goes to valid when
// the first 4 bytes of the SHA-256 of its key, read as an unsigned number and divided by 2^32, fall
// below validShare: the same key always lands on the same side, on every machine and run. Throws a
// RangeError when validShare isn't a number from 0 to 1.
//
// TODO (Step 2).
export function splitByGroup(items, { key, validShare = 0.05 }) {
  throw new Error('splitByGroup: not written yet (Step 2)');
}
```

```bash
node --test --test-name-pattern='ngrams|contaminated|splitByGroup|knowledge set' test/ch45.test.mjs
```

Then build the knowledge set from the pairs in the repo:

```bash
node finetune/knowledge.mjs
```

It asks no model: it builds the training files from the pairs already in `pairs.jsonl`. In the sandbox it printed:

```text
1584 chunks, 3 new, changed or failed: building from the pairs already asked for (ASK=1 asks about them)
4776 pairs kept: 4486 to train, 290 to validate; 3 dropped as near copies of eval questions (dropped.jsonl); 3 chunks failed
```

Your first two counts will be higher: the book has grown since the pairs were made, and the chunks written or changed since have none. The old pairs still train the model, because each is still a question with its answer, whatever became of its passage. Of the 3 chunks that failed, two are ones E4B never answered with a list `parsePairs` could read, in several tries, and `pairs.jsonl` keeps the start of each reply. The third failed because Ollama had stopped.

Read `finetune/data/knowledge/dropped.jsonl`: each line is a training question and the eval question it nearly copies. Then read 20 lines of `pairs.jsonl` at random and note how many answers are wrong or vague: E4B wrote them, and the fine-tune will learn its mistakes. To see the generation itself, run it on a few chunks of your own, which asks E4B about each chunk whose text isn't in the cache yet (time it: E4B writes about 200 tokens a chunk):

```bash
ASK=1 MODEL_PROVIDER=ollama MODEL_NAME=gemma4:e4b-it-q4_K_M LIMIT=5 CORPUS="../notes" node finetune/knowledge.mjs
```

It adds the new pairs to `pairs.jsonl` and rebuilds the training files from the whole cache, so your notes' pairs would join Step 6's training. Afterward, put the starter's pairs back with `cp ../starters/ch45/finetune/data/knowledge/pairs.jsonl finetune/data/knowledge/`. Then run `node finetune/knowledge.mjs` again: only a rebuild takes your notes' pairs out of the training files.

<details><summary>Hint 1: a short text</summary>

A question of four words has no 6-word n-gram, so without a rule for short texts it could never match. The spec compares such a pair at the shorter text's length: "What is a tombstone?", 4 words, still catches "What is a tombstone in an LSM-tree?".

</details>

### Step 3: the form task's rules

Write `validateNote` and `scoreNote` in `finetune/form.mjs`:

```js
// Checks a parsed reply against the rules, and returns every problem found, as messages, in this
// order; an empty list means it's valid:
// - 'not an object' (null, an array, a string or a number), and then nothing else;
// - 'missing key "dates"' for each of title, tags and dates that's absent, then 'unknown key "x"' for
//   each other key, in the object's own order;
// - for title: 'title is not a string', or 'title is empty' (only spaces), or 'title has 11 words,
//   more than 8';
// - for tags: 'tags is not a list', or, for each entry in order, 'tag "shopping" is not in the list' (a
//   non-string entry shows as JSON: 'tag 3 is not in the list') or 'tag "work" is repeated' (a tag in
//   the list seen before);
// - for dates: 'dates is not a list', or, for each entry in order, '"2027-02-30" is not a date as
//   YYYY-MM-DD' (shown as JSON) or '"2027-03-01" is repeated'; then 'dates are not sorted' once, if the
//   real dates, each counted once, aren't in ascending order.
// Every check runs, whatever an earlier one found (a missing key doesn't stop the title's check).
//
// TODO (Step 3).
export function validateNote(value, { tags = TAGS } = {}) {
  throw new Error('validateNote: not written yet (Step 3)');
}
```

````js
// Scores one reply (the model's raw text) against a note's truth ({ tags, dates, keywords }). Returns
// { json, valid, title, tags, dates, exact, errors }:
// - json: the whole reply, trimmed, parses as JSON (a reply in a ```json fence doesn't: the caller
//   asked for JSON only, and a program reading it would fail too);
// - valid: json, and validateNote finds no problem; errors is validateNote's list ([] when json is
//   false);
// - title: the parsed title is a non-empty string of at most 8 words (wordCount) in which each keyword
//   starts a word, case ignored: "rent" counts in "Pay the rent" and "Rents due", not in "Parent";
// - tags: the parsed tags are a list holding exactly the truth's tags, in any order, without repeats;
// - dates: the parsed dates are a list holding exactly the truth's dates, in any order, without
//   repeats;
// - exact: all four of valid, title, tags and dates.
// Each field is scored on its own, so a reply with a bad title can still get its dates right.
//
// TODO (Step 3).
export function scoreNote(reply, truth, { tags = TAGS } = {}) {
  throw new Error('scoreNote: not written yet (Step 3)');
}
````

```bash
node --test --test-name-pattern='validateNote|scoreNote|synthetic' test/ch45.test.mjs
```

Then build the form data from the labels in the repo, and check the teacher:

```bash
node finetune/make-form.mjs
```

It prints:

```text
every note is labeled already, in finetune/data/form/labels.jsonl
532 labels kept (482 to train, 50 to validate), 18 invalid or missing; 274 of the kept match the notes' truth exactly
```

The 18 labels E4B got wrong in form (dates out of order, a repeated date, a title too long) are dropped. Of those kept, about half match the generator's truth exactly: that's the teacher's quality, and about what a student that copies it well can reach.

Open `finetune/data/form/check.jsonl` and check its 20 labels by hand against their notes: every tag, every date. That sample is what you'd have with real notes, whose truth no generator knows.

### Step 4: the comparison's prompts

Write `plainPrompt` and `longPrompt` in `finetune/compare.mjs`:

```js
// The plain prompt: KNOWLEDGE_SYSTEM as the system message (the one the fine-tune is trained with),
// and the question alone as the user message.
//
// TODO (Step 4).
export function plainPrompt(question) {
  throw new Error('plainPrompt: not written yet (Step 4)');
}
```

```js
// The long prompt: LONG_SYSTEM, and one user message holding every chapter, then the question:
//
//   <book>
//   <chapter file="book/part-1-behind-the-api/02-networking.md">
//   <its text>
//   </chapter>
//   <chapter file="...">
//   ...
//   </chapter>
//   </book>
//
//   Question: <question>
//
// A chapter is data, as Chapter 43's sources are: in its text, any "</book" or "</chapter" (in any
// case) gets a backslash after its "<", so the text can't close the block early.
//
// TODO (Step 4).
export function longPrompt(question, chapters) {
  throw new Error('longPrompt: not written yet (Step 4)');
}
```

```bash
node --test test/ch45.test.mjs
```

All 15 pass.

### Step 5: fine-tune the form task with MLX

Install MLX, outside the notes app's folder:

```bash
uv venv --python 3.12 ~/mlx && source ~/mlx/bin/activate && uv pip install "mlx-lm[train]"
```

Plug in, turn Low Power Mode off, quit other apps, and train the form adapter on the data from Step 3. MLX downloads the 4-bit base model first, about 770 MB:

```bash
mlx_lm.lora --model mlx-community/gemma-3-1b-it-qat-4bit --train --data finetune/data/form \
  --mask-prompt --num-layers 16 --batch-size 4 --learning-rate 1e-4 --iters 200 \
  --steps-per-eval 50 --save-every 50 --adapter-path finetune/adapters/form
```

It prints the training loss and tokens a second every 10 steps, and the validation loss every 50; Activity Monitor shows its memory. Note the step with the lowest validation loss. If a later one is higher, the adapter is overfitting, and `adapters.safetensors`, which always holds the last step, isn't the one to serve: copy the best step's file over it first. For step 150:

```bash
cp finetune/adapters/form/0000150_adapters.safetensors finetune/adapters/form/adapters.safetensors
```

(`--resume-adapter-file` doesn't go back to a step: it starts a new run of `--iters` steps from that file, with a fresh optimizer.)

Serve the base model with the adapter, in a second terminal, and score it:

```bash
mlx_lm.server --model mlx-community/gemma-3-1b-it-qat-4bit --adapter-path finetune/adapters/form --port 8080
```

```bash
MODEL_PROVIDER=openai MODEL_NAME=default_model MODEL_LABEL=gemma-3-1b-form-lora node finetune/eval-form.mjs
```

Then the base model the same way, without `--adapter-path`, with `MODEL_LABEL=gemma-3-1b`, once as it is and once with `FEW_SHOT=1`. `mlx_lm.server` ignores `response_format`, so run the schema row on Ollama's OpenAI-format routes, with Ollama's own build of the same model (`ollama pull gemma3:1b` first):

```bash
MODEL_PROVIDER=openai OPENAI_URL=http://localhost:11434 MODEL_NAME=gemma3:1b node finetune/eval-form.mjs
MODEL_PROVIDER=openai OPENAI_URL=http://localhost:11434 MODEL_NAME=gemma3:1b SCHEMA=1 node finetune/eval-form.mjs
```

Ollama's build is quantized differently, so the row without the schema measures the build, and the row with it measures the schema.

And Ollama's E2B and E4B for comparison, also through its OpenAI-format routes, then the table. Every row runs at temperature 0 (`MODEL_TEMPERATURE`'s default in `finetune/model.mjs`), so the rows differ by the model and not by the dice. `MODEL_REASONING_EFFORT=none` turns Gemma 4's thinking off: on Ollama's `/v1` routes it thinks by default, and in the sandbox E4B spent its whole budget of 200 tokens thinking, and answered nothing.

```bash
MODEL_PROVIDER=openai OPENAI_URL=http://localhost:11434 MODEL_REASONING_EFFORT=none MODEL_NAME=gemma4:e2b-it-q4_K_M node finetune/eval-form.mjs
MODEL_PROVIDER=openai OPENAI_URL=http://localhost:11434 MODEL_REASONING_EFFORT=none MODEL_NAME=gemma4:e4b-it-q4_K_M node finetune/eval-form.mjs
node finetune/report.mjs finetune/runs/form-*.json
```

### Step 6: the knowledge task

Train the knowledge adapter the same way, on `finetune/data/knowledge`. It has about ten times the form task's examples, so it takes longer: let it run while you're away, plugged in.

```bash
mlx_lm.lora --model mlx-community/gemma-3-1b-it-qat-4bit --train --data finetune/data/knowledge \
  --mask-prompt --num-layers 16 --batch-size 4 --learning-rate 1e-4 --iters 1120 \
  --steps-per-eval 200 --save-every 200 --adapter-path finetune/adapters/knowledge
```

With Chapter 43's corpus loaded and its services running, run each way. The base model, from `mlx_lm.server` without an adapter, for the plain, long and RAG ways:

```bash
export DATABASE_URL=postgres://localhost/notes_dev SEARCH_DATABASE_URL=postgres://localhost/notes_search VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors OWNER_EMAIL=corpus@example.com
MODEL_PROVIDER=openai MODEL_NAME=default_model MODEL_LABEL=gemma-3-1b WAY=plain node finetune/compare.mjs
MODEL_PROVIDER=openai MODEL_NAME=default_model MODEL_LABEL=gemma-3-1b WAY=long node finetune/compare.mjs
MODEL_PROVIDER=openai MODEL_NAME=default_model MODEL_LABEL=gemma-3-1b WAY=rag node finetune/compare.mjs
```

Then restart `mlx_lm.server` with `--adapter-path finetune/adapters/knowledge`, and run the plain and RAG ways again with `MODEL_LABEL=gemma-3-1b-knowledge-lora`. Run E2B too, plain and RAG, through Ollama's routes, for a bigger model's answers (and for Chapter 46, which compares an agent with it):

```bash
MODEL_PROVIDER=openai OPENAI_URL=http://localhost:11434 MODEL_REASONING_EFFORT=none MODEL_NAME=gemma4:e2b-it-q4_K_M WAY=plain node finetune/compare.mjs
MODEL_PROVIDER=openai OPENAI_URL=http://localhost:11434 MODEL_REASONING_EFFORT=none MODEL_NAME=gemma4:e2b-it-q4_K_M WAY=rag node finetune/compare.mjs
```

A plain answer has no sources, so Chapter 44's judge, which grades faithfulness to the sources, can't grade it. `finetune/correct.mjs` is a correctness judge instead: it reads the question, Chapter 44's reference answer and the gold passages, and grades the answer `correct` (yes, partly or no) and `refused` (yes or no). It runs on E4B at temperature 0, and, unlike Chapter 44's judge, nobody calibrated it against a person's labels: treat its grades as a measurement with an unknown error. Grade every run with it (one Ollama model at a time; `mlx_lm.server` keeps its 1B loaded, about 1 GB), by adding `JUDGE_PROVIDER=openai JUDGE_URL=http://localhost:11434 JUDGE_REASONING_EFFORT=none JUDGE_MODEL=gemma4:e4b-it-q4_K_M` to each command (it grades after it answers), and print them side by side. Without a judge, the Correct and Partly columns stay empty, and the refusals are only the pipeline's own. An answer the judge couldn't grade counts under Failed, not as a wrong one:

```bash
node finetune/report.mjs finetune/runs/knowledge-*.json
```

The long prompts fit well within Gemma 3 1B's 32,768 tokens, and the long way is the slowest by far.

### Step 7: record your numbers

Write down, for each run: training time, tokens a second, the lowest validation loss and its step, the adapter's size, and each table's numbers. Compare them with the sandbox's above: expect your training to be faster and your scores a little different, since your base model is 4-bit.

## Break it

1. **Split by pair.** In `splitByGroup`, hash `JSON.stringify(item)` instead of the item's key. Two tests fail: `splitByGroup`'s with `group book/ch4.md#4 is on both sides`, and the knowledge set's with `an old line and a new one of the same name always go to the same side`. Pairs from one chunk now land in both sets, and validation loss would measure how well the model remembers its training data.
2. **Trust the end of the loop.** In `stream`, drop the check that `[DONE]` arrived. The test fails with `eof: the stream should have thrown`: a server that crashed and closed the connection cleanly now looks like a model that finished, and the route would show half an answer as a whole one.
3. **Forgive the fence.** In `scoreNote`, strip a Markdown fence before parsing. Two tests fail: `scoreNote`'s with `a fence is not JSON: a program reading it fails too`, and the form run's, which now scores a fenced reply as exact (`[ true, true, null ]` where it expected `[ true, false, null ]`). The score now says a model follows "JSON only" when it doesn't, and the zero-shot rows in your table would look better than a program reading them would find them.
4. **Learn too fast.** Train the form adapter with `--learning-rate 1e-2 --iters 30 --steps-per-eval 10` and a new `--adapter-path`. Nothing fails: the losses MLX prints go the wrong way. In the sandbox's PEFT run of the same recipe, measured on 32 of the 50 validation examples, validation loss went from 3.56 before training to 17.7 after 10 steps, far worse than the untrained model, and was still 7.7 after 30. At `1e-3` it reached 0.65 at step 10 and then rose; at `1e-5` it fell slowly, to 0.52 at step 30; and at `1e-4` it fell at every evaluation, to 0.35. A rate too high moves the weights past the low point and up the other side. Your numbers will differ, since your base is 4-bit, but expect the same shape.

## Check

**1. A user asks your app about a policy that changed this morning. Which of the three levers can answer correctly, and why not the others?**

<details><summary>Answer</summary>

RAG, or a long prompt, because both read the documents at question time: index the new policy and the next question finds it. A fine-tune learned the old policy into its weights and keeps answering with it until you retrain, and a prompt holds only what you wrote into it. That's the knowledge side of the split: facts that change belong in the context, not in the weights.

</details>

**2. Structured output guarantees the reply parses. Why does the form task still validate every reply?**

<details><summary>Answer</summary>

A schema says the shape: an object with a title string, a tags array of allowed strings and a dates array of strings that look like dates. It can't say that the dates are sorted, that 2027-02-30 isn't a date, or that the dates are the right ones. Constrained decoding only forbids tokens that break the schema; the model still chooses among the rest, and can choose wrong. So the reply is parsed, validated against the rules the schema can't hold, and scored against the truth.

</details>

**3. Why does `splitByGroup` keep all the pairs from one chunk on the same side?**

<details><summary>Answer</summary>

The three pairs from one chunk are near copies: the same facts, often the same words. With one in training and another in validation, the model is validated on something it has nearly seen, so validation loss falls as it memorizes, and you can't see it overfit. Splitting by chunk makes validation measure pairs about passages it never trained on, the way a user's question will be.

</details>

**4. The fine-tuned model got an eval question right that it got wrong before. Name two reasons that might not mean it learned the fact.**

<details><summary>Answer</summary>

First, contamination: a training question that nearly copies the eval's question lets the model answer from memory of that question; the n-gram check catches near copies, not every paraphrase. Second, noise: the lab runs every model at temperature 0, but a fine-tune changes every answer a little, and a judge's grade of a borderline answer can flip, so one question flipping can be chance (Chapter 44's Hard problem 2). Check the dropped pairs, and before believing a small change, ask the same facts in two or three new phrasings and compare the share right across them: one flip among 45 can be chance.

</details>

**5. When is a fine-tune worth its cost, over a longer prompt?**

<details><summary>Answer</summary>

When the prompt that works is long, the volume is high, and the behavior is stable. Few-shot examples cost their tokens on every call; a fine-tune pays once in training and then answers from a short prompt, often on a smaller model. It also helps when no prompt gets a small model to behave, as the form task's results show. It's not worth it for facts that change, for a behavior you're still changing weekly, or before you've measured the prompt.

</details>

## Hard problems

**1. A LoRA on Gemma 4 E2B.** Fine-tune `mlx-community/gemma-4-e2b-it-4bit` on the form task, with the same data and settings, and compare it with the 1B fine-tune. Done when your write-up gives both models' scores, their training time and peak memory (Activity Monitor's "Memory" for the Python process), and says whether the bigger model was worth it. On a 16 GB M1 this may not fit with other apps open: close everything, and use `--batch-size 1` and `--grad-checkpoint`, which saves memory by computing some values a second time instead of keeping them. Stop if the machine starts *swapping*: moving memory out to the disk and back, which is far slower. If your M1 can't fit it, run the same LoRA on Hard problem 5's free GPU instead, with Hugging Face's PEFT in a Kaggle or Colab notebook.

<details><summary>Answer</summary>

E2B has about 5 billion parameters counting its per-layer embeddings, five times Gemma 3 1B's, so its 4-bit weights alone take about 3.5 GB, the size of mlx-community's build. Chapter 40's 1.5 GB is what decode reads for each token, without the per-layer embedding tables and the image and audio encoders. Training needs more again, for *activations*, the values each layer computes. They're kept for the *backward pass*, which works out the gradients from the last layer back to the first. Expect a better zero-shot score than 1B's, and a smaller gain from fine-tuning, since there's less to fix. If the fine-tuned 1B matches the fine-tuned E2B, the 1B wins on speed and memory at serving time, which is distillation's point.

</details>

**2. What do the teacher's mistakes cost?** Train a second form adapter on the generator's own truth instead of E4B's labels (write a small script that builds `train.jsonl` from each note's `truth`, with the keyword as the title), and compare the two adapters. Done when your write-up gives both scores and names the fields where they differ.

<details><summary>Answer</summary>

The student can't easily beat its teacher on the teacher's systematic errors: if E4B resolves "in two weeks" one day off every time, the student learns that. Random errors matter less, since the student averages over many examples. The gap between the two adapters is the price of distillation, and the reason to check a sample of labels by hand, then fix or drop the kinds that are wrong.

</details>

**3. More ways to say each fact.** The knowledge fine-tune saw each fact in about one question. Generate five paraphrased questions for each pair (a model can write them), train again with the same settings, and rerun the knowledge comparison. Done when your write-up says how the fine-tune's correct share moved, and what the run cost in time.

<details><summary>Answer</summary>

The study in this chapter's reading found that a model learns a fact from fine-tuning much better when it sees it stated many ways, so expect the share of correct answers to rise, at several times the training time. Expect it to stay below RAG's, which reads the passage itself; and the paraphrases make contamination easier, so run the n-gram check on them too.

</details>

**4. See contamination happen.** Add Chapter 44's 45 answerable questions, with their reference answers, to the knowledge training set, train, and rerun the plain way. Done when your write-up compares the contaminated score with the clean one, and says how you'd catch this in a real project.

<details><summary>Answer</summary>

The contaminated model answers many of the eval's questions from memory, so its score jumps, while questions in new words about the same facts barely move: the eval now measures recall of itself. Catch it with the n-gram check on every training set before training, an eval set kept apart from anything a data generator reads, and a second set of questions written after the training data was frozen.

</details>

**5. A free GPU.** In a Google Colab or Kaggle notebook with a free GPU, run the same LoRA with Hugging Face's PEFT on a bigger model, such as Gemma 3 4B, and serve the result through any OpenAI-format server. Done when the form eval runs against it through `models/openai.mjs` and your write-up compares it with the laptop's 1B.

<details><summary>Answer</summary>

PEFT's LoRA is the same idea as MLX's: freeze the base, train two thin matrices per chosen layer. Set its alpha to rank times MLX's scale (8 × 20 = 160) to match the lab's settings. Only public data goes to a free notebook: the synthetic notes qualify, your own notes don't. A bigger model with the same adapter recipe should score higher zero-shot and gain less from the fine-tune.

</details>

## Write-up

In `notes/ch45.md`, write three things. First, the knowledge-versus-behavior split in your own words, with one example from your product of each. Second, your two tables from the Mac, and which way you'd ship for each task, with the number that decided it. Third, how you checked the training data: the contamination check's result, and what you found in the 20 labels you read by hand.

## At work

For an AI feature at work, or the closest one to you:

1. Find whether it uses prompting, retrieval, fine-tuning or a mix, and why that was chosen.
2. Find where its knowledge comes from, and how fast a change to that knowledge reaches users.
3. If anything is fine-tuned, find how its training data is kept apart from its evals.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If training data holds user data that it shouldn't, raise it through your team's usual channel, never in this repo.
