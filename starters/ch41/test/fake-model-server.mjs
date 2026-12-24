// A fake model server for Chapter 41's tests (and later chapters'). It speaks two real protocols:
// Ollama's POST /api/chat, streamed as one JSON object per line, and Gemini's POST
// /v1beta/models/<model>:streamGenerateContent?alt=sse, streamed as server-sent events. What it does
// with each request comes from a script: next(...steps) queues one step per request, and a request with
// no step left gets { kind: 'ok' }. Steps:
//   { kind: 'ok', tokens, usage, delayMs, crlf }   streams tokens (default ['Hello', ' there', '.']), each
//                                                  delayMs apart, then the end with its usage
//   { kind: 'status', status, retryAfter, body }   answers with that status and an error body
//   { kind: 'stall', after }                       streams `after` tokens, then sends nothing more
//   { kind: 'cut', after }                         streams `after` tokens, then drops the connection
//   { kind: 'error-line', after }                  Ollama only: `after` tokens, then {"error": ...}
//   { kind: 'silent' }                             sends the headers, then nothing at all
//   { kind: 'hang' }                               sends nothing, not even the headers
// A 'status' step with cutBody: true drops the connection partway through the error's body. An 'ok' step
// also takes blankLines (Ollama: a blank line before each line), doneReason (Ollama's done_reason,
// 'stop' by default), doneText (Ollama: text on the done line itself, where Ollama puts what its parser
// held back) and thoughts (sent before the tokens: Ollama's message.thinking lines, or Gemini's parts
// marked thought: true). For Gemini, a token that is an array is one chunk with several parts, noFinish
// leaves the finishReason out of the last chunk, and blockReason sends one chunk with
// promptFeedback.blockReason and no candidates, as Gemini answers a blocked prompt, and the end.
// requests holds one record per request: { protocol, path, headers, body, aborted, closed }. aborted
// becomes true if the client closed the connection before the answer was complete; closed resolves
// when the connection is closed, either way. reset() empties the script.
import http from 'node:http';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startFakeModelServer() {
  const script = [];
  const requests = [];
  const sockets = new Set();

  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let body = null;
    try {
      body = JSON.parse(raw);
    } catch {}
    const protocol = req.url.startsWith('/api/chat') ? 'ollama' : req.url.includes(':streamGenerateContent') ? 'gemini' : 'unknown';
    let resolveClosed;
    const record = { protocol, path: req.url, headers: req.headers, body, aborted: false, finished: false, closed: new Promise((r) => (resolveClosed = r)) };
    requests.push(record);
    res.on('close', () => {
      if (!record.finished) record.aborted = true;
      resolveClosed();
    });
    if (protocol === 'unknown') {
      record.finished = true;
      return res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'not found' }));
    }
    const step = script.shift() ?? { kind: 'ok' };
    const tokens = step.tokens ?? ['Hello', ' there', '.'];
    const eol = step.crlf ? '\r\n' : '\n';

    if (step.kind === 'status') {
      const headers = { 'content-type': 'application/json' };
      if (step.retryAfter !== undefined) headers['retry-after'] = String(step.retryAfter);
      const errorBody = step.body ?? (protocol === 'ollama'
        ? { error: `fake error ${step.status}` }
        : { error: { code: step.status, message: `fake error ${step.status}`, status: step.status === 429 ? 'RESOURCE_EXHAUSTED' : 'UNAVAILABLE' } });
      record.finished = true;
      if (step.cutBody) {
        res.writeHead(step.status, { ...headers, 'content-length': '1000' }).write('{"error":');
        await sleep(20); // let the status leave first
        return res.socket.destroy();
      }
      return res.writeHead(step.status, headers).end(JSON.stringify(errorBody));
    }

    if (step.kind === 'hang') return; // the client's abort or timeout ends it
    res.writeHead(200, { 'content-type': protocol === 'ollama' ? 'application/x-ndjson' : 'text/event-stream' });
    res.flushHeaders();
    if (step.kind === 'silent') return; // the client's timeout ends it

    if (protocol === 'gemini' && step.blockReason) {
      record.finished = true;
      return res.end(`data: ${JSON.stringify({ promptFeedback: { blockReason: step.blockReason }, usageMetadata: { promptTokenCount: 21, totalTokenCount: 21 } })}${eol}${eol}`);
    }
    for (const thought of step.thoughts ?? []) {
      if (protocol === 'ollama') res.write(JSON.stringify({ model: body?.model, created_at: new Date().toISOString(), message: { role: 'assistant', content: '', thinking: thought }, done: false }) + '\n');
      else res.write(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: thought, thought: true }], role: 'model' }, index: 0 }] })}${eol}${eol}`);
    }
    const count = step.kind === 'ok' ? tokens.length : (step.after ?? 0);
    const usage = step.usage ?? { input: 21, output: tokens.length, thoughts: 0, cached: 0 };
    for (let i = 0; i < count; i++) {
      if (step.delayMs) await sleep(step.delayMs);
      if (res.destroyed) return;
      const text = tokens[i % tokens.length];
      if (protocol === 'ollama') {
        if (step.blankLines) res.write('\n');
        res.write(JSON.stringify({ model: body?.model, created_at: new Date().toISOString(), message: { role: 'assistant', content: text }, done: false }) + '\n');
      } else {
        const chunk = { candidates: [{ content: { parts: [text].flat().map((t) => ({ text: t })), role: 'model' }, index: 0 }], usageMetadata: { promptTokenCount: usage.input, totalTokenCount: usage.input + i + 1 } };
        res.write(`data: ${JSON.stringify(chunk)}${eol}${eol}`);
      }
    }
    if (step.kind === 'stall') return;
    if (step.kind === 'cut') {
      await sleep(10); // let the tokens leave first
      return res.socket.destroy();
    }
    if (step.kind === 'error-line') {
      record.finished = true;
      res.end(JSON.stringify({ error: 'fake error in the stream' }) + '\n');
      return;
    }
    record.finished = true;
    if (protocol === 'ollama') {
      res.end(JSON.stringify({ model: body?.model, created_at: new Date().toISOString(), message: { role: 'assistant', content: step.doneText ?? '' }, done: true, done_reason: step.doneReason ?? 'stop', prompt_eval_count: usage.input, eval_count: usage.output }) + '\n');
    } else {
      const last = {
        candidates: [{ content: { parts: [{ text: '' }], role: 'model' }, ...(!step.noFinish && { finishReason: 'STOP' }), index: 0 }],
        usageMetadata: { promptTokenCount: usage.input, cachedContentTokenCount: usage.cached, candidatesTokenCount: usage.output, thoughtsTokenCount: usage.thoughts, totalTokenCount: usage.input + usage.output + usage.thoughts },
      };
      res.end(`data: ${JSON.stringify(last)}${eol}${eol}`);
    }
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    requests,
    next(...steps) {
      script.push(...steps);
    },
    pending: () => script.length,
    reset() {
      script.length = 0; // steps a test queued but never used must not leak into the next test
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
