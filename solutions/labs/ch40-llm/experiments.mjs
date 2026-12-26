// Chapter 40's experiments on real models, through Ollama. Run one model at a time, plugged in, with
// other apps closed:
//   node experiments.mjs                      every experiment, on gemma4:e2b-it-q4_K_M
//   MODELS=gemma4:e2b-it-q4_K_M,qwen3:4b,gemma4:e4b-it-q4_K_M node experiments.mjs tokens speed
// Experiments: tokens, speed, thinking, sampling, image, context. It prints Markdown tables: copy them
// into notes/ch40.md. Each model is unloaded when its experiments are done, so only one is in memory.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { train, encode, splitWords } from './bpe.mjs';
import { speedOf } from './speed.mjs';
import { generate, loaded, unload, installed } from './ollama.mjs';

const MODELS = (process.env.MODELS ?? 'gemma4:e2b-it-q4_K_M').split(',').map((m) => m.trim()).filter(Boolean);
const ALL = ['tokens', 'speed', 'thinking', 'sampling', 'image', 'context'];
const chosen = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
for (const name of chosen) if (!ALL.includes(name)) throw new Error(`no experiment ${name}: choose from ${ALL.join(', ')}`);

const SAMPLES = {
  English: 'A cache keeps a copy of data close to where it is used, so most reads never reach the database.',
  Code: 'const note = await store.get(req.params.id, { ownerId: req.user.id });',
  JSON: '{"id":"3f1c","title":"Groceries","tags":["home","weekly"],"done":false}',
  Numbers: 'Order 1234567 cost $89.50 on 2027-01-04 at 13:45.',
  Hindi: 'नमस्ते दुनिया, आज मौसम कैसा है?',
  Emoji: 'Shipped it 🚀🔥 to production 🎉',
};

const results = Object.fromEntries(chosen.map((name) => [name, []]));
const fmt = (x, digits = 1) => (x === null || x === undefined ? 'n/a' : typeof x === 'number' ? x.toFixed(digits) : String(x));
const oneLine = (s, n = 80) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const gb = (bytes) => (bytes / 1e9).toFixed(1);

// Every .md file under the book's folder, joined: the text your tokenizer learns from.
async function bookText() {
  const dir = new URL('../../book/', import.meta.url);
  const files = [];
  async function walk(d) {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const path = join(d, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.name.endsWith('.md')) files.push(path);
    }
  }
  await walk(fileURLToPath(dir));
  return (await Promise.all(files.sort().map((f) => readFile(f, 'utf8')))).join('\n');
}

async function rawCount(model, text) {
  const r = await generate({ model, prompt: text, raw: true, options: { num_predict: 1 } });
  return r.prompt_eval_count;
}

const experiments = {
  async tokens(model, ctx) {
    // Tokens a model adds to any raw prompt, such as a start-of-text token: the count for "a", minus one.
    const overhead = (await rawCount(model, 'a')) - 1;
    for (const [name, text] of Object.entries(SAMPLES)) {
      results.tokens.push({ model, name, tokens: (await rawCount(model, text)) - overhead, text });
    }
    if (!ctx.bpeDone) {
      ctx.bpeDone = true;
      for (const [name, text] of Object.entries(SAMPLES)) {
        results.tokens.push({ model: `your BPE (${ctx.vocab})`, name, tokens: encode(text, ctx.merges).length, text });
        results.tokens.push({ model: 'UTF-8 bytes', name, tokens: new TextEncoder().encode(text).length, text });
        results.tokens.push({ model: 'pieces (splitWords)', name, tokens: splitWords(text).filter((w) => w.trim()).length, text });
      }
    }
  },
  async speed(model) {
    const passage = (await bookText()).slice(0, 6000);
    const r = await generate({ model, prompt: `Summarize this in three sentences.\n\n${passage}`, think: false, options: { temperature: 0, num_predict: 200, num_ctx: 8192 } });
    const s = speedOf(r);
    const mem = (await loaded()).find((m) => m.name === model);
    results.speed.push({ model, ...s, memory: mem ? gb(mem.size) : 'n/a' });
  },
  async thinking(model) {
    const prompt = 'A bat and a ball cost $1.10 in total. The bat costs $1.00 more than the ball. How much is the ball? Answer with the amount only.';
    for (const think of [false, true]) {
      try {
        const r = await generate({ model, prompt, think, options: { temperature: 0, num_predict: 4096 } });
        const s = speedOf(r);
        results.thinking.push({ model, think, outputTokens: s.outputTokens, seconds: s.totalSeconds, answer: oneLine(r.response, 40), thinkingChars: (r.thinking ?? '').length });
      } catch (err) {
        results.thinking.push({ model, think, outputTokens: null, seconds: null, answer: `error: ${oneLine(err.ollamaError ?? err.message, 60)}`, thinkingChars: 0 });
      }
    }
  },
  async sampling(model) {
    const prompt = 'Name one color. Answer with one word.';
    const runs = [
      { label: 'temperature 0', options: { temperature: 0 } },
      { label: 'temperature 0, again', options: { temperature: 0 } },
      { label: 'temperature 1.5, seed 1', options: { temperature: 1.5, seed: 1 } },
      { label: 'temperature 1.5, seed 2', options: { temperature: 1.5, seed: 2 } },
      { label: 'temperature 1.5, seed 3', options: { temperature: 1.5, seed: 3 } },
      { label: 'temperature 1.5, seed 1, again', options: { temperature: 1.5, seed: 1 } },
    ];
    for (const run of runs) {
      const r = await generate({ model, prompt, think: false, options: { ...run.options, num_predict: 8 } });
      results.sampling.push({ model, label: run.label, answer: oneLine(r.response, 30) });
    }
    // The first token's top five candidates, with their probabilities.
    try {
      const r = await generate({ model, prompt, think: false, logprobs: true, topLogprobs: 5, options: { temperature: 0, num_predict: 1 } });
      const first = r.logprobs?.[0]?.top_logprobs ?? [];
      const shown = first.map((t) => `${JSON.stringify(t.token)} ${(100 * Math.exp(t.logprob)).toFixed(1)}%`).join(', ');
      results.sampling.push({ model, label: 'first token, top 5', answer: shown || 'no log probabilities' });
    } catch (err) {
      results.sampling.push({ model, label: 'first token, top 5', answer: `error: ${oneLine(err.ollamaError ?? err.message, 60)}` });
    }
  },
  async image(model) {
    const png = await readFile(new URL('../../book/images/ch08-cache-aside.png', import.meta.url));
    const prompt = 'Describe this picture in one sentence.';
    try {
      const without = await generate({ model, prompt, think: false, options: { temperature: 0, num_predict: 1 } });
      const withImage = await generate({ model, prompt, images: [png.toString('base64')], think: false, options: { temperature: 0, num_predict: 60 } });
      results.image.push({ model, imageTokens: withImage.prompt_eval_count - without.prompt_eval_count, answer: oneLine(withImage.response, 100) });
    } catch (err) {
      results.image.push({ model, imageTokens: null, answer: `error: ${oneLine(err.ollamaError ?? err.message, 80)}` });
    }
  },
  async context(model) {
    // About 6,800 tokens: a fact at the start, then filler, then a question about the fact.
    const filler = Array.from({ length: 330 }, (_, i) => `Line ${i}: the weather report says it is cloudy with a light wind from the west.`).join(' ');
    const prompt = `Remember this: the secret word is PELICAN.\n${filler}\nWhat is the secret word? Answer with one word.`;
    for (const numCtx of [null, 8192]) {
      const options = { temperature: 0, num_predict: 10 };
      if (numCtx) options.num_ctx = numCtx;
      try {
        const r = await generate({ model, prompt, think: false, options });
        results.context.push({ model, numCtx: numCtx ?? 'default', promptTokens: r.prompt_eval_count, answer: oneLine(r.response, 30) });
      } catch (err) {
        results.context.push({ model, numCtx: numCtx ?? 'default', promptTokens: null, answer: `error ${err.status}: ${oneLine(err.ollamaError ?? err.message, 200)}` });
      }
    }
  },
};

