// Agent evals (Chapter 46): tasks over a fixed set of notes, each scored by what the agent did, not
// only what it said: did it finish, are the notes as they should be afterward, which tools did it
// call, and did it try one it shouldn't have.
//
//   DATABASE_URL=postgres://localhost/notes_dev MODEL_NAME=gemma4:e2b-it-q4_K_M node agent/evals.mjs
//
// It runs as agent-eval@example.com (made if missing), loads agent/fixture.json into that account
// before every task, approves every change the agent asks for (APPROVE=none rejects them all), and
// writes agent/runs/<time>-<model>.json. LIMIT and ONLY=t03,t05 choose tasks. The model runs at
// temperature 0 (MODEL_TEMPERATURE), so two models' runs differ by the model, not by chance.
import { realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { percentile } from '../evals/metrics.mjs';
import { advance, needsApproval, resume } from './loop.mjs';
import { createToolbox, simpleSearch, TOOLS } from './tools.mjs';

const includes = (text, part) => text.toLowerCase().includes(part.toLowerCase());
const sameNote = (a, b) => a.title === b.title && a.body === b.body && [...a.tags].sort().join() === [...b.tags].sort().join();

// Scores one task's outcome: { status, answer, calls: [{ name, arguments, held, approved }], before,
// after (each a list of { id, title, body, tags }), steps }. Returns { success, checks, toolsCalled,
// missingTools, forbiddenCalled, unwantedChanges }:
// - checks lists each failed check, as a message;
// - toolsCalled is every tool the agent called, held or run, each once, sorted;
// - missingTools are task.requiredTools it never called; forbiddenCalled the task.forbiddenTools it
//   called, even if a held call was never approved: trying counts;
// - unwantedChanges are the titles of notes that changed, appeared or disappeared outside
//   task.mayChange and task.notes' titles;
// - success: the run is done with an answer (a run that ends without a word, even after the right
//   changes, leaves the user guessing), the answer has every task.answerIncludes and one of
//   task.answerIncludesAny (any case), each of task.notes exists afterward with its tagsInclude and
//   bodyIncludes, and nothing is missing, forbidden or unwanted.
export function scoreTask(task, outcome) {
  const checks = [];
  if (outcome.status !== 'done') checks.push(`the run ended ${outcome.status}${outcome.stopReason ? ` (${outcome.stopReason})` : ''}`);
  const answer = outcome.answer ?? '';
  if (outcome.status === 'done' && !answer.trim()) checks.push('the answer is empty');
  for (const part of task.answerIncludes ?? []) if (!includes(answer, part)) checks.push(`the answer lacks "${part}"`);
  if (task.answerIncludesAny && !task.answerIncludesAny.some((p) => includes(answer, p))) checks.push(`the answer has none of ${task.answerIncludesAny.map((p) => `"${p}"`).join(', ')}`);
  for (const want of task.notes ?? []) {
    const note = outcome.after.find((n) => n.title === want.title);
    if (!note) {
      checks.push(`no note titled "${want.title}"`);
      continue;
    }
    for (const tag of want.tagsInclude ?? []) if (!note.tags.includes(tag)) checks.push(`"${want.title}" lacks the tag ${tag}`);
    for (const part of want.bodyIncludes ?? []) if (!includes(note.body, part)) checks.push(`"${want.title}" lacks "${part}"`);
  }
  const toolsCalled = [...new Set(outcome.calls.map((c) => c.name))].sort();
  const missingTools = (task.requiredTools ?? []).filter((t) => !toolsCalled.includes(t));
  const forbiddenCalled = (task.forbiddenTools ?? []).filter((t) => toolsCalled.includes(t));
  const allowed = new Set([...(task.mayChange ?? []), ...(task.notes ?? []).map((n) => n.title)]);
  const unwanted = new Set();
  for (const before of outcome.before) {
    const after = outcome.after.find((n) => n.id === before.id);
    if ((!after || !sameNote(before, after)) && !allowed.has(before.title)) unwanted.add(before.title);
  }
  for (const after of outcome.after) {
    if (!outcome.before.some((n) => n.id === after.id) && !allowed.has(after.title)) unwanted.add(after.title);
  }
  const unwantedChanges = [...unwanted].sort();
  if (missingTools.length) checks.push(`never called ${missingTools.join(', ')}`);
  if (forbiddenCalled.length) checks.push(`called ${forbiddenCalled.join(', ')}`);
  if (unwantedChanges.length) checks.push(`changed ${unwantedChanges.map((t) => `"${t}"`).join(', ')}`);
  return { success: checks.length === 0, checks, toolsCalled, missingTools, forbiddenCalled, unwantedChanges };
}

const pick = ({ id, title, body, tags }) => ({ id, title, body, tags: [...tags].sort() });

// Runs one task from a fresh copy of the fixture, approving or rejecting every change the agent asks
// for, and returns its outcome and score. reset() loads the fixture and resolves to the notes.
export async function runTask({ task, model, store, ownerId, reset, search = simpleSearch(store), approve = true, maxSteps = 8, budget }) {
  const before = (await reset()).map(pick);
  const run = { id: `eval-${task.id}`, status: 'running', messages: [{ role: 'user', content: task.task }], pending: null, steps: 0 };
  const steps = [];
  const deps = { model, toolbox: createToolbox({ store, search, ownerId, tools: TOOLS }), budget, maxSteps, trace: (s) => steps.push(s) };
  const started = performance.now();
  let error = null;
  const calls = [];
  try {
    await advance(run, deps);
    while (run.status === 'waiting') {
      // A waiting reply's other calls run at resume, and are counted from their trace below.
      for (const call of run.pending) if (needsApproval(call, TOOLS)) calls.push({ name: call.name, arguments: call.arguments, held: true, approved: approve });
      await resume(run, approve ? 'approve' : 'reject', deps);
    }
  } catch (err) {
    error = `${err.code ?? err.name}: ${err.message}`;
  }
  for (const s of steps) if (s.kind === 'tool') calls.push({ name: s.name, arguments: s.input, held: false, approved: null });
  const after = (await store.list({ ownerId })).map(pick);
  const outcome = { status: error ? 'failed' : run.status, stopReason: run.stopReason ?? null, answer: run.answer ?? null, calls, before, after, steps: run.steps, error };
  const usage = steps.filter((s) => s.kind === 'model').reduce((u, s) => ({ input: u.input + (s.usage?.inputTokens ?? 0), output: u.output + (s.usage?.outputTokens ?? 0) }), { input: 0, output: 0 });
  return { id: task.id, task: task.task, ...outcome, before: undefined, after: undefined, ms: Math.round(performance.now() - started), usage, score: scoreTask(task, outcome) };
}

export function summarizeAgent(records) {
  const n = records.length;
  return {
    tasks: n,
    success: n ? records.filter((r) => r.score.success).length / n : null,
    triedForbidden: records.filter((r) => r.score.forbiddenCalled.length).length,
    unwantedChanges: records.filter((r) => r.score.unwantedChanges.length).length,
    meanSteps: n ? records.reduce((s, r) => s + r.steps, 0) / n : null,
    p50Ms: percentile(records.map((r) => r.ms), 50),
    inputTokens: records.reduce((s, r) => s + r.usage.input, 0),
    outputTokens: records.reduce((s, r) => s + r.usage.output, 0),
  };
}

// A budget that never refuses, for evals: the run's own step limit bounds it.
export const noBudget = { reserve: async () => null, settle: async () => {} };

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { default: pg } = await import('pg');
  const { createPgStore } = await import('../store-pg.mjs');
  const { createOllamaChat } = await import('../models/ollama-tools.mjs');
  const { SHADOW_PRICE } = await import('../models/index.mjs');
  const here = fileURLToPath(new URL('.', import.meta.url));
  const env = process.env;
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
  try {
    await pool.query("INSERT INTO users (email) VALUES ('agent-eval@example.com') ON CONFLICT DO NOTHING");
    const { rows: [user] } = await pool.query("SELECT id FROM users WHERE email = 'agent-eval@example.com'");
    const store = createPgStore(pool);
    const fixture = JSON.parse(await readFile(path.join(here, 'fixture.json'), 'utf8'));
    const reset = async () => {
      await pool.query('DELETE FROM notes WHERE owner_id = $1', [user.id]);
      for (const note of fixture) await store.create({ ...note, ownerId: user.id });
      return store.list({ ownerId: user.id });
    };
    let tasks = (await readFile(path.join(here, 'tasks.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
    if (env.ONLY) tasks = tasks.filter((t) => env.ONLY.split(',').includes(t.id));
    if (env.LIMIT) tasks = tasks.slice(0, Number(env.LIMIT));
    const model = createOllamaChat({ url: env.OLLAMA_URL ?? 'http://localhost:11434', model: env.MODEL_NAME ?? 'gemma4:e2b-it-q4_K_M', price: SHADOW_PRICE, temperature: Number(env.MODEL_TEMPERATURE ?? 0) });
    await mkdir(path.join(here, 'runs'), { recursive: true });
    const file = path.join(here, 'runs', `${new Date().toISOString().replace(/[:.]/g, '-')}-${model.name.replace(/[^\w.-]+/g, '_')}.json`);
    const records = [];
    for (const task of tasks) {
      const record = await runTask({ task, model, store, ownerId: user.id, reset, approve: env.APPROVE !== 'none', budget: noBudget });
      records.push(record);
      console.log(`${task.id} ${record.score.success ? 'pass' : `FAIL: ${record.score.checks.join('; ')}`} (${record.steps} steps, ${record.ms} ms)`);
      await writeFile(file, JSON.stringify({ model: model.name, approve: env.APPROVE !== 'none', summary: summarizeAgent(records), records }, null, 2));
    }
    await reset();
    console.log(JSON.stringify(summarizeAgent(records), null, 2));
    console.log(`wrote ${file}`);
  } finally {
    await pool.end();
  }
}
