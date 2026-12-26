// How fast a model read and wrote (Chapter 40), from the timings Ollama returns with every answer.
// Reading the prompt (prefill) works on all its tokens at once; writing (decode) makes one token at a
// time, so the two speeds differ a lot, and are reported apart.

// From one /api/generate or /api/chat response. Ollama gives durations in nanoseconds:
// load_duration, prompt_eval_duration, eval_duration and total_duration, with prompt_eval_count and
// eval_count tokens. prompt_eval_count is the whole prompt, and prompt_eval_cached_count is the part
// Ollama still had from an earlier call, but prompt_eval_duration covers reading only the rest: leave
// the cached tokens out of the reading speed. Returns { promptTokens, promptPerSecond, outputTokens,
// outputPerSecond, loadSeconds, totalSeconds }. promptTokens is the whole prompt. A speed is null when
// its duration is 0 or missing, and a count that's missing is 0.
export function speedOf(r) {
  const seconds = (ns) => (ns ?? 0) / 1e9;
  const rate = (n, ns) => (ns > 0 ? n / seconds(ns) : null);
  const promptTokens = r.prompt_eval_count ?? 0;
  const outputTokens = r.eval_count ?? 0;
  return {
    promptTokens,
    promptPerSecond: rate(promptTokens - (r.prompt_eval_cached_count ?? 0), r.prompt_eval_duration),
    outputTokens,
    outputPerSecond: rate(outputTokens, r.eval_duration),
    loadSeconds: seconds(r.load_duration),
    totalSeconds: seconds(r.total_duration),
  };
}
