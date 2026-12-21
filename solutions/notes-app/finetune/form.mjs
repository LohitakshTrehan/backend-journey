// The form task (Chapter 45): a free-text note turned into strict JSON, scored exactly, with no judge.
import { TAGS, TAG_ABOUT, weekdayOf } from './synth.mjs';
import { words } from './data.mjs';

export { TAGS, TAG_ABOUT };

export const FORM_SYSTEM = [
  "Turn the user's note into JSON. Reply with one JSON object and nothing else, with exactly these keys:",
  '"title": a title of at most 8 words that says what the note is about;',
  '"tags": the tags from the user\'s list that fit the note, as each tag\'s description says, and no others;',
  '"dates": every calendar date the note mentions, as YYYY-MM-DD, sorted, without repeats.',
  'Work out a relative date, such as "tomorrow" or "in 3 days", from today\'s date, and a date with no year as the next one on or after today.',
  'Times, prices and counts are not dates.',
].join(' ');

// The user message for one note: today's date and weekday, the user's tags, one a line, each with
// what it's for where the user said (about: a tag's description by its name), then the note.
export function formUser(note, tags = TAGS, about = TAG_ABOUT) {
  const list = tags.map((t) => (Object.hasOwn(about, t) ? `- ${t}: ${about[t]}` : `- ${t}`)).join('\n');
  return `Today: ${note.today} (${weekdayOf(note.today)})\nTags:\n${list}\n\nNote:\n${note.text}`;
}

// Three worked examples, for a few-shot prompt: each a note and the answer a person wrote for it.
export const EXAMPLES = [
  { note: { today: '2027-02-08', text: 'Book the train to Leeds by Friday, February 12. Pay the electricity bill tomorrow!! urgent' }, answer: { title: 'Book the train to Leeds', tags: ['finance', 'travel', 'urgent'], dates: ['2027-02-09', '2027-02-12'] } },
  { note: { today: '2027-06-30', text: 'ideas for the team offsite: a cooking class, a hike' }, answer: { title: 'Ideas for the team offsite', tags: ['work', 'ideas'], dates: [] } },
  { note: { today: '2027-11-20', text: '- Eye test in 5 days at 3pm\n- pick up the dry cleaning on 2027-11-22' }, answer: { title: 'Eye test and dry cleaning', tags: ['health', 'errands'], dates: ['2027-11-22', '2027-11-25'] } },
];

// The prompt for one note: FORM_SYSTEM, then, with fewShot, each example as a user turn and its answer
// as an assistant turn, then the note. The examples keep the tag list their answers were written for
// (TAGS, with TAG_ABOUT), so each one is right by its own list, whatever list the note gets. A user's
// own list comes with their own descriptions, or none.
export function formPrompt(note, { tags = TAGS, about = tags === TAGS ? TAG_ABOUT : {}, fewShot = false } = {}) {
  const shots = fewShot ? EXAMPLES.flatMap((e) => [{ role: 'user', content: formUser(e.note, TAGS, TAG_ABOUT) }, { role: 'assistant', content: JSON.stringify(e.answer) }]) : [];
  return { system: FORM_SYSTEM, messages: [...shots, { role: 'user', content: formUser(note, tags, about) }] };
}

// The same rules as a JSON schema, for a server that can hold its reply to one (OpenAI's
// response_format; Ollama's and llama.cpp's /v1 accept it too). A schema can't say "sorted" or "a real
// date", so validateNote still checks.
export function formSchema(tags = TAGS) {
  return {
    type: 'json_schema',
    json_schema: {
      name: 'note',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'tags', 'dates'],
        properties: {
          title: { type: 'string' },
          tags: { type: 'array', items: { type: 'string', enum: tags } },
          dates: { type: 'array', items: { type: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' } },
        },
      },
    },
  };
}

const KEYS = ['title', 'tags', 'dates'];
export const wordCount = (s) => s.trim().split(/\s+/).filter(Boolean).length;

