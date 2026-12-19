// What a call costs (Chapter 40). Providers charge per million tokens, with a price for input and a
// higher one for output, and thinking tokens are billed as output. Money stays in whole units, as in
// Chapter 34: here, micro-dollars (millionths of a dollar), so $0.10 is 100,000.

// The cost of one call, in whole micro-dollars, rounded up. usage is { inputTokens, cachedInputTokens,
// outputTokens, thinkingTokens }: inputTokens counts every input token, cached ones included, and
// cachedInputTokens says how many of them the provider had cached. price is { input, cachedInput,
// output }, each in micro-dollars per million tokens (Gemini 2.5 Flash-Lite's $0.10 per million input
// tokens is 100,000); cachedInput defaults to input. Rounds once, at the end, and up, so a bill is
// never undercounted. Throws a RangeError for a count that isn't a whole number of 0 or more, or for
// more cached tokens than input tokens.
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

// Micro-dollars as dollars, for printing: 1_234_567 is "$1.234567".
export function dollars(micros) {
  const sign = micros < 0 ? '-' : '';
  const m = Math.abs(micros);
  return `${sign}$${Math.floor(m / 1_000_000)}.${String(m % 1_000_000).padStart(6, '0')}`;
}
