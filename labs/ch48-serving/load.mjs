// Asks a real model several questions at once, and measures what each asker sees (Chapter 48, Step 7).
// Start Ollama with room for four answers at a time first, in a terminal of its own:
//   OLLAMA_NUM_PARALLEL=4 ollama serve
// Then:
//   node load.mjs                               1, 2, 4 and 8 at once, on gemma4:e2b-it-q4_K_M
//   MODEL=qwen3:4b LEVELS=1,4 node load.mjs     another model, other levels
// It prints a Markdown table: copy it into notes/ch48.md. Everything here is complete.
import { percentile } from './workload.mjs';

const OLLAMA = process.env.OLLAMA_URL ?? 'http://localhost:11434';
const MODEL = process.env.MODEL ?? 'gemma4:e2b-it-q4_K_M';
const LEVELS = (process.env.LEVELS ?? '1,2,4,8').split(',').map(Number);
const TOKENS = Number(process.env.TOKENS ?? 100); // the longest answer, in tokens
const SUBJECTS = ['a lighthouse', 'a night train', 'a bakery', 'a chess club', 'a rainy market', 'an old library', 'a mountain hut', 'a ferry'];

// One question, streamed. Resolves to { firstMs, doneMs, tokens }, both times from the start of the call.
async function ask(subject) {
  const start = performance.now();
  const res = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, think: false, keep_alive: '5m', options: { num_predict: TOKENS, temperature: 0, num_ctx: 2048 },
      prompt: `Write a long, detailed story about ${subject}. Start at once, with no title.`,
    }),
  });
  if (!res.ok) throw new Error(`ollama: ${res.status} ${await res.text()}`);
  let firstMs = null;
  let rest = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line);
      if (event.error) throw new Error(`ollama: ${event.error}`);
      if (event.response) firstMs ??= performance.now() - start;
      if (event.done) return { firstMs, doneMs: performance.now() - start, tokens: event.eval_count };
    }
  }
  throw new Error('ollama closed the stream before the answer was done');
}

await ask(SUBJECTS[0]); // loads the model, so the first row doesn't pay for that
console.log(`\n${MODEL}, answers of up to ${TOKENS} tokens\n\n| At once | First token, p50 | First token, slowest | Tokens a second, each | Tokens a second, all |\n| --- | --- | --- | --- | --- |`);
for (const level of LEVELS) {
  const start = performance.now();
  const answers = await Promise.all(Array.from({ length: level }, (_, i) => ask(`${SUBJECTS[i % SUBJECTS.length]} in ${1900 + level * 10 + i}`)));
  const seconds = (performance.now() - start) / 1000;
  const first = answers.map((a) => a.firstMs / 1000);
  const each = percentile(answers.map((a) => (1000 * (a.tokens - 1)) / (a.doneMs - a.firstMs)), 0.5);
  const all = answers.reduce((n, a) => n + a.tokens, 0) / seconds;
  console.log(`| ${level} | ${percentile(first, 0.5).toFixed(1)} s | ${Math.max(...first).toFixed(1)} s | ${each.toFixed(1)} | ${all.toFixed(1)} |`);
}