// Whether s is a real calendar date written as YYYY-MM-DD: 2027-02-30 isn't.
export function isIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// Checks a parsed reply against the rules, and returns every problem found, as messages, in this
// order; an empty list means it's valid:
// - 'not an object' (null, an array, a string or a number), and then nothing else;
// - 'missing key "dates"' for each of title, tags and dates that's absent, then 'unknown key "x"' for
//   each other key, in the object's own order;
// - for title: 'title is not a string', or 'title is empty' (only spaces), or 'title has 11 words,
//   more than 8';
// - for tags: 'tags is not a list', or, for each entry in order, 'tag "shopping" is not in the list' (a
//   non-string entry shows as JSON: 'tag 3 is not in the list') or 'tag "work" is repeated' (a tag in
//   the list seen before);
// - for dates: 'dates is not a list', or, for each entry in order, '"2027-02-30" is not a date as
//   YYYY-MM-DD' (shown as JSON) or '"2027-03-01" is repeated'; then 'dates are not sorted' once, if the
//   real dates, each counted once, aren't in ascending order.
// Every check runs, whatever an earlier one found (a missing key doesn't stop the title's check).
//
// TODO (Step 3).
export function validateNote(value, { tags = TAGS } = {}) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return ['not an object'];
  const errors = [];
  for (const key of KEYS) if (!Object.hasOwn(value, key)) errors.push(`missing key "${key}"`);
  for (const key of Object.keys(value)) if (!KEYS.includes(key)) errors.push(`unknown key "${key}"`);
  if (Object.hasOwn(value, 'title')) {
    const { title } = value;
    if (typeof title !== 'string') errors.push('title is not a string');
    else if (title.trim() === '') errors.push('title is empty');
    else if (wordCount(title) > 8) errors.push(`title has ${wordCount(title)} words, more than 8`);
  }
  if (Object.hasOwn(value, 'tags')) {
    if (!Array.isArray(value.tags)) errors.push('tags is not a list');
    else {
      const seen = new Set();
      for (const tag of value.tags) {
        if (typeof tag !== 'string' || !tags.includes(tag)) errors.push(`tag ${JSON.stringify(tag)} is not in the list`);
        else if (seen.has(tag)) errors.push(`tag "${tag}" is repeated`);
        else seen.add(tag);
      }
    }
  }
  if (Object.hasOwn(value, 'dates')) {
    if (!Array.isArray(value.dates)) errors.push('dates is not a list');
    else {
      const seen = new Set();
      const good = [];
      for (const date of value.dates) {
        if (!isIsoDate(date)) errors.push(`${JSON.stringify(date)} is not a date as YYYY-MM-DD`);
        else if (seen.has(date)) errors.push(`"${date}" is repeated`);
        else {
          seen.add(date);
          good.push(date);
        }
      }
      if (good.some((d, i) => i > 0 && good[i - 1] > d)) errors.push('dates are not sorted');
    }
  }
  return errors;
}

// Scores one reply (the model's raw text) against a note's truth ({ tags, dates, keywords }). Returns
// { json, valid, title, tags, dates, exact, errors }:
// - json: the whole reply, trimmed, parses as JSON (a reply in a ```json fence doesn't: the caller
//   asked for JSON only, and a program reading it would fail too);
// - valid: json, and validateNote finds no problem; errors is validateNote's list ([] when json is
//   false);
// - title: the parsed title is a non-empty string of at most 8 words (wordCount) in which each keyword
//   starts a word, case ignored: "rent" counts in "Pay the rent" and "Rents due", not in "Parent";
// - tags: the parsed tags are a list holding exactly the truth's tags, in any order, without repeats;
// - dates: the parsed dates are a list holding exactly the truth's dates, in any order, without
//   repeats;
// - exact: all four of valid, title, tags and dates.
// Each field is scored on its own, so a reply with a bad title can still get its dates right.
//
// TODO (Step 3).
export function scoreNote(reply, truth, { tags = TAGS } = {}) {
  let value;
  try {
    value = JSON.parse(reply.trim());
  } catch {
    return { json: false, valid: false, title: false, tags: false, dates: false, exact: false, errors: [] };
  }
  const errors = validateNote(value, { tags });
  const obj = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const sameSet = (list, want) => Array.isArray(list) && list.length === want.length && new Set(list).size === list.length && want.every((x) => list.includes(x));
  const title = typeof obj.title === 'string' && obj.title.trim() !== '' && wordCount(obj.title) <= 8
    && truth.keywords.every((k) => ` ${words(obj.title).join(' ')}`.includes(` ${words(k).join(' ')}`));
  const result = { json: true, valid: errors.length === 0, title, tags: sameSet(obj.tags, truth.tags), dates: sameSet(obj.dates, truth.dates), errors };
  result.exact = result.valid && result.title && result.tags && result.dates;
  return result;
}
