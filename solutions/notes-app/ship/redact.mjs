// Personal data out of a prompt before it leaves for a hosted model (Chapter 47), and back into the
// answer when it returns: the provider sees [EMAIL_1], the user sees their own address.
//
// Patterns catch what has a shape: email addresses, phone numbers, card numbers, IP addresses, US
// Social Security numbers and API keys. Names, addresses and anything said in plain words have no
// shape: catching them needs a model trained to find them (Hard problem 1).

// Whether a string of digits passes the Luhn check that every payment card number passes: from the
// right, double every second digit (subtracting 9 from a result over 9), and the sum must end in 0.
export function luhnValid(digits) {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

// The text the patterns read: the same text, the same length, with every kind of space and dash that
// people paste (no-break spaces, no-break hyphens, en dashes) as a plain space or hyphen, so a match is
// at the same place in both.
export const plainShape = (text) => text.replace(/[\u00a0\u2000-\u200a\u202f\u3000]/g, ' ').replace(/[\u2010-\u2015\u2212]/g, '-');

// The kinds, in the order they're looked for: an earlier kind's match wins where two overlap, so an
// IP address is never taken for a phone number. Each pattern starts only where its kind can start (the
// (?<!...) before the email's), so a long run of letters is read once, not once from every letter.
export const KINDS = [
  { type: 'EMAIL', pattern: /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu },
  // API keys with a known prefix: OpenAI's and Anthropic's (sk-), Stripe's (sk_live_, sk_test_, rk_...),
  // AWS access key ids (AKIA, or ASIA for a temporary one), Google's, GitHub's classic and fine-grained
  // tokens, and Slack's. A key may follow an underscore (OPENAI_sk-...) and may end in a hyphen.
  { type: 'KEY', pattern: /(?<![A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{16,}|[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|A[KS]IA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,}|xox[abprs]-[A-Za-z0-9-]{10,})/g },
  // A card number as cards print it: four groups of four, American Express's 4-6-5, Diners Club's
  // 4-6-4, or 13 to 19 digits in a row. Written as groups, a following expiry or security code ("4111 1111 1111 1111 12/28")
  // stays out of the match, so the Luhn check sees the card alone. A group may end with a hyphen, a dot,
  // or one or two spaces. A longer card, of 17 to 19 digits in five groups, is looked for first.
  { type: 'CARD', pattern: /\b(?:\d{4}(?:[-.]| {1,2})){4}\d{1,3}\b/g, check: (m) => luhnValid(m.replace(/\D/g, '')) },
  { type: 'CARD', pattern: /\b(?:\d{4}(?:[-.]| {1,2})){3}\d{4}\b|\b\d{4}(?:[-.]| {1,2})\d{6}(?:[-.]| {1,2})\d{4,5}\b|\b\d{13,19}\b/g, check: (m) => luhnValid(m.replace(/\D/g, '')) },
  { type: 'SSN', pattern: /\b\d{3}([- ])\d{2}\1\d{4}\b/g },
  // IPv4; IPv6 with an IPv4 address at its end (::ffff:203.0.113.7, whose IPv6 part alone would leave
  // .0.113.7 behind); and IPv6 in full (eight groups) or shortened with "::" and at least one group
  // ("::" alone hides nothing, and text uses it as a separator: "update :: caused by ::"). A shortened
  // one needs a digit somewhere: "abc::def" is a name in C++ or Ruby, and fe80::1 has its digits.
  { type: 'IP', pattern: /(?<![\w:])(?:[0-9a-f]{0,4}:){2,6}(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b|\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b|(?<![\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?=[0-9a-f:]*\d)(?:(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?|::[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6}))(?![\w:]|\.\d)/gi },
  // A phone number in a shape people write one: with a + and a country code; as (415) 555-0132 or
  // (415) 555 0132; as 415-555-0132, 415.555.0132, 415 555 0132 or 415 5550132; as India's 98765
  // 43210; or a national number starting with 0 and another digit, as 020 7946 0958, (020) 7946 0958 or
  // France's 01 23 45 67 89, though not inside a longer run of pairs, as a hex dump prints bytes (00 starts an
  // international prefix, and "1 000 000 000" is a count). A bare run of digits is too often an id, a
  // timestamp or a count to call a phone number. Three numbers in a list can still look like one (600
  // 800 1000): a rule against lists would also let a real number beside another through ("Plumber 415
  // 555 0132 24/7"), and a redactor errs toward hiding.
  { type: 'PHONE', pattern: /(?<![\w+])(?:\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}|\(\d{3}\)\s?\d{3}[-. ]\d{4}|\(0\d{2,4}\)\s?\d{3,4}[ -]?\d{3,4}|\d{3}[-. ]\d{3}[-. ]\d{4}|\d{3}[-. ]\d{7}|[6-9]\d{4}[ -]\d{5}|0[1-9](?:[ .]\d{2}){4}(?![ .][0-9a-f]{2}\b)|0[1-9]\d{1,3}[ -]\d{3,4}[ -]?\d{3,4})(?!\w|\.\d)/g, check: (m) => { const n = m.replace(/\D/g, '').length; return n >= 9 && n <= 15 && !/\d{4}-\d{2}-\d{2}/.test(m); } },
];

// Replaces each piece of personal data in text with a placeholder, [TYPE_n], numbered per type in
// order of first appearance: the same value always gets the same placeholder (email addresses compared
// without case, as mail servers compare their domains), so the model can still tell that two mentions
// are one address; the placeholder brings back the first spelling. Finds every match of every kind in
// plainShape(text) (a kind with a check keeps only the matches that pass it), and takes the values from
// text itself, at the same places. Then drops any match that overlaps one found
// by an earlier kind, or, within a kind, an earlier match. Returns { text, entities }, entities a list
// of { placeholder, type, value }, in placeholder order.
//
// TODO (Step 1).
export function redact(text) {
  const found = [];
  const shape = plainShape(text);
  for (const [rank, kind] of KINDS.entries()) {
    for (const m of shape.matchAll(kind.pattern)) {
      if (kind.check && !kind.check(m[0])) continue;
      const end = m.index + m[0].length;
      found.push({ type: kind.type, value: text.slice(m.index, end), start: m.index, end, rank });
    }
  }
  found.sort((a, b) => a.rank - b.rank || a.start - b.start);
  const kept = [];
  for (const f of found) if (!kept.some((k) => f.start < k.end && k.start < f.end)) kept.push(f);
  kept.sort((a, b) => a.start - b.start);
  const entities = [];
  const byValue = new Map();
  const counts = {};
  let out = '';
  let at = 0;
  for (const k of kept) {
    const key = `${k.type}:${k.type === 'EMAIL' ? k.value.toLowerCase() : k.value}`;
    if (!byValue.has(key)) {
      counts[k.type] = (counts[k.type] ?? 0) + 1;
      const entity = { placeholder: `[${k.type}_${counts[k.type]}]`, type: k.type, value: k.value };
      byValue.set(key, entity);
      entities.push(entity);
    }
    out += text.slice(at, k.start) + byValue.get(key).placeholder;
    at = k.end;
  }
  return { text: out + text.slice(at), entities };
}

// Redacts a prompt ({ system, messages }) as one: one numbering across every message, so [EMAIL_1]
// means the same address wherever it appears.
export function redactPrompt(prompt) {
  const SEP = '\u0000';
  const joined = [prompt.system ?? '', ...prompt.messages.map((m) => m.content)].join(SEP);
  const { text, entities } = redact(joined);
  const [system, ...contents] = text.split(SEP);
  return { prompt: { ...(prompt.system !== undefined && { system }), messages: prompt.messages.map((m, i) => ({ ...m, content: contents[i] })) }, entities };
}

// Puts the values back into a streamed answer. push(text) returns what can be shown now; flush()
// returns the rest at the end. A placeholder can arrive split across pieces ("[EMA", "IL_1]"), so
// push holds back the text from a last "[" that could still become one: "[", "[EMA", "[EMAIL_",
// "[EMAIL_1", no longer than the longest placeholder. Anything else after a "[" (a citation such as
// "[2", a word such as "[see") can't become one, and goes out at once.
//
// TODO (Step 1).
export function createRestorer(entities) {
  const values = new Map(entities.map((e) => [e.placeholder, e.value]));
  const longest = Math.max(0, ...entities.map((e) => e.placeholder.length));
  let held = '';
  const swap = (s) => s.replace(/\[[A-Z]+_\d+\]/g, (p) => values.get(p) ?? p);
  return {
    push(text) {
      held += text;
      let cut = held.length;
      const open = held.lastIndexOf('[');
      if (open !== -1 && held.length - open < longest && /^\[(?:[A-Z]+(?:_\d*)?)?$/.test(held.slice(open))) cut = open;
      const out = swap(held.slice(0, cut));
      held = held.slice(cut);
      return out;
    },
    flush() {
      const out = swap(held);
      held = '';
      return out;
    },
  };
}
