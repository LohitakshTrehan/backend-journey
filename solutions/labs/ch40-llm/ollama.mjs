// A small client for Ollama's API (Chapter 40), with plain fetch. Ollama listens on
// http://localhost:11434 unless OLLAMA_HOST says otherwise. Chapter 41 puts a client like this behind
// an interface, with streaming, timeouts and retries; the experiments only need one answer at a time.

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
  return JSON.parse(text);
}

// One answer, not streamed. options are the model's settings: temperature, top_k, top_p, seed,
// num_predict (the most tokens to write) and num_ctx (the context window to load the model with).
// raw: true sends the prompt as it is, without the chat template, so prompt_eval_count counts only its
// own tokens (plus a start token for some models). think turns a thinking model's reasoning on or off.
// keepAlive: 0 unloads the model straight after, to free its memory.
export function generate({ model, prompt, system, images, raw, think, options, keepAlive, logprobs, topLogprobs }, opts) {
  const body = { model, prompt, stream: false };
  if (system !== undefined) body.system = system;
  if (images) body.images = images;
  if (raw !== undefined) body.raw = raw;
  if (think !== undefined) body.think = think;
  if (options) body.options = options;
  if (keepAlive !== undefined) body.keep_alive = keepAlive;
  if (logprobs) body.logprobs = true;
  if (topLogprobs) body.top_logprobs = topLogprobs;
  return post('/api/generate', body, opts);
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
