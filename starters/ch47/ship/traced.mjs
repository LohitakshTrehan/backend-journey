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
  throw new Error('tracedModel: not written yet (Step 7)');
}
