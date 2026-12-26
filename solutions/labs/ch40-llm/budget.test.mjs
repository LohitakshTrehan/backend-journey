import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitToBudget } from './budget.mjs';

// One token per word, to keep the arithmetic easy; each message also costs perMessage (4) tokens.
const count = (text) => text.split(/\s+/).filter(Boolean).length;
const words = (n, word = 'w') => Array(n).fill(word).join(' ');
const conversation = [
  { role: 'system', content: words(6, 'rule') }, // 10 tokens with its 4
  { role: 'user', content: words(20, 'q1') }, // 24
  { role: 'assistant', content: words(30, 'a1') }, // 34
  { role: 'user', content: words(10, 'q2') }, // 14
  { role: 'assistant', content: words(16, 'a2') }, // 20
  { role: 'user', content: words(6, 'q3') }, // 10: the question now
];

test('a conversation that fits is kept whole', () => {
  const { messages, dropped, tokens } = fitToBudget(conversation, { contextTokens: 200, reserve: 50, count });
  assert.deepEqual(messages, conversation);
  assert.equal(dropped, 0);
  assert.equal(tokens, 10 + 24 + 34 + 14 + 20 + 10);
  assert.equal(fitToBudget(conversation, { contextTokens: 112, count }).dropped, 0, 'a conversation that exactly fills the window fits');
});

test('the oldest messages go first, whole, and the system message and the question always stay', () => {
  // 70 tokens of room: system 10 + q3 10 = 20, then a2 (20) and q2 (14) fit, a1 (34) does not.
  const { messages, dropped, tokens } = fitToBudget(conversation, { contextTokens: 100, reserve: 30, count });
  assert.deepEqual(messages.map((m) => m.content.split(' ')[0]), ['rule', 'q2', 'a2', 'q3']);
  assert.equal(dropped, 2);
  assert.equal(tokens, 10 + 14 + 20 + 10);
});

test('the kept history starts with a user message, and nothing older than a message that does not fit is kept', () => {
  // 50 tokens of room: system 10 + q3 10, then a2 (20) fits, then q2 (14) doesn't. The history would
  // start with a2, an assistant message, so it goes too. q1 alone would fit (24 > 10 left, so it doesn't
  // here), but nothing older than q2 may be kept anyway: that would leave a gap in the conversation.
  const { messages, dropped, tokens } = fitToBudget(conversation, { contextTokens: 50, count });
  assert.deepEqual(messages.map((m) => m.content.split(' ')[0]), ['rule', 'q3']);
  assert.equal(dropped, 4);
  assert.equal(tokens, 20);
  const tiny = [conversation[0], { role: 'user', content: 'x' }, { role: 'assistant', content: words(40) }, { role: 'user', content: 'y' }];
  const kept = fitToBudget(tiny, { contextTokens: 30, count }).messages.map((m) => m.content.split(' ')[0]);
  assert.deepEqual(kept, ['rule', 'y'], 'x would fit, but the answer after it is gone, so x must go too');
  const twoAnswers = [conversation[0], conversation[1], conversation[2], { role: 'assistant', content: words(16, 'a2') }, { role: 'user', content: words(6, 'q') }];
  assert.deepEqual(fitToBudget(twoAnswers, { contextTokens: 80, count }).messages.map((m) => m.content.split(' ')[0]), ['rule', 'q'], 'every leading assistant message goes, not just the first');
  const greeting = [{ role: 'assistant', content: 'hello' }, { role: 'user', content: 'hi' }];
  assert.deepEqual(fitToBudget(greeting, { contextTokens: 1000, count }), { messages: [greeting[1]], dropped: 1, tokens: 5 }, 'even when everything fits: a greeting before the first question goes');
});

test('system messages are kept wherever they are, and perMessage counts the template', () => {
  const mixed = [{ role: 'user', content: 'old' }, { role: 'system', content: 'be brief' }, { role: 'user', content: 'now' }];
  const { messages, tokens } = fitToBudget(mixed, { contextTokens: 9, count, perMessage: 2 });
  assert.deepEqual(messages.map((m) => m.content), ['be brief', 'now'], 'system 4 + question 3 = 7; old (3) would make 10');
  assert.equal(tokens, 7);
  const late = [{ role: 'user', content: words(5, 'old') }, { role: 'system', content: words(6, 'rule') }, { role: 'user', content: words(6, 'now') }];
  assert.deepEqual(fitToBudget(late, { contextTokens: 1000, count }).messages, late, 'a system message in the middle does not stop the search, and stays where it was');
});

test('a system message and question that cannot fit is an error', () => {
  assert.throws(() => fitToBudget(conversation, { contextTokens: 30, reserve: 11, count }), RangeError, 'system 10 + question 10 = 20, but 30 - 11 = 19');
  assert.equal(fitToBudget(conversation, { contextTokens: 30, reserve: 10, count }).tokens, 20, 'exactly full is fine');
});
