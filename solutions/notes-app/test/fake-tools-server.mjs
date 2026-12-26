// A fake Ollama for Chapter 46's tests: POST /api/chat, not streamed, with tool calls. Like Chapter
// 41's fake model server, it follows a script: next(...steps) queues one step per request, and a
// request with no step left gets { kind: 'answer', text: 'Done.' }. Steps:
//   { kind: 'answer', text }                     a reply with text and no tool calls
//   { kind: 'calls', calls, text }               tool calls: [{ name, arguments, id }]; with stringArgs
//                                                the arguments go as JSON strings, and without ids
//   { kind: 'status', status, retryAfter, body } that status, and an error body
//   { kind: 'error', message }                   200, with {"error": message}
//   { kind: 'hang' }                             nothing, not even the headers
//   { kind: 'partial' }                          the headers and the start of the body, then nothing
//   { kind: 'cut', status, retryAfter }          that status (default 200) and the start of a body, then
//                                                the connection breaks
//   { kind: 'reply', fn }                        fn(body) returns the step to use, for a model that
//                                                reacts to what it reads
// Each reply reports 50 prompt tokens and 10 output tokens unless the step says otherwise (usage), and
// done_reason 'stop' unless it has a doneReason ('length': cut short at num_predict).
// requests holds { body, aborted, closed } for each request.
import http from 'node:http';

export async function startFakeToolsServer() {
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
    const record = { path: req.url, body, aborted: false, finished: false, closed: new Promise((r) => (resolveClosed = r)) };
    requests.push(record);
    res.on('close', () => {
      if (!record.finished) record.aborted = true;
      resolveClosed();
    });
    let step = script.shift() ?? { kind: 'answer', text: 'Done.' };
    if (step.kind === 'reply') step = step.fn(body);
    if (step.kind === 'hang') return;
    if (step.kind === 'partial') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"message":');
      return;
    }
    if (step.kind === 'cut') {
      res.writeHead(step.status ?? 200, { 'content-type': 'application/json', ...(step.retryAfter !== undefined && { 'retry-after': String(step.retryAfter) }) });
      res.write('{"error":"the mod', () => res.destroy());
      return;
    }
    const send = (status, json) => {
      record.finished = true;
      const headers = { 'content-type': 'application/json' };
      if (step.retryAfter !== undefined) headers['retry-after'] = String(step.retryAfter);
      res.writeHead(status, headers).end(JSON.stringify(json));
    };
    if (step.kind === 'status') return send(step.status, step.body ?? { error: `fake error ${step.status}` });
    if (step.kind === 'error') return send(200, { error: step.message });
    const usage = { input: 50, output: 10, ...step.usage };
    const message = { role: 'assistant', content: step.text ?? '' };
    if (step.kind === 'calls') {
      message.tool_calls = step.calls.map((c, i) => ({
        ...(!step.stringArgs && { id: c.id ?? `call_fake_${requests.length}_${i}` }),
        function: { index: i, name: c.name, arguments: step.stringArgs ? JSON.stringify(c.arguments) : c.arguments },
      }));
    }
    send(200, { model: body?.model, created_at: new Date().toISOString(), message, done: true, done_reason: step.doneReason ?? 'stop', prompt_eval_count: usage.input, eval_count: usage.output });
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
