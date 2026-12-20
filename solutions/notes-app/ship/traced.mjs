// A span for every model call (Chapter 47), with OpenTelemetry's semantic conventions for generative
// AI (gen_ai.*), so Chapter 11's traces show which model answered, how long the first token took, how
// many tokens it used and what it cost, next to the request it served.
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { costMicros } from '../ai/cost.mjs';

export const PROVIDERS = { ollama: 'ollama', gemini: 'gcp.gemini', openai: 'openai', fake: 'fake' };

// Wraps an adapter: the same { provider, name, price, stream }, whose stream records one span, named
// "chat <model name>", of kind CLIENT, with gen_ai.operation.name "chat", gen_ai.provider.name
// (PROVIDERS[provider], or the provider itself), gen_ai.request.model and gen_ai.request.max_tokens
// (maxTokens, 512 if not given), from the start. When the first text arrives:
// gen_ai.response.time_to_first_chunk, in seconds. At the done event: gen_ai.usage.input_tokens,
// gen_ai.usage.output_tokens, gen_ai.response.finish_reasons ([finishReason]), and app.cost_micros
// (Chapter 40's costMicros at the model's price); a call that succeeds leaves the status unset, as the
// conventions ask.
// An error: error.type (its code, or its name), recordException, status ERROR, and it's rethrown. A
// consumer that stops early (the browser left): app.cancelled true. Whatever happens, the span ends
// once. With a meter, it also records the histograms gen_ai.client.operation.duration (seconds) and
// gen_ai.client.token.usage (one point for input, one for output, with gen_ai.token.type), each with
// gen_ai.operation.name, gen_ai.provider.name and gen_ai.request.model.
//
// TODO (Step 7).
export function tracedModel(model, { tracer, meter = null, now = () => performance.now() }) {
  const duration = meter?.createHistogram('gen_ai.client.operation.duration', { unit: 's', description: 'GenAI operation duration' });
  const tokens = meter?.createHistogram('gen_ai.client.token.usage', { unit: '{token}', description: 'Tokens used by GenAI operations' });
  const base = { 'gen_ai.operation.name': 'chat', 'gen_ai.provider.name': PROVIDERS[model.provider] ?? model.provider, 'gen_ai.request.model': model.name };
  return {
    ...model,
    async *stream(options) {
      const span = tracer.startSpan(`chat ${model.name}`, { kind: SpanKind.CLIENT, attributes: { ...base, 'gen_ai.request.max_tokens': options.maxTokens ?? 512 } });
      const started = now();
      let first = true;
      let finished = false;
      try {
        for await (const event of model.stream(options)) {
          if (event.type === 'text' && first) {
            first = false;
            span.setAttribute('gen_ai.response.time_to_first_chunk', (now() - started) / 1000);
          }
          if (event.type === 'done') {
            const u = event.usage;
            span.setAttributes({ 'gen_ai.usage.input_tokens': u.inputTokens, 'gen_ai.usage.output_tokens': u.outputTokens, 'gen_ai.response.finish_reasons': [event.finishReason], 'app.cost_micros': costMicros(u, model.price) });
            tokens?.record(u.inputTokens, { ...base, 'gen_ai.token.type': 'input' });
            tokens?.record(u.outputTokens, { ...base, 'gen_ai.token.type': 'output' });
            finished = true;
          }
          yield event;
        }
      } catch (err) {
        span.setAttribute('error.type', err?.code ?? err?.name ?? 'Error');
        span.recordException(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message: err?.message });
        finished = true;
        throw err;
      } finally {
        if (!finished) span.setAttribute('app.cancelled', true);
        duration?.record((now() - started) / 1000, base);
        span.end();
      }
    },
  };
}
