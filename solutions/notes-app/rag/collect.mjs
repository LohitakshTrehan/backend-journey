// Reads a model's whole answer, for calls that don't stream to a browser (Chapter 43): the re-ranker's,
// and Chapter 44's. Resolves to { text, usage, finishReason }; a stream that ends without its done
// event rejects, as Chapter 41's route treats it.
import { ModelError } from '../models/errors.mjs';

export async function collectText(model, { system, messages, maxTokens, signal }) {
  let text = '';
  for await (const event of model.stream({ system, messages, maxTokens, signal })) {
    if (event.type === 'text') text += event.text;
    else if (event.type === 'done') return { text, usage: event.usage, finishReason: event.finishReason };
  }
  throw new ModelError('incomplete', 'the stream ended before the model was done');
}
