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

// The kinds, in the order they're looked for: an earlier kind's match wins where two overlap.
export const KINDS = [
  { type: 'EMAIL', pattern: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu },
  { type: 'KEY', pattern: /\b(?:sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{36})\b/g },
  { type: 'CARD', pattern: /\b\d(?:[ -]?\d){12,18}\b/g, check: (m) => luhnValid(m.replace(/[ -]/g, '')) },
  { type: 'SSN', pattern: /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: 'PHONE', pattern: /(?<![\w+])(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d{2,4})(?:[ .-]?\d{2,4}){2,3}\b/g, check: (m) => { const n = m.replace(/\D/g, '').length; return n >= 9 && n <= 15 && !/^\d{4}-\d{2}-\d{2}$/.test(m); } },
  { type: 'IP', pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
];

// Replaces each piece of personal data in text with a placeholder, [TYPE_n], numbered per type in
// order of first appearance: the same value always gets the same placeholder, so the model can still
// tell that two mentions are one address. Finds every match of every kind (a kind with a check keeps
// only the matches that pass it), then drops any match that overlaps one found by an earlier kind,
// or, within a kind, an earlier match. Returns { text, entities }, entities a list of { placeholder,
// type, value }, in placeholder order.
//
// TODO (Step 1).
export function redact(text) {
  throw new Error('redact: not written yet (Step 1)');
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
// push holds back a "[" that could still become one, until it can't.
//
// TODO (Step 1).
export function createRestorer(entities) {
  throw new Error('createRestorer: not written yet (Step 1)');
}
