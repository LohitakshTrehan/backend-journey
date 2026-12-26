// Chapter 48's experiments, on simulated time: each prints a Markdown table to copy into notes/ch48.md.
//   node experiments.mjs                      all of them, in about 10 seconds
//   node experiments.mjs batching chunks      only these
// Experiments: batching (after Step 3), memory (after Step 1), sharing and pausing (after Step 4),
// chunks (after Step 5) and million (after Step 6).
import { H100, LLAMA_8B, cacheTokens, kvBytesPerToken, passMs } from './gpu.mjs';
import { serveFixed } from './fixed.mjs';
import { serve } from './server.mjs';
import { createCache } from './cache.mjs';
import { plan, usersPerGpu } from './plan.mjs';
import { makeRequests, summarize } from './workload.mjs';

const machine = { gpu: H100, model: LLAMA_8B };
const ms = (n) => (n >= 10_000 ? `${(n / 1000).toFixed(0)} s` : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${n.toFixed(n < 100 ? 1 : 0)} ms`);
const int = (n) => Math.round(n).toLocaleString('en-US');
const table = (head, rows) => console.log(`\n| ${head.join(' | ')} |\n|${' --- |'.repeat(head.length)}\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}`);
const measured = (served) => {
  const s = summarize(served);
  return [int(s.tokensPerSecond), ms(s.firstTokenP50), ms(s.firstTokenP99), ms(s.gapP50), ms(s.gapP99), ms(s.gapMax)];
};
// The share of a server's slots that had a request in them, over the time it was busy.
const inUse = (passes, slots) => {
  const busy = passes.reduce((n, p) => n + p.running * p.ms, 0);
  const total = passes.reduce((n, p) => n + slots * p.ms, 0);
  return `${Math.round((100 * busy) / total)}%`;
};
const COLUMNS = ['Tokens a second', 'First token, p50', 'First token, p99', 'Gap, p50', 'Gap, p99', 'Longest gap'];

const experiments = {
  memory() {
    const cases = [
      ['As it ships', LLAMA_8B],
      ['Weights in 4 bits', { ...LLAMA_8B, weightBytes: LLAMA_8B.weightBytes / 4 }],
      ['A key-value head for each of its 32 query heads', { ...LLAMA_8B, kvHeads: 32 }],
    ];
    table(['Llama 3.1 8B on one H100', 'Cache for one token', 'Tokens of cache that fit', 'Users with 1,000 tokens', 'Users with 8,000', 'Users with 32,000'],
      cases.map(([name, model]) => {
        const fit = cacheTokens(H100, model);
        return [name, `${kvBytesPerToken(model) / 1024} KiB`, int(fit), ...[1000, 8000, 32_000].map((n) => int(Math.floor(fit / n)))];
      }));
    table(['Users writing at once, 2,000 tokens each', 'One pass', 'Tokens a second, each', 'Tokens a second, all'],
      [1, 8, 32, 64, 128, 213].map((n) => {
        const pass = passMs(H100, LLAMA_8B, { tokens: n, cached: n * 2000 });
        return [n, ms(pass), int(1000 / pass), int((1000 * n) / pass)];
      }));
  },
  batching() {
    const requests = makeRequests({ count: 1000, perSecond: 12, promptTokens: [100, 2000], outputTokens: [20, 800] });
    const rows = [1, 32, 128].map((size) => {
      const { served, passes } = serveFixed(requests, { ...machine, size });
      return [size === 1 ? 'One at a time' : `Fixed, ${size}`, ...measured(served), inUse(passes, size)];
    });
    for (const maxRunning of [32, 128]) {
      const { served, passes } = serve(requests, { ...machine, maxRunning });
      rows.push([`Continuous, ${maxRunning}`, ...measured(served), inUse(passes, maxRunning)]);
    }
    table(['Server', ...COLUMNS, 'Slots in use'], rows);
  },
  sharing() {
    const requests = makeRequests({ count: 1000, perSecond: 10, sharedTokens: 3000, promptTokens: [100, 2000], outputTokens: [20, 800] });
    const blocks = Math.floor(cacheTokens(H100, LLAMA_8B) / 16);
    const own = requests.map((r) => ({ ...r, prompt: [-1 - r.id, ...r.prompt] })); // the first token differs, so nothing is shared
    table(['3,000 tokens at the start of every prompt', ...COLUMNS, 'Prompt tokens read'],
      [['The same for everyone', requests], ['The same, after one token that differs', own]].map(([name, reqs]) => {
        const { served, passes } = serve(reqs, { ...machine, cache: createCache({ blocks }) });
        const out = reqs.reduce((n, r) => n + r.output.length - 1, 0);
        return [name, ...measured(served), int(passes.reduce((n, p) => n + p.tokens, 0) - out)];
      }));
  },
  pausing() {
    const requests = makeRequests({ count: 1000, perSecond: 20, promptTokens: [100, 2000], outputTokens: [20, 800] });
    table(['Cache', ...COLUMNS, 'Times paused'], [160_000, 120_000, 80_000].map((tokens) => {
      const { served, paused } = serve(requests, { ...machine, cache: createCache({ blocks: tokens / 16 }) });
      return [`${int(tokens)} tokens`, ...measured(served), int(paused)];
    }));
  },
  chunks() {
    const requests = makeRequests({ count: 1000, perSecond: 5, promptTokens: [100, 2000], outputTokens: [20, 800], longEvery: 20, longTokens: 50_000 });
    table(['Every 20th prompt is 50,000 tokens', ...COLUMNS], [Infinity, 4096, 1024, 512].map((passTokens) => {
      const { served } = serve(requests, { ...machine, passTokens });
      return [passTokens === Infinity ? 'Prompts read whole' : `At most ${int(passTokens)} tokens a pass`, ...measured(served)];
    }));
  },
  million() {
    const inputs = {
      onlineUsers: 1_000_000, secondsBetweenQuestions: 120, promptTokens: 2000, sharedTokens: 1000, outputTokens: 400,
      tokensPerSecond: 25, efficiency: 0.5,
    };
    const row = (name, change) => {
      const i = { ...inputs, ...change };
      const p = plan(i);
      const { limit } = usersPerGpu(H100, LLAMA_8B, { contextTokens: i.promptTokens + i.outputTokens, ...i });
      return [name, int(p.questionsPerSecond), int(p.answering), int(p.usersPerGpu), limit, int(p.writingGpus), int(p.readingGpus), int(p.gpus)];
    };
    table(['A million people online', 'Questions a second', 'Answers being written', 'Answers a GPU can hold', 'Limited by', 'GPUs writing', 'GPUs reading', 'GPUs to run'], [
      row('A question every 2 minutes', {}),
      row('A question every 10 minutes', { secondsBetweenQuestions: 600 }),
      row('Everyone waiting for an answer, always', { secondsBetweenQuestions: 400 / 25 }),
      row('Prompts of 8,000 tokens', { promptTokens: 8000 }),
      row('Nothing shared', { sharedTokens: 0 }),
      row("A server that reaches all of the arithmetic's speed", { efficiency: 1 }),
    ]);

    // Check the plan with your own server, which runs at all of the arithmetic's speed.
    const p = plan({ ...inputs, efficiency: 1 });
    const shares = [1, 0.7].map((busy) => {
      const perSecond = (busy * p.questionsPerSecond) / (p.writingGpus + p.readingGpus);
      const requests = makeRequests({ count: 1500, perSecond, sharedTokens: 1000, promptTokens: [1000, 1000], outputTokens: [400, 400] });
      const { served, passes } = serve(requests, { ...machine, maxRunning: 400, cache: createCache({ blocks: Math.floor(cacheTokens(H100, LLAMA_8B) / 16) }) });
      const s = summarize(served);
      const time = passes.reduce((n, pass) => n + pass.ms, 0);
      const average = passes.reduce((n, pass) => n + pass.running * pass.ms, 0) / time;
      return [`${busy * 100}% of what it can do`, perSecond.toFixed(1), int(average), int(1000 / s.gapP50), ms(s.firstTokenP99)];
    });
    table(["One of those GPUs, in your own server", 'Questions a second', 'Answers being written, average', 'Tokens a second, each', 'First token, p99'], shares);
  },
};

const chosen = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(experiments);
for (const name of chosen) {
  if (!Object.hasOwn(experiments, name)) throw new Error(`no experiment ${name}: choose from ${Object.keys(experiments).join(', ')}`);
  experiments[name]();
}
