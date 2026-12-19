// A model that needs nothing (Chapter 41): it answers every question with the same short text, a word
// at a time, so the app runs with MODEL_PROVIDER=fake on a machine without Ollama or a key. Tests use
// the fake model server in test/fake-model-server.mjs instead, which speaks Ollama's and Gemini's
// protocols over HTTP, so the real adapters run.
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});

export function createFakeModel({ reply = 'This is the fake model. Set MODEL_PROVIDER=ollama to ask a real one.', delayMs = 30, price = { input: 0, output: 0 } } = {}) {
  return {
    provider: 'fake',
    name: 'fake',
    price,
    async *stream({ system = '', messages, signal }) {
      const words = reply.split(/(?<= )/);
      for (const word of words) {
        await sleep(delayMs, signal);
        yield { type: 'text', text: word };
      }
      const input = Math.ceil((system.length + messages.reduce((n, m) => n + m.content.length, 0)) / 4);
      yield { type: 'done', usage: { inputTokens: input, cachedInputTokens: 0, outputTokens: words.length, thinkingTokens: 0 }, finishReason: 'stop' };
    },
  };
}
