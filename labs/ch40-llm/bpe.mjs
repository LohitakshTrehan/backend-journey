// A byte-level BPE tokenizer (Chapter 40): the kind GPT-2 introduced and Qwen uses. (Gemma's starts
// from characters, and falls back to bytes for the ones it doesn't know.) Every text is UTF-8 bytes
// first, so any text at all can be encoded, and training learns merges: pairs of tokens that often sit
// side by side become one new token.
//
// Token ids 0 to 255 are the bytes. Training returns `merges`, a list of [left, right] pairs in the
// order they were learned: merges[i] makes token 256 + i.

const encoder = new TextEncoder();
// Invalid bytes become U+FFFD instead of throwing. ignoreBOM keeps a U+FEFF at the start of the
// text: by default TextDecoder drops it, as a byte order mark, and the round trip would lose it.
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

// Splits text into the pieces training and encoding work on, so no token ever spans two of them: a
// word with the space before it, a run of up to three digits, a run of punctuation, or white space.
// Letters include combining marks (\p{M}), so a Hindi or Thai word stays whole. The pieces, joined,
// are exactly the text.
export function splitWords(text) {
  return text.match(/ ?[\p{L}\p{M}]+| ?\p{N}{1,3}| ?[^\s\p{L}\p{M}\p{N}]+|\s+(?!\S)|\s+/gu) ?? [];
}

// Learns up to vocabSize - 256 merges from text. Each round counts every adjacent pair of tokens
// inside each word (a word seen 50 times counts 50 times), merges the most frequent pair, and
// replaces it everywhere. Ties go to the pair with the smaller left id, then the smaller right id.
// Training stops early when no pair occurs at least twice. Returns the merges, in order. Throws a
// RangeError for a vocabSize below 256, which has no room for the bytes.
export function train(text, { vocabSize }) {
  throw new Error('train: not written yet (Step 1)');
}

// Replaces every occurrence of left, right in ids with id, scanning left to right.
function mergePair(ids, left, right, id) {
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    if (i + 1 < ids.length && ids[i] === left && ids[i + 1] === right) {
      out.push(id);
      i++;
    } else {
      out.push(ids[i]);
    }
  }
  return out;
}

// Encodes text as token ids. Within each piece from splitWords, it starts from the bytes and applies
// merges in the order they were learned: at each step, of the adjacent pairs that have a merge, the
// one learned first (the lowest rank) is merged, everywhere in the piece, until none is left.
export function encode(text, merges) {
  throw new Error('encode: not written yet (Step 2)');
}

// The bytes of every token: tokens 0 to 255 are one byte each, and each merge's token is its two
// parts' bytes joined.
export function vocabulary(merges) {
  const vocab = [];
  for (let b = 0; b < 256; b++) vocab.push(Uint8Array.of(b));
  for (const [left, right] of merges) {
    const bytes = new Uint8Array(vocab[left].length + vocab[right].length);
    bytes.set(vocab[left]);
    bytes.set(vocab[right], vocab[left].length);
    vocab.push(bytes);
  }
  return vocab;
}

// Decodes token ids back to text. A sequence that ends partway through a character (a model can stop
// there) decodes that character as U+FFFD.
export function decode(ids, merges, vocab = vocabulary(merges)) {
  const parts = ids.map((id) => {
    const bytes = vocab[id];
    if (!bytes) throw new RangeError(`no token ${id}`);
    return bytes;
  });
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return decoder.decode(all);
}

// A token's text, for printing: what its bytes decode to, with a space shown as · and an incomplete
// character as its byte values.
export function tokenText(id, vocab) {
  const bytes = vocab[id];
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  if (text.includes('\uFFFD')) return `<${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ')}>`;
  return text.replaceAll(' ', '·').replaceAll('\n', '\\n');
}
