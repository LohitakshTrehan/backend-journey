// Chooses the model for Chapter 45's commands: Chapter 41's modelFromEnv, plus MODEL_PROVIDER=openai
// for a server that speaks OpenAI's format, such as mlx_lm.server running your fine-tune, or Ollama's
// own /v1 endpoint:
//   OPENAI_URL         the server's root (default http://localhost:8080, mlx_lm.server's port;
//                      Ollama's is http://localhost:11434)
//   MODEL_NAME         the name the server knows the model by (mlx_lm.server: default_model)
//   MODEL_LABEL        the name to record it under in runs, such as gemma-3-1b-form-lora
//   MODEL_TEMPERATURE  the sampling temperature, sent with every request (default 0: the same input
//                      gives the same answer, so two rows of a comparison differ only by the model)
//   MODEL_REASONING_EFFORT  none turns a thinking model's thinking off (Gemma 4 on Ollama's /v1)
//   OPENAI_API_KEY     for a hosted server; a local one needs none
// With another prefix, such as JUDGE, the same settings are read as JUDGE_PROVIDER, JUDGE_MODEL (as in
// Chapter 44), JUDGE_URL, JUDGE_LABEL, JUDGE_TEMPERATURE and JUDGE_REASONING_EFFORT.
import { modelFromEnv, SHADOW_PRICE } from '../models/index.mjs';
import { createOpenAiModel } from '../models/openai.mjs';

export function modelFor(env = process.env, prefix = 'MODEL') {
  const provider = env[`${prefix}_PROVIDER`] ?? 'ollama';
  const name = prefix === 'MODEL' ? env.MODEL_NAME : env[`${prefix}_MODEL`];
  if (provider === 'openai') {
    const url = env[`${prefix}_URL`] ?? env.OPENAI_URL ?? 'http://localhost:8080';
    const model = createOpenAiModel({
      url,
      model: name ?? 'default_model',
      label: env[`${prefix}_LABEL`],
      apiKey: env.OPENAI_API_KEY ?? null,
      temperature: Number(env[`${prefix}_TEMPERATURE`] ?? 0),
      reasoningEffort: env[`${prefix}_REASONING_EFFORT`] ?? null,
      price: SHADOW_PRICE,
    });
    // Where the model runs, so compare.mjs can ask an Ollama behind /v1 to unload it.
    return { ...model, server: { url, model: name ?? 'default_model' } };
  }
  return modelFromEnv({ ...env, MODEL_PROVIDER: provider, MODEL_NAME: name });
}
