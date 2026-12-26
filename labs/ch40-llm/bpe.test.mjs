import { test } from 'node:test';
import assert from 'node:assert/strict';
import { train, encode, decode, vocabulary, splitWords } from './bpe.mjs';

const a = 97, b = 98, c = 99, space = 32;

test('train merges the most frequent pair first, counts each word as often as it appears, and breaks ties by the smaller ids', () => {
  // Words: "aaab" once and " aaab" twice. Round 1: a+a appears 6 times. Round 2: a+b and aa+a tie at
  // 3, and a+b has the smaller left id. Then aa+ab (3), then space+aaab (2), then nothing appears twice.
  const merges = train('aaab aaab aaab', { vocabSize: 300 });
  assert.deepEqual(merges, [[a, a], [a, b], [256, 257], [space, 258]], 'expected aa, ab, aaab, " aaab", then a stop: no pair appears twice');
  assert.deepEqual(train('aaab aaab aaab', { vocabSize: 258 }), [[a, a], [a, b]], 'vocabSize 258 leaves room for two merges');
  assert.throws(() => train('x', { vocabSize: 100 }), RangeError, 'a vocabulary must hold the 256 bytes');
  assert.deepEqual(train('acab acab', { vocabSize: 257 }), [[a, b]], 'a tie on the left id goes to the smaller right id: a+b before a+c');
  assert.deepEqual(train('abac abac', { vocabSize: 257 }), [[a, b]], 'ties go to the smaller ids, wherever the pair first appears: a+b before a+c, though a+c comes later');
  assert.deepEqual(train('aaa aaa bc bc bc', { vocabSize: 257 }), [[a, a]], 'aaa holds a+a twice: pairs overlap, so a+a (4) beats b+c (3)');
  assert.deepEqual(train('abab abab', { vocabSize: 300 }), [[a, b], [256, 256]], 'a merge replaces its pair everywhere in a word, not only the first time');
  assert.deepEqual(train('é é', { vocabSize: 300 }), [[0xc3, 0xa9]], 'words are UTF-8 bytes, not characters: é is two, c3 and a9');
  assert.deepEqual(train('ab cd', { vocabSize: 300 }), [], 'every pair occurs once: nothing is worth a merge');
  assert.deepEqual(train('ab ab', { vocabSize: 256 }), [], 'vocabSize 256 leaves room for no merge');
});

test('train never merges across the pieces splitWords makes', () => {
  // Pieces: "ab", ".", " ab", ".", " ab", ".". Across pieces, b+. would appear 3 times too.
  assert.deepEqual(splitWords('ab. ab. ab.'), ['ab', '.', ' ab', '.', ' ab', '.']);
  assert.deepEqual(splitWords(' नमस्ते 1234567'), [' नमस्ते', ' 123', '456', '7'], 'a word keeps its vowel signs; digits go in runs of up to three');
  assert.deepEqual(train('ab. ab. ab.', { vocabSize: 300 }), [[a, b], [space, 256]], 'b and . sit in different pieces, so they never merge');
});

test('encode applies merges in the order they were learned, not left to right', () => {
  // b+c was learned first (token 256), a+b second (257). In "abc", b+c wins: a, then bc.
  const merges = [[b, c], [a, b]];
  assert.deepEqual(encode('abc', merges), [a, 256], 'merge the pair learned first, wherever it is in the piece');
  assert.deepEqual(encode('abab', merges), [257, 257], 'merge every occurrence of a pair');
  assert.deepEqual(encode('', merges), []);
  assert.deepEqual(encode('a  b', [[space, space]]), [a, space, space, b], 'encode splits with splitWords first: the two spaces are in different pieces');
  assert.deepEqual(encode('1234', [[51, 52]]), [49, 50, 51, 52], 'and so are the 3 and the 4: digits go in runs of up to three');
});

test('encode gives the training text the tokens training ended with', () => {
  const merges = train('aaab aaab aaab', { vocabSize: 300 });
  assert.deepEqual(encode('aaab aaab aaab', merges), [258, 259, 259]);
  assert.deepEqual(encode('aaab aaab', merges), [258, 259]);
  assert.deepEqual(encode('aab', merges), [256, b], 'aa is learned before ab, so aab is aa then b');
});

test('any text survives encode then decode, and a trained tokenizer uses fewer tokens than bytes', () => {
  const english = 'The cache keeps a copy of the data close to where it is used. The cache is fast. '.repeat(20);
  const merges = train(english, { vocabSize: 400 });
  const vocab = vocabulary(merges);
  const texts = [
    english,
    'नमस्ते दुनिया, आज मौसम कैसा है?',
    '数据库 is a database 🚀🔥',
    'tabs\tand\n\nnew lines   and  spaces ',
    'Order 1234567 cost $89.50',
    'cafe\u0301, \uFB01n and x\u00B2\r\nend',
    '\uFEFFa text that starts with U+FEFF, which a default TextDecoder drops',
    '',
  ];
  for (const text of texts) {
    const ids = encode(text, merges);
    assert.ok(ids.every((id) => Number.isInteger(id) && id >= 0 && id < 256 + merges.length), `every id is a byte or a merge, for ${JSON.stringify(text.slice(0, 20))}`);
    assert.equal(decode(ids, merges, vocab), text, `round trip of ${JSON.stringify(text.slice(0, 20))}`);
  }
  assert.equal(decode([0xe0, 0xa4], merges, vocab), '\uFFFD', 'a character cut off partway decodes as U+FFFD, not an error');
  const line = '='.repeat(200_000);
  assert.equal(encode(line, []).length, 200_000, 'one piece of 200,000 bytes: too many ids to spread into one push');
  const bytes = new TextEncoder().encode(english).length;
  assert.ok(encode(english, merges).length < bytes / 3, 'on the text it learned from, the tokenizer needs far fewer tokens than bytes');
});
