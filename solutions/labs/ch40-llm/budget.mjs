// Fitting a conversation into a context window (Chapter 40). A model reads everything it's sent, every
// time: the system message, the whole history and the new question, and the answer it writes takes room
// in the same window. When a chat outgrows the window, something has to go.

// Keeps a conversation within a model's window. messages is [{ role, content }], oldest first, with
// roles 'system', 'user' and 'assistant'; the last message is the question being asked now. count(text)
// returns a text's tokens, and each message costs perMessage more, for the chat template's markers
// around it. reserve is the room kept for the answer.
//
// Every system message is kept, and so is the last message. Then the newest earlier messages are kept,
// newest first, while they fit, and the oldest are dropped, whole: a message that doesn't fit stops
// the search, so nothing older than it is kept. The kept history must start with a user message, as
// chat templates expect, so a leading assistant message is dropped too. Returns { messages (in their
// original order), dropped (how many), tokens (the kept messages' total) }. Throws a RangeError if the
// system messages and the last message alone don't fit.
export function fitToBudget(messages, { contextTokens, reserve = 0, count, perMessage = 4 }) {
  if (messages.length === 0) throw new RangeError('no messages');
  const cost = (m) => count(m.content) + perMessage;
  const limit = contextTokens - reserve;
  const lastIndex = messages.length - 1;
  const keep = new Set([lastIndex]);
  let tokens = cost(messages[lastIndex]);
  messages.forEach((m, i) => {
    if (m.role === 'system' && i !== lastIndex) {
      keep.add(i);
      tokens += cost(m);
    }
  });
  if (tokens > limit) throw new RangeError(`the system messages and the last message need ${tokens} tokens, but only ${limit} fit`);
  const history = [];
  for (let i = lastIndex - 1; i >= 0; i--) {
    if (messages[i].role === 'system') continue;
    const c = cost(messages[i]);
    if (tokens + c > limit) break;
    tokens += c;
    history.unshift(i);
  }
  while (history.length > 0 && messages[history[0]].role !== 'user') tokens -= cost(messages[history.shift()]);
  for (const i of history) keep.add(i);
  const kept = messages.filter((m, i) => keep.has(i));
  return { messages: kept, dropped: messages.length - kept.length, tokens };
}
