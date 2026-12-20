// The agent's routes (Chapter 46), behind sign-in like every /ai route:
//
//   POST /ai/agent              { "task": "..." }  ->  201, the run: done, waiting for approval, or stopped
//   GET  /ai/agent/:id                             ->  the run, with its trace
//   POST /ai/agent/:id/approve   { "steps": 3 }    ->  the pending changes made, and the run carried on
//   POST /ai/agent/:id/reject    { "steps": 3 }    ->  the pending changes declined, and the run carried on
//
// steps is the run's steps as the user saw them when they decided, so a decision applies to the changes
// they saw and no others. A decision on a run that isn't waiting, or has moved on, is 409: someone
// already decided.
import express from 'express';
import { reserve, settle, DEFAULT_DAILY_MICROS } from '../ai/budget.mjs';
import { createToolbox, TOOLS } from './tools.mjs';
import { advance, resume } from './loop.mjs';
import { createRun, saveRun, loadRun, claimWaiting, addStep, listSteps, view } from './runs.mjs';

export function agentRouter({ pool, store, model, search, tools = TOOLS, maxSteps = 8, maxTokens = 400, callMs = 60_000, dailyMicros = DEFAULT_DAILY_MICROS, now = () => new Date(), log = console.log }) {
  const router = express.Router();

  // Everything a run needs for one request: the user's tools, their budget, the trace, and a signal
  // that aborts when the browser leaves, so a model call in progress stops with it.
  const depsFor = (req, res, run) => {
    const browser = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) browser.abort(new Error('the browser went away'));
    });
    return {
      model, maxSteps, maxTokens, callMs, signal: browser.signal,
      toolbox: createToolbox({ store, search, ownerId: req.user.id, tools }),
      budget: {
        reserve: (estimateMicros) => reserve(pool, { userId: req.user.id, model: model.name, estimateMicros, dailyMicros, now: now() }),
        settle: (id, outcome) => settle(pool, id, { ...outcome, now: now() }).catch((err) => log(`settling AI usage ${id} failed: ${err.message}`)),
      },
      trace: (step) => addStep(pool, run.id, step),
    };
  };
  // A run that throws (the database went away, say) is marked failed, not left running forever.
  const guarded = async (run, work) => {
    try {
      await work();
    } catch (err) {
      Object.assign(run, { status: 'failed', stopReason: 'internal', pending: null });
      await saveRun(pool, run).catch(() => {});
      throw err;
    }
  };
  const finish = async (res, run, status = 200) => {
    await saveRun(pool, run);
    if (res.writableEnded || res.destroyed) return;
    res.status(status).json(view(run, undefined, tools));
  };

  router.post('/ai/agent', async (req, res) => {
    const task = typeof req.body?.task === 'string' ? req.body.task.trim() : '';
    if (task.length < 1 || task.length > 1000) return res.status(400).json({ error: { code: 'invalid_request', message: 'task must be 1 to 1,000 characters' } });
    const run = await createRun(pool, { userId: req.user.id, task });
    res.location(`/ai/agent/${run.id}`);
    await guarded(run, () => advance(run, depsFor(req, res, run)));
    await finish(res, run, 201);
  });

  router.get('/ai/agent/:id', async (req, res) => {
    const run = await loadRun(pool, { runId: req.params.id, userId: req.user.id });
    if (!run) return res.status(404).json({ error: { code: 'not_found', message: 'No such run' } });
    res.json(view(run, await listSteps(pool, run.id), tools));
  });

  for (const decision of ['approve', 'reject']) {
    router.post(`/ai/agent/:id/${decision}`, async (req, res) => {
      const steps = req.body?.steps;
      if (!Number.isInteger(steps)) return res.status(400).json({ error: { code: 'invalid_request', message: 'steps must be the run\'s steps as you saw them' } });
      const run = await claimWaiting(pool, { runId: req.params.id, userId: req.user.id, steps });
      if (!run) {
        const exists = await loadRun(pool, { runId: req.params.id, userId: req.user.id });
        if (!exists) return res.status(404).json({ error: { code: 'not_found', message: 'No such run' } });
        const message = exists.status === 'waiting' ? 'The run has moved on since you saw it' : `The run is ${exists.status}, not waiting for approval`;
        return res.status(409).json({ error: { code: 'not_waiting', message } });
      }
      await guarded(run, () => resume(run, decision, depsFor(req, res, run)));
      await finish(res, run);
    });
  }

  return router;
}
