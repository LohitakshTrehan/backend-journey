// Chooses the model for Chapter 45's commands: Chapter 41's modelFromEnv, plus MODEL_PROVIDER=openai
// for a server that speaks OpenAI's format, such as mlx_lm.server running your fine-tune:
//   OPENAI_URL      the server's root (default http://localhost:8080, mlx_lm.server's port)
//   MODEL_NAME      the name the server knows the model by (mlx_lm.server: default_model)
//   MODEL_LABEL     the name to record it under in runs, such as gemma-3-1b-form-lora
//   OPENAI_API_KEY  for a hosted server; a local one needs none
import { modelFromEnv, SHADOW_PRICE } from '../models/index.mjs';
import { createOpenAiModel } from '../models/openai.mjs';

export function modelFor(env = process.env, prefix = 'MODEL') {
  const provider = env[`${prefix}_PROVIDER`] ?? 'ollama';
  if (provider === 'openai') {
    return createOpenAiModel({
      url: env.OPENAI_URL ?? 'http://localhost:8080',
      model: env[`${prefix}_NAME`] ?? 'default_model',
      label: env[`${prefix}_LABEL`],
      apiKey: env.OPENAI_API_KEY ?? null,
      price: SHADOW_PRICE,
    });
  }
  return modelFromEnv({ ...env, MODEL_PROVIDER: provider, MODEL_NAME: env[`${prefix}_NAME`] });
}
