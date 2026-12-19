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
  throw new Error('fitToBudget: not written yet (Step 4)');
}
