// Is the answer supported? (Chapter 47.) Chapter 43 checks that an answer cites real sources; this
// checks each sentence: that it cites a source, and that the source it cites shares its words. An
// answer that fails is replaced by a refusal, not shown with a warning: users read past warnings.
import { checkCitations } from '../rag/answer.mjs';

// What the user sees instead of an answer that failed the check.
export const REFUSAL = "I couldn't find an answer your notes support.";

// Splits an answer into sentences, keeping each sentence's citations with it, whether the model wrote
// them before the full stop ("waits 10 seconds [1].") or after it ("waits 10 seconds. [1]"). Each line
// that starts a list item ("1. ", "- ", "* ") starts a new piece, without its marker. Within a piece, a
// sentence ends at ., ! or ?, then any citations, then whitespace and a capital letter, a digit, a
// quote or a bracket that isn't a citation, or the end; a full stop inside a number ("0.5"), after a
// title such as "Dr." or "Mr.", or after an abbreviation followed by a lowercase word ("e.g. a cache")
// doesn't end one. Blank lines end one too.
export function splitSentences(text) {
  const parts = [];
  const re = /(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|St|Jr|Sr|vs|No))([.!?])((?:\s*\[\d+(?:\s*,\s*\d+)*\])*)(?=\s+(?:[A-Z0-9"'(]|\[(?!\d))|\s*$)|\n\s*\n/g;
  const pieces = text.split(/\n(?=[ \t]*(?:\d+[.)]|[-*])[ \t])/).map((p) => p.replace(/^[ \t]*(?:\d+[.)]|[-*])[ \t]+/, ''));
  for (const piece of pieces) {
    let start = 0;
    for (const m of piece.matchAll(re)) {
      const end = m.index + m[0].length;
      const sentence = piece.slice(start, end).trim();
      if (sentence) parts.push(sentence);
      start = end;
    }
    const rest = piece.slice(start).trim();
    if (rest) parts.push(rest);
  }
  return parts;
}

const STOP = new Set('about above after again against also among another because been before being between both cannot could does doing down during each every from further have having here into itself just more most must only other over same should some such than that their them then there these they this those through under until very what when where which while with within without would your yours notes note sources source answer'.split(' '));
// The words that carry a sentence's meaning: lowercase runs of letters or digits, 4 or more of them,
// not common.
export const contentWords = (s) => [...new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 4 && !STOP.has(w)))];

const MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
const monthNumber = (name) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(name.slice(0, 3).toLowerCase()) + 1;
const two = (n) => String(n).padStart(2, '0');

// The numbers in a text, dates first: a date ("2027-06-01", "June 1, 2027", "1 June 2027") gives its
// whole date and its month and day ("2027-06-01" and "06-01") and its year; a date with no year
// ("June 1") gives its month and day. So "June 1" and "June 1, 2027" match a source's "2027-06-01",
// and "March 1, 2027" doesn't. Every other run of digits, with any ".", ":" or "," inside it ("07:40",
// "1,450", "0.5"), is a number, each group of digits without its leading zeros ("7:40" matches
// "07:40"). A unit or a period after a number isn't read: "$612 a month" and "$612 a year" match.
export function numbersIn(s) {
  const found = new Set();
  const date = (y, m, d) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    found.add(`${two(m)}-${two(d)}`);
    if (y) {
      found.add(`${y}-${two(m)}-${two(d)}`);
      found.add(String(Number(y)));
    }
    return true;
  };
  const rest = s
    .replace(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (all, y, m, d) => (date(y, Number(m), Number(d)) ? ' ' : all))
    .replace(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, 'g'), (all, mon, d, y) => (date(y, monthNumber(mon), Number(d)) ? ' ' : all))
    .replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}(?:,?\\s+(\\d{4})\\b)?`, 'g'), (all, d, mon, y) => (date(y, monthNumber(mon), Number(d)) ? ' ' : all));
  for (const n of rest.match(/\d+(?:[.:,]\d+)*/g) ?? []) found.add(n.replace(/\d+/g, (d) => String(Number(d))));
  return [...found];
}

// A curly apostrophe counts as a straight one: phones and word processors type "don’t".
export const REFUSAL_PATTERN = /\b(don['’]t|do not|doesn['’]t|does not)\s+(cover|answer|say|mention|contain)|\bnot (covered|mentioned)\b|\bno (information|mention)\b/i;

// What starts a second clause: a semicolon or a colon, a word that joins one, or ", and" and the like.
const SECOND_CLAUSE = /[;:]|\b(but|however|though|although|because|since|whereas|so|yet|which|then)\b|,\s*(and|or|while)\b/i;

// Checks each sentence of an answer written from `sources` (each { title, text }, numbered from 1):
// - a sentence that says the sources don't cover the question (REFUSAL_PATTERN) needs no citation,
//   as long as it says nothing else: no number, no second clause (SECOND_CLAUSE: "The note doesn't
//   say, but it renews in 2030" and "The note doesn't cover it, so you can cancel" are checked), and
//   at most 3 content words besides the refusal's own (what it doesn't cover: "a venue", "the price
//   of the plan");
// - a line that only introduces what follows needs none: it ends with a colon, isn't the answer's
//   last sentence, and has no number and at most 3 content words ("Here are the dates:");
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
  const sentences = splitSentences(answer).map((text, i, all) => {
    const { cited } = checkCitations(text, sources.length);
    const bare = text.replace(/\[\d+(?:\s*,\s*\d+)*\]/g, ' ');
    const words = contentWords(bare);
    const cites = cited.map((n) => `${sources[n - 1].title}\n${sources[n - 1].text}`);
    const pool = new Set(cites.flatMap(contentWords));
    const numbers = new Set(cites.flatMap(numbersIn));
    const supported = words.length ? words.filter((w) => pool.has(w)).length / words.length : 1;
    const numbersFound = numbersIn(bare).every((n) => numbers.has(n));
    const plain = numbersIn(bare).length === 0;
    const refusalWords = contentWords(bare.replace(REFUSAL_PATTERN, ' '));
    const refusal = REFUSAL_PATTERN.test(bare) && plain && !SECOND_CLAUSE.test(bare) && refusalWords.length <= 3;
    const leadIn = /:\s*$/.test(bare.trim()) && plain && words.length <= 3 && i < all.length - 1;
    const ok = refusal || leadIn || (cited.length > 0 && supported >= minOverlap && numbersFound);
    return { text, cited, supported, numbersFound, ok };
  });
  return { grounded: sentences.length > 0 && sentences.every((s) => s.ok), sentences };
}
