// Is the answer supported? (Chapter 47.) Chapter 43 checks that an answer cites real sources; this
// checks each sentence: that it cites a source, and that the source it cites shares its words. An
// answer that fails is replaced by a refusal, not shown with a warning: users read past warnings.
import { checkCitations } from '../rag/answer.mjs';

// Splits an answer into sentences, keeping each sentence's citations with it, whether the model wrote
// them before the full stop ("waits 10 seconds [1].") or after it ("waits 10 seconds. [1]"). A
// sentence ends at ., ! or ?, then any citations, then whitespace and a capital letter, a digit, a
// quote or a bracket that isn't a citation, or the end; a full stop inside a number ("0.5") or an
// abbreviation followed by a lowercase word ("e.g. a cache") doesn't end one. Blank lines end one too.
export function splitSentences(text) {
  const parts = [];
  const re = /([.!?])((?:\s*\[\d+(?:\s*,\s*\d+)*\])*)(?=\s+(?:[A-Z0-9"'(]|\[(?!\d))|\s*$)|\n\s*\n/g;
  let start = 0;
  for (const m of text.matchAll(re)) {
    const end = m.index + m[0].length;
    const piece = text.slice(start, end).trim();
    if (piece) parts.push(piece);
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) parts.push(rest);
  return parts;
}

const STOP = new Set('about above after again against also among another because been before being between both cannot could does doing down during each every from further have having here into itself just more most must only other over same should some such than that their them then there these they this those through under until very what when where which while with within without would your yours notes note sources source answer'.split(' '));
// The words that carry a sentence's meaning: lowercase, 4 letters or more, not common.
export const contentWords = (s) => [...new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 4 && !STOP.has(w)))];

// The numbers in a text: runs of digits, with any ".", ":" or "," inside them ("07:40", "1,450",
// "0.5"), each group of digits without its leading zeros, so "June 1" matches the 01 of "2027-06-01"
// and "7:40" matches "07:40". "2027-06-01" is three numbers.
export const numbersIn = (s) => [...new Set((s.match(/\d+(?:[.:,]\d+)*/g) ?? []).map((n) => n.replace(/\d+/g, (d) => String(Number(d)))))];

export const REFUSAL_PATTERN = /\b(don't|do not|doesn't|does not)\s+(cover|answer|say|mention|contain)|\bnot (covered|mentioned)\b|\bno (information|mention)\b/i;

// Checks each sentence of an answer written from `sources` (each { title, text }, numbered from 1):
// - a sentence that says the sources don't cover the question (REFUSAL_PATTERN) needs no citation;
// - any other sentence must cite at least one source that exists (Chapter 43's checkCitations); at
//   least minOverlap of its content words (contentWords, after its citations are removed) must appear
//   among the content words of the sources it cites, taken together; and every number in it
//   (numbersIn, citations removed) must appear among those sources' numbers: numbers are the facts a
//   model most often gets wrong, and one wrong number changes little else. A sentence with no content
//   words passes on its citation and numbers alone.
// Returns { grounded, sentences: [{ text, cited, supported, numbersFound, ok }] }: cited the valid
// numbers it cites, supported the share of its content words found (1 when it has none), numbersFound
// whether all its numbers were found, ok whether it passes; grounded true when every sentence passes
// and there's at least one.
//
// TODO (Step 3).
export function checkGrounding(answer, sources, { minOverlap = 0.5 } = {}) {
  const sentences = splitSentences(answer).map((text) => {
    const { cited } = checkCitations(text, sources.length);
    const bare = text.replace(/\[\d+(?:\s*,\s*\d+)*\]/g, ' ');
    const words = contentWords(bare);
    const cites = cited.map((n) => `${sources[n - 1].title}\n${sources[n - 1].text}`);
    const pool = new Set(cites.flatMap(contentWords));
    const numbers = new Set(cites.flatMap(numbersIn));
    const supported = words.length ? words.filter((w) => pool.has(w)).length / words.length : 1;
    const numbersFound = numbersIn(bare).every((n) => numbers.has(n));
    const refusal = REFUSAL_PATTERN.test(text);
    const ok = refusal || (cited.length > 0 && supported >= minOverlap && numbersFound);
    return { text, cited, supported, numbersFound, ok };
  });
  return { grounded: sentences.length > 0 && sentences.every((s) => s.ok), sentences };
}
