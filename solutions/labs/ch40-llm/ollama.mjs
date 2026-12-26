// A small client for Ollama's API (Chapter 40), with plain fetch. Ollama listens on
// http://localhost:11434 unless OLLAMA_HOST says otherwise. Chapter 41 puts a client like this behind
// an interface, passes each answer on as it's written, and adds timeouts and retries; the experiments
// only need whole answers, one at a time.

export const OLLAMA = process.env.OLLAMA_URL ?? 'http://localhost:11434';

async function post(path, body, { host = OLLAMA, signal } = {}) {
  const res = await fetch(`${host}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text;
    try {
      message = JSON.parse(text).error ?? text;
    } catch {}
    throw Object.assign(new Error(`ollama ${path}: ${res.status} ${message}`), { status: res.status, ollamaError: message });
  }
  return text;
}

// One answer. It's streamed, one line of JSON per piece, and joined here into the object that
// stream: false returns: without streaming, Ollama sends nothing until the last token is written, and
// Node's fetch gives up on a response that hasn't started after 300 seconds.
// options are the model's settings: temperature, top_k, top_p, seed, num_predict (the most tokens to
// write) and num_ctx (the context window to load the model with).
// raw: true sends the prompt as it is, without the chat template, so prompt_eval_count counts only its
// own tokens (plus a start token for some models). think turns a thinking model's reasoning on or off.
// keepAlive: 0 unloads the model straight after, to free its memory.
export async function generate({ model, prompt, system, images, raw, think, options, keepAlive, logprobs, topLogprobs }, opts) {
  const body = { model, prompt, stream: true };
  if (system !== undefined) body.system = system;
  if (images) body.images = images;
  if (raw !== undefined) body.raw = raw;
  if (think !== undefined) body.think = think;
  if (options) body.options = options;
  if (keepAlive !== undefined) body.keep_alive = keepAlive;
  if (logprobs) body.logprobs = true;
  if (topLogprobs) body.top_logprobs = topLogprobs;
  const lines = (await post('/api/generate', body, opts)).trim().split('\n').map((line) => JSON.parse(line));
  const last = lines.at(-1);
  if (!last.done) {
    const message = last.error ?? 'the answer stopped before its last line';
    throw Object.assign(new Error(`ollama /api/generate: ${message}`), { status: 500, ollamaError: message });
  }
  const answer = { ...last, response: lines.map((line) => line.response ?? '').join('') };
  const thinking = lines.map((line) => line.thinking ?? '').join('');
  const tokens = lines.flatMap((line) => line.logprobs ?? []);
  if (thinking) answer.thinking = thinking;
  if (tokens.length) answer.logprobs = tokens;
  return answer;
}

// The models loaded now, with the memory each takes (size, in bytes).
export async function loaded({ host = OLLAMA } = {}) {
  const res = await fetch(`${host}/api/ps`);
  if (!res.ok) throw new Error(`ollama /api/ps: ${res.status}`);
  return (await res.json()).models ?? [];
}

// Unloads a model now: a request with no prompt and keep_alive 0.
export async function unload(model, opts) {
  await post('/api/generate', { model, keep_alive: 0 }, opts);
}

// Whether a model is installed (ollama pull has fetched it).
export async function installed(model, { host = OLLAMA } = {}) {
  const res = await fetch(`${host}/api/tags`);
  if (!res.ok) throw new Error(`ollama /api/tags: ${res.status}`);
  const names = (await res.json()).models.map((m) => m.name);
  return names.includes(model) || names.includes(`${model}:latest`);
}
