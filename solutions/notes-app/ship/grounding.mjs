// Is the answer supported? (Chapter 47.) Chapter 43 checks that an answer cites real sources; this
// checks each sentence: that it cites a source, and that the source it cites shares its words. An
// answer that fails is replaced by a refusal, not shown with a warning: users read past warnings.
import { checkCitations } from '../rag/answer.mjs';

// What the user sees instead of an answer that failed the check.
export const REFUSAL = "I couldn't find an answer your notes support.";

// A citation, as Chapter 43's checkCitations reads one: [1], [2, 3], or [ 1 ].
const CITE = String.raw`\[\s*\d+\s*(?:,\s*\d+\s*)*\]`;
export const CITATIONS = new RegExp(CITE, 'g');

// Where a sentence ends:
const SENTENCE_END = new RegExp([
  // at ., !, ? or an ellipsis, with any citations after it, before a capital letter of any script, a
  // digit, a quote, a bracket that isn't a citation, bold or a dash, or at the end;
  String.raw`(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|St|Jr|Sr|vs|No))[.!?…](?:\s*${CITE})*(?=\s+(?:[\p{Lu}\p{N}"'“”‘’«(*_•–—-]|\[(?!\s*\d))|\s*$)`,
  // at that punctuation, or a semicolon, right beside a citation, whatever follows ("[1]. iPhones", "[1]; it");
  String.raw`[.!?…](?:\s*${CITE})+(?=\s)`,
  String.raw`${CITE}[.!?…;]+(?:\s*${CITE})*(?=\s|$)`,
  // at the end of a line that ends with punctuation or a citation, and at a blank line.
  String.raw`(?:[.!?…:;]|${CITE})[ \t]*\n`,
  String.raw`\n\s*\n`,
].join('|'), 'gu');

// Splits an answer into sentences, keeping each sentence's citations with it, whether the model wrote
// them before the full stop ("waits 10 seconds [1].") or after it ("waits 10 seconds. [1]"). Each line
// that starts a list item ("1. ", "- ", "* ", "• ") starts a new piece, without its marker. Within a
// piece, SENTENCE_END says where a sentence ends; a full stop inside a number ("0.5"), after a title such
// as "Dr." or "Mr.", or after an abbreviation followed by a lowercase word ("e.g. a cache") doesn't end
// one. A boundary missed is a hole: an uncited claim would pass on the citation of the sentence before it.
export function splitSentences(text) {
  const parts = [];
  const pieces = text.split(/\n(?=[ \t]*(?:\d+[.)]|[-*•–])[ \t])/).map((p) => p.replace(/^[ \t]*(?:\d+[.)]|[-*•–])[ \t]+/, ''));
  for (const piece of pieces) {
    let start = 0;
    for (const m of piece.matchAll(SENTENCE_END)) {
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
// and "March 1, 2027" doesn't. Every other run of digits, with any ".", ":" or "," inside it, is a
// number, written one way: "1,450", "1450" and "1450.00" are 1450, "0.50" is 0.5 (and not 0.05), and
// "07:40" is 7:40. A date such as 06/01/2027 isn't read as one: which part is the month depends on the
// country. Nor is a unit or a period after a number: "$612 a month" and "$612 a year" match.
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
  for (const n of rest.match(/\d+(?:[.:,]\d+)*/g) ?? []) {
    const plain = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(n) ? n.replaceAll(',', '') : n;
    const [, whole, decimals] = /^(\d+)\.(\d+)$/.exec(plain) ?? [];
    const zeros = (digits) => digits.replace(/^0+(?=\d)/, '');
    if (whole === undefined) found.add(plain.replace(/\d+/g, zeros));
    else found.add(`${zeros(whole)}.${decimals}`.replace(/\.?0+$/, ''));
  }
  return [...found];
}

// What a refusal says, with the notes or the sources as its subject: "Your notes don't cover that",
// "There's no mention of a venue in the sources". "The cake does not contain nuts" and "Water damage is
// not covered" are claims about the world, and must cite like any other. A curly apostrophe counts as a
// straight one: phones and word processors type "don’t".
const NOTES = String.raw`(?:notes?|sources?|passages?|documents?)`;
const IN_NOTES = String.raw`(?:in|by) (?:(?:any|all|either) of )?(?:the|your|these|those) (?:\w+ )?${NOTES}\b`;
export const REFUSAL_PATTERN = new RegExp([
  String.raw`\b${NOTES}(?: (?:provided|given|above|here))? (?:(?:do|does) not|don['’]t|doesn['’]t) (?:\w+ly )?(?:cover|answer|say|mention|contain|include)\b`,
  String.raw`\bnot (?:covered|mentioned|answered) (?:anywhere )?${IN_NOTES}`,
  String.raw`\bthere(?:['’]s| is) no (?:information|mention)\b|\bno (?:information|mention)\b(?=[^.!?;:]{0,60} ${IN_NOTES})`,
].join('|'), 'i');

// A line that only introduces what follows: it opens with a word that points ahead, or ends with a verb
// that needs what follows ("The dates are:"), or is a heading of one or two words ("Steps:").
// "Cancellation is free:" is a claim.
export const LEAD_IN = /^\W*(?:here|below|these|the following|as follows|according to)\b[^:]*:\s*$|\b(?:is|are|was|were|includes?|follows|following|found)\s*:\s*$|^\W*[\p{L}\p{N}'’-]+(?:\s+[\p{L}\p{N}'’-]+)?\s*:\s*$/iu;

// What starts a second clause: a semicolon or a colon, a word that joins one, or ", and" and the like.
const SECOND_CLAUSE = /[;:]|\b(but|however|though|although|because|since|whereas|so|yet|which|then)\b|,\s*(and|or|while)\b/i;

// Checks each sentence of an answer written from `sources` (each { title, text }, numbered from 1):
// - a sentence that says the notes don't cover the question (REFUSAL_PATTERN) needs no citation, as
//   long as it says nothing else: no number, no second clause (SECOND_CLAUSE: "The note doesn't
//   say, but it renews in 2030" and "The note doesn't cover it, so you can cancel" are checked), and
//   at most 3 content words besides the refusal's own (what it doesn't cover: "a venue", "the price
//   of the plan");
// - a line that only introduces what follows (LEAD_IN) needs none, if it isn't the answer's last
//   sentence, and has no number and at most 3 content words ("Here are the dates:");
// - any other sentence must cite at least one source that exists (Chapter 43's checkCitations); at
//   least minOverlap of its content words (contentWords, after its CITATIONS are removed) must appear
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
    const bare = text.replace(CITATIONS, ' ');
    const words = contentWords(bare);
    const cites = cited.map((n) => `${sources[n - 1].title}\n${sources[n - 1].text}`);
    const pool = new Set(cites.flatMap(contentWords));
    const numbers = new Set(cites.flatMap(numbersIn));
    const supported = words.length ? words.filter((w) => pool.has(w)).length / words.length : 1;
    const numbersFound = numbersIn(bare).every((n) => numbers.has(n));
    const plain = numbersIn(bare).length === 0;
    const refusalWords = contentWords(bare.replace(REFUSAL_PATTERN, ' '));
    const refusal = REFUSAL_PATTERN.test(bare) && plain && !SECOND_CLAUSE.test(bare) && refusalWords.length <= 3;
    const leadIn = LEAD_IN.test(bare.trim()) && plain && words.length <= 3 && i < all.length - 1;
    const ok = refusal || leadIn || (cited.length > 0 && supported >= minOverlap && numbersFound);
    return { text, cited, supported, numbersFound, ok };
  });
  return { grounded: sentences.length > 0 && sentences.every((s) => s.ok), sentences };
}
