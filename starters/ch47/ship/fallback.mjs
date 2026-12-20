// A fallback chain (Chapter 47): the local model first, a hosted one when it fails, and search
// results with no answer when both do. Each link has its own circuit breaker (Chapter 38), so a model
// that's down is skipped at once instead of being waited on for every question.
import { openStream as defaultOpenStream } from '../ai/ask.mjs';
import { redactPrompt } from './redact.mjs';

// links: [{ name, model, breaker, hosted }], in order. A hosted link gets the prompt with personal
// data replaced (redactPrompt); a local one gets it as it is.
export function createFallbackChain(links, { openStream = defaultOpenStream } = {}) {
  return {
    links,
    // Opens the first link that answers. For each link in order: prompt = the link's prompt (redacted
    // if hosted); try openStream({ model, prompt, maxTokens, signal, breaker, retries, ...rest }) with
    // the link's own model and breaker (retries: the link's own, or 0: a fallback is a faster retry).
    // It answers: resolve to { link, opened, entities (the redaction's, or [] for a local link), tried }.
    // It fails: if signal aborted, throw signal.reason at once; else add { name, error: the error's code
    // (or its name) } to tried, and go on. Every link failed: resolve to { link: null, opened: null,
    // entities: [], tried }: the caller shows search results alone.
    //
    // TODO (Step 5).
    async open({ prompt, maxTokens, signal, ...rest }) {
      throw new Error('open: not written yet (Step 5)');
    },
  };
}
