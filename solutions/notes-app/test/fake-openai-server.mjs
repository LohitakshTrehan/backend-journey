// A fake server for OpenAI's chat completions API (Chapter 45's tests, and later chapters'): POST
// /v1/chat/completions, streamed as server-sent events, the format mlx_lm.server, llama.cpp's server,
// vLLM and Ollama's /v1 speak. Like Chapter 41's fake model server, it follows a script: next(...steps)
// queues one step per request, and a request with no step left gets { kind: 'ok' }. Steps:
//   { kind: 'ok', tokens, usage, finishReason, reasoning, noUsage, delayMs, crlf, reply, finishWithLast, usageTwice, finishBefore, holdOpen }
//       streams a role chunk, then each token as a delta (a reasoning step first sends each of its
//       pieces as delta.reasoning and delta.reasoning_content, the two names servers use), then a chunk
//       with finish_reason (unless finishReason is null), then a usage chunk with empty choices (only
//       when the request asked for it and noUsage isn't set), then data: [DONE]. usage is { input,
//       output, cached, reasoning }; reply(body) may return the tokens from the request body instead.
//       finishWithLast sends the last token in the chunk that carries finish_reason, as vLLM does;
//       usageTwice sends an early usage chunk (1 and 1) before the real one; finishBefore sends a chunk
//       with that finish_reason before the real one; holdOpen keeps the connection open after data:
//       [DONE]
//   { kind: 'status', status, retryAfter, body }   answers with that status and an error body (cutBody: a
//                                                  body that breaks off)
//   { kind: 'error-chunk', after }                 `after` tokens, then a chunk with an "error" field
//   { kind: 'eof', after, finish, usage }          `after` tokens (then a finish_reason chunk, with finish,
//                                                  and a usage chunk, with usage), then ends the response
//                                                  with no [DONE]
//   { kind: 'bad-chunk', after }                   `after` tokens, then a data line that isn't JSON,
//                                                  then data: [DONE]
//   { kind: 'cut', after }                         `after` tokens, then drops the connection
//   { kind: 'stall', after }                       `after` tokens, then sends nothing more
//   { kind: 'hang' }                               sends nothing, not even the headers
// requests holds one record per request: { path, headers, body, aborted, closed }.
import http from 'node:http';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startFakeOpenAiServer() {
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
    let resolveClosed;
    const record = { path: req.url, headers: req.headers, body, aborted: false, finished: false, closed: new Promise((r) => (resolveClosed = r)) };
    requests.push(record);
    res.on('close', () => {
      if (!record.finished) record.aborted = true;
      resolveClosed();
    });
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      record.finished = true;
      return res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'not found' } }));
    }
    const step = script.shift() ?? { kind: 'ok' };
    if (step.kind === 'status') {
      const headers = { 'content-type': 'application/json' };
      if (step.retryAfter !== undefined) headers['retry-after'] = String(step.retryAfter);
      record.finished = true;
      if (step.cutBody) {
        res.writeHead(step.status, { ...headers, 'content-length': 500 }).write('{"error":');
        await sleep(10);
        return res.socket.destroy();
      }
      return res.writeHead(step.status, headers).end(JSON.stringify(step.body ?? { error: { message: `fake error ${step.status}`, type: 'server_error' } }));
    }
    if (step.kind === 'hang') return;
    const eol = step.crlf ? '\r\n' : '\n';
    const send = (data) => res.write(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}${eol}${eol}`);
    const chunk = (delta, finish = null) => ({ id: 'chatcmpl-fake', object: 'chat.completion.chunk', created: 0, model: body?.model, choices: [{ index: 0, delta, finish_reason: finish }] });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.flushHeaders();
    const tokens = step.reply ? step.reply(body) : step.tokens ?? ['Hello', ' there', '.'];
    const count = step.kind === 'ok' ? tokens.length : (step.after ?? 0);
    send(chunk({ role: 'assistant', content: '' }));
    for (const piece of step.reasoning ?? []) send(chunk({ reasoning: piece, reasoning_content: piece }));
    const together = step.kind === 'ok' && step.finishWithLast && step.finishReason !== null && count > 0;
    for (let i = 0; i < (together ? count - 1 : count); i++) {
      if (step.delayMs) await sleep(step.delayMs);
      if (res.destroyed) return;
      send(chunk({ content: tokens[i % tokens.length] }));
    }
    if (together) send(chunk({ content: tokens[(count - 1) % tokens.length] }, step.finishReason ?? 'stop'));
    if (step.kind === 'stall') return;
    if (step.kind === 'cut') {
      await sleep(10);
      return res.socket.destroy();
    }
    if (step.kind === 'error-chunk') {
      send({ error: { message: 'fake error in the stream', type: 'server_error' } });
      record.finished = true;
      return res.end();
    }
    if (step.kind === 'bad-chunk') {
      send('{"choices": [');
      send('[DONE]');
      record.finished = true;
      return res.end();
    }
    if (step.kind === 'eof') {
      if (step.finish) send(chunk({}, 'stop'));
      if (step.usage) send({ id: 'chatcmpl-fake', object: 'chat.completion.chunk', created: 0, model: body?.model, choices: [], usage: { prompt_tokens: 21, completion_tokens: step.after ?? 0, total_tokens: 21 + (step.after ?? 0) } });
      record.finished = true;
      return res.end();
    }
    if (step.finishBefore) send(chunk({}, step.finishBefore));
    if (step.finishReason !== null && !together) send(chunk({}, step.finishReason ?? 'stop'));
    if (body?.stream_options?.include_usage && !step.noUsage && step.usageTwice) {
      send({ id: 'chatcmpl-fake', object: 'chat.completion.chunk', created: 0, model: body?.model, choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
    }
    if (body?.stream_options?.include_usage && !step.noUsage) {
      const u = { input: 21, output: tokens.length, cached: 0, reasoning: 0, ...step.usage };
      send({ id: 'chatcmpl-fake', object: 'chat.completion.chunk', created: 0, model: body?.model, choices: [], usage: {
        prompt_tokens: u.input, completion_tokens: u.output + u.reasoning, total_tokens: u.input + u.output + u.reasoning,
        prompt_tokens_details: { cached_tokens: u.cached }, completion_tokens_details: { reasoning_tokens: u.reasoning },
      } });
    }
    send('[DONE]');
    if (step.holdOpen) return;
    record.finished = true;
    res.end();
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    next(...steps) {
      script.push(...steps);
    },
    pending: () => script.length,
    reset() {
      script.length = 0;
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