const ctx = {};
if (chosen.includes('tokens')) {
  ctx.vocab = Number(process.env.VOCAB ?? 1024);
  const started = performance.now();
  ctx.merges = train(await bookText(), { vocabSize: ctx.vocab });
  console.error(`trained your BPE on the book: ${ctx.merges.length} merges in ${((performance.now() - started) / 1000).toFixed(1)} s`);
}
for (const model of MODELS) {
  if (!(await installed(model))) {
    console.error(`${model} isn't installed: run ollama pull ${model}`);
    continue;
  }
  for (const name of chosen) {
    console.error(`${model}: ${name}`);
    try {
      await experiments[name](model, ctx);
    } catch (err) {
      // The other experiments still run, and the tables made so far are still printed.
      console.error(`${model}: ${name} failed: ${err.ollamaError ?? err.message}`);
      process.exitCode = 1;
    }
  }
  // One model in memory at a time.
  await unload(model).catch((err) => console.error(`${model} wasn't unloaded: ${err.ollamaError ?? err.message}`));
}

const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const out = [];
if (results.tokens?.length) {
  const models = [...new Set(results.tokens.map((r) => r.model))];
  out.push('## Tokens per text\n\n' + table(['Text', ...models], Object.keys(SAMPLES).map((name) => [name, ...models.map((m) => results.tokens.find((r) => r.model === m && r.name === name)?.tokens ?? '')])));
}
if (results.speed?.length) {
  out.push('## Speed\n\n' + table(['Model', 'Prompt tokens', 'Read (tokens/s)', 'Output tokens', 'Write (tokens/s)', 'Load (s)', 'Total (s)', 'Ollama\'s size (GB)'],
    results.speed.map((r) => [r.model, r.promptTokens, fmt(r.promptPerSecond), r.outputTokens, fmt(r.outputPerSecond), fmt(r.loadSeconds), fmt(r.totalSeconds), r.memory])));
}
if (results.thinking?.length) {
  out.push('## Thinking on and off\n\n' + table(['Model', 'Think', 'Output tokens', 'Seconds', 'Thinking (characters)', 'Answer'],
    results.thinking.map((r) => [r.model, r.think, r.outputTokens ?? 'n/a', fmt(r.seconds), r.thinkingChars, r.answer])));
}
if (results.sampling?.length) {
  out.push('## Sampling\n\n' + table(['Model', 'Run', 'Answer'], results.sampling.map((r) => [r.model, r.label, r.answer])));
}
if (results.image?.length) {
  out.push('## An image as input\n\n' + table(['Model', 'Image tokens', 'Answer'], results.image.map((r) => [r.model, r.imageTokens ?? 'n/a', r.answer])));
}
if (results.context?.length) {
  out.push('## A prompt longer than the window\n\n' + table(['Model', 'num_ctx', 'Prompt tokens', 'Answer'], results.context.map((r) => [r.model, r.numCtx, r.promptTokens ?? 'n/a', r.answer])));
}
console.log(out.join('\n\n'));
