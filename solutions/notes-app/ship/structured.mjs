// Structured output you can trust (Chapter 47): parse the reply, validate it, and give the model one
// chance to repair it, with the problems named. A schema the server enforces (Chapter 45's
// response_format) prevents most failures; validation catches what a schema can't say.
import { ModelError } from '../models/errors.mjs';

export class StructuredError extends Error {
  constructor(message, { errors, reply, attempts, usage }) {
    super(message);
    this.name = 'StructuredError';
    this.code = 'invalid_output';
    this.errors = errors;
    this.reply = reply;
    this.attempts = attempts;
    this.usage = usage;
  }
}

// The JSON object in a reply: the text from its first "{" to its last "}", parsed. A fence or a
// sentence around it is fine here; the caller validates what's inside. Null when there's none.
export function parseObject(reply) {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start === -1 || end < start) return null;
  try {
    return JSON.parse(reply.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function collect(model, options) {
  let text = '';
  for await (const event of model.stream(options)) {
    if (event.type === 'text') text += event.text;
    else if (event.type === 'done') return { text, usage: event.usage };
  }
  throw new ModelError('incomplete', 'the stream ended before the model was done');
}

const addUsage = (a, b) => ({ inputTokens: a.inputTokens + (b.inputTokens ?? 0), outputTokens: a.outputTokens + (b.outputTokens ?? 0) });

// Asks for a structured reply, and repairs it at most `repairs` times. validate(value) returns a list
// of problems ([] when it's valid). Each try: read the whole reply, parseObject it (no object is the
// problem 'not a JSON object'), validate it; valid, resolve to { value, attempts, usage }, attempts
// counting from 1 and usage the tokens of every try added up. Invalid, and repairs remain: ask again
// with the conversation so far, the bad reply as the assistant's turn, then a user turn:
//   Your reply was not valid: <the problems, joined by "; ">. Reply with the corrected JSON object only.
// No repairs left: throw a StructuredError, 'the model gave no valid reply', with the last problems,
// the last reply, the attempts and the usage. A model error is thrown as it is.
//
// TODO (Step 4).
export async function generateStructured({ model, prompt, validate, maxTokens = 300, repairs = 1, signal }) {
  let messages = prompt.messages;
  let usage = { inputTokens: 0, outputTokens: 0 };
  for (let attempt = 1; ; attempt++) {
    const reply = await collect(model, { system: prompt.system, messages, maxTokens, signal });
    usage = addUsage(usage, reply.usage);
    const value = parseObject(reply.text);
    const problems = value === null ? ['not a JSON object'] : validate(value);
    if (problems.length === 0) return { value, attempts: attempt, usage };
    if (attempt > repairs) throw new StructuredError('the model gave no valid reply', { errors: problems, reply: reply.text, attempts: attempt, usage });
    messages = [...messages, { role: 'assistant', content: reply.text }, { role: 'user', content: `Your reply was not valid: ${problems.join('; ')}. Reply with the corrected JSON object only.` }];
  }
}
