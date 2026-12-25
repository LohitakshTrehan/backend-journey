// How many GPUs a crowd needs (Chapter 48).
import { H100, LLAMA_8B, cacheTokens, passMs } from './gpu.mjs';

// The most users one GPU can write for at once. Each has contextTokens tokens in the cache; the first
// sharedTokens of them are the same for everyone, so they're stored once. Each must get at least
// tokensPerSecond tokens a second. efficiency is the share of passMs's speed that the real server
// reaches: at 0.5, a pass takes twice as long as passMs says. Every pass still fetches the whole
// contextTokens for each user, the shared ones too.
//
// Returns { users, each, limit }: each is the tokens a second each of them really gets with that many on
// the GPU, which can be more than they were promised; limit is 'memory' when one more user wouldn't fit
// in the cache, and 'speed' when one more would fit, but would make every pass too slow. users is 0 when
// not even one can be served, for the reason limit gives, and then each is 0 too.
export function usersPerGpu(gpu, model, { contextTokens, sharedTokens = 0, tokensPerSecond, efficiency = 1, use = 0.9 }) {
  throw new Error('usersPerGpu: not written yet (Step 6)');
}

// The GPUs for onlineUsers people, each asking a question every secondsBetweenQuestions on average, with
// a prompt of promptTokens, whose first sharedTokens are the same for everyone, and an answer of
// outputTokens, written at tokensPerSecond or faster.
//
// - questionsPerSecond: how many arrive.
// - usersPerGpu: usersPerGpu's users, each with the prompt and the whole answer in the cache.
// - answering: how many answers are being written at any moment, when every GPU has as many as that.
//   Little's law (Chapter 25): how many arrive a second, times how many seconds each takes to write.
// - writingGpus: answering divided by usersPerGpu. Not rounded.
// - readingGpus: the GPUs kept busy by nothing but reading prompts: the prompt tokens that arrive a
//   second, less the shared ones, times the arithmetic each needs, 2 operations per weight, at this
//   efficiency. Not rounded.
// - gpus: the two added, divided by targetUtilization, rounded up, plus spares.
//
// A RangeError when one GPU can't serve even one of these users. Adding the two kinds of GPU is
// cautious: a pass can read prompts with arithmetic that writing leaves unused.
export function plan({
  onlineUsers, secondsBetweenQuestions, promptTokens, sharedTokens = 0, outputTokens, tokensPerSecond,
  efficiency = 1, targetUtilization = 0.7, spares = 0, gpu = H100, model = LLAMA_8B,
}) {
  throw new Error('plan: not written yet (Step 6)');
}
