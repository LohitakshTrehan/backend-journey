// What one pass of a model costs, and how many conversations a GPU can hold (Chapter 48).
//
// The numbers are a floor, not a forecast: they count fetching from memory and doing arithmetic, and
// nothing else. A real server is slower. They come from the formulas in "All About Transformer Inference"
// (https://jax-ml.github.io/scaling-book/inference/).

// NVIDIA's H100 SXM, from its datasheet: 80 GB of memory, 3.35 TB a second from it, and about 990 trillion
// 16-bit operations a second (the datasheet's 1,979 trillion counts a trick that skips zeros).
export const H100 = { name: 'H100', bytes: 80e9, bytesPerSecond: 3.35e12, opsPerSecond: 990e12 };

// Llama 3.1 8B, from its config.json, with 2 bytes for each weight and each cached value.
export const LLAMA_8B = {
  name: 'Llama 3.1 8B', weights: 8.03e9, weightBytes: 16.06e9, layers: 32, kvHeads: 8, headDim: 128, valueBytes: 2,
};

// The KV cache's bytes for one token: every layer keeps kvHeads keys and kvHeads values, and each key or
// value is headDim numbers of valueBytes bytes.
export function kvBytesPerToken({ layers, kvHeads, headDim, valueBytes }) {
  throw new Error('kvBytesPerToken: not written yet (Step 1)');
}

// How many tokens of KV cache fit beside the weights, when the server may use this share of the GPU's
// memory. A whole number, rounded down. A RangeError when the weights alone don't fit in that share.
export function cacheTokens(gpu, model, { use = 0.9 } = {}) {
  throw new Error('cacheTokens: not written yet (Step 1)');
}

// The least time one pass can take, in milliseconds. tokens is how many tokens the pass works on: one
// for each request that's writing, and every prompt token it reads. cached is how many tokens of KV
// cache its requests have between them. First the GPU fetches all that cache from memory. Then two things
// happen at once, so only the slower one counts: it fetches the weights, once, however many tokens there
// are, and it does 2 operations per weight for each token.
export function passMs(gpu, model, { tokens, cached }) {
  throw new Error('passMs: not written yet (Step 1)');
}
