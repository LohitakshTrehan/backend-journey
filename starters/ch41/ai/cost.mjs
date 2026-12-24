// What a model call costs (Chapter 41), in whole micro-dollars. costMicros is Chapter 40's, copied.

// The cost of one call, rounded up once. usage counts tokens; price is micro-dollars per million
// tokens. Cached input tokens are part of inputTokens, at their own price; thinking is billed as output.
export function costMicros(usage, price) {
  const { inputTokens = 0, cachedInputTokens = 0, outputTokens = 0, thinkingTokens = 0 } = usage;
  for (const [name, n] of Object.entries({ inputTokens, cachedInputTokens, outputTokens, thinkingTokens })) {
    if (!Number.isInteger(n) || n < 0) throw new RangeError(`${name} must be a whole number, 0 or more`);
  }
  if (cachedInputTokens > inputTokens) throw new RangeError('cachedInputTokens is part of inputTokens, so it cannot be more');
  const cachedPrice = price.cachedInput ?? price.input;
  const total = (inputTokens - cachedInputTokens) * price.input + cachedInputTokens * cachedPrice + (outputTokens + thinkingTokens) * price.output;
  return Math.ceil(total / 1_000_000);
}

// A guess at a text's tokens before the model has counted them: one per 3 bytes of UTF-8. Real
// tokenizers average about 4 characters a token in English, so this guesses high, which is the safe
// side for a budget. It's only a guess: the model's own count replaces it when the call ends.
export function estimateTokens(text) {
  return Math.ceil(Buffer.byteLength(text, 'utf8') / 3);
}

// The prompt's guessed tokens: the system message and every message.
export function promptTokens({ system = '', messages }) {
  return estimateTokens(system) + messages.reduce((n, m) => n + estimateTokens(m.content), 0);
}

// The most a prompt can be, in tokens: no tokenizer makes more tokens of text than the text has bytes,
// since each token stands for at least one byte, so its bytes bound it, plus 8 tokens a message for the
// chat template's markers. A guess (estimateTokens) can be low, as digits are a token each: a reservation
// needs a bound.
export function maxPromptTokens({ system = '', messages }) {
  const bytes = (text) => Buffer.byteLength(text, 'utf8');
  return bytes(system) + messages.reduce((n, m) => n + bytes(m.content), 0) + 8 * (messages.length + (system ? 1 : 0));
}

// The most a call can cost, for its reservation: the prompt at maxPromptTokens, once for each try, since
// a try that times out may have been read and billed already, and the whole answer at maxTokens.
export function worstCaseMicros(prompt, maxTokens, price, tries = 1) {
  return costMicros({ inputTokens: tries * maxPromptTokens(prompt), outputTokens: maxTokens }, price);
}

// What an ended call is charged: { usage, costMicros, estimated }. usage is the model's own count, if it
// finished. If it began to answer and didn't finish (began), it never reported its usage, so the prompt
// and the words that arrived (text) are estimated. unanswered lists the prices of the tries that may
// have been read without an answer (openStream's onUnanswered): each is charged the prompt, estimated.
export function chargeFor({ prompt, price, usage = null, began = false, text = '', unanswered = [] }) {
  const promptCount = promptTokens(prompt);
  const answer = usage ?? (began ? { inputTokens: promptCount, outputTokens: estimateTokens(text) } : { inputTokens: 0, outputTokens: 0 });
  const answerCost = usage || began ? costMicros(answer, price) : 0;
  return {
    usage: { ...answer, inputTokens: answer.inputTokens + promptCount * unanswered.length },
    costMicros: unanswered.reduce((sum, p) => sum + costMicros({ inputTokens: promptCount }, p), answerCost),
    estimated: (!usage && began) || unanswered.length > 0,
  };
}
