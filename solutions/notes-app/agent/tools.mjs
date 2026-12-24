// The agent's tools (Chapter 46): what each does, the arguments it takes as a JSON schema, and the code
// that runs it. Every tool acts as the signed-in user: the user's id comes from the session, never
// from the model, and no schema has a field for it.
import { uuidFrom } from '../rag/ingest.mjs';
import { withTimeout, ResilienceError } from '../resilience.mjs';

// A value as JSON that Postgres can store. Its text and jsonb hold no NUL character and no half of a
// surrogate pair, and a model, or whoever wrote a task, can produce either: each becomes U+FFFD.
export const storableJson = (value) => JSON.stringify(value)?.replace(/(?<!\\)((?:\\\\)*)\\u(?:0000|d[89a-f][0-9a-f]{2})/g, '$1\uFFFD');

const UUID = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const id = { type: 'string', pattern: UUID, description: "The note's id, as search_notes returns it." };
// The pattern \S asks for at least one character that isn't a space: the store trims titles and tags,
// and refuses an empty one.
const title = { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' };
const tagList = { type: 'array', maxItems: 10, items: { type: 'string', minLength: 1, maxLength: 30, pattern: '\\S' } };

// write: true marks a tool that changes notes. The agent holds such a call for the user's approval.
export const TOOLS = [
  {
    name: 'search_notes', write: false,
    description: "Search the user's notes by meaning and by keywords. Returns up to 5 notes, best first, each with its id, title and the 40 words of its text that best match the query: read a note to see all of it. Search again with other words if the results don't help.",
    parameters: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string', minLength: 1, maxLength: 200, description: 'What to look for, in a few words.' } } },
  },
  {
    name: 'read_note', write: false,
    description: 'Read one note in full: its title, text and tags.',
    parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: { id } },
  },
  {
    name: 'create_note', write: true,
    description: 'Create a new note. The user must approve it first.',
    parameters: { type: 'object', additionalProperties: false, required: ['title'], properties: { title, body: { type: 'string', maxLength: 10_000 }, tags: tagList } },
  },
  {
    name: 'update_note', write: true,
    description: "Replace a note's title, its text, or both. Read the note first. The user must approve it first.",
    parameters: { type: 'object', additionalProperties: false, required: ['id'], minProperties: 2, properties: { id, title, body: { type: 'string', maxLength: 10_000 } } },
  },
  {
    name: 'tag_note', write: true,
    description: 'Add tags to a note, remove tags from it, or both. Tags are lowercase words. The user must approve it first.',
    parameters: { type: 'object', additionalProperties: false, required: ['id'], minProperties: 2, properties: { id, add: tagList, remove: tagList } },
  },
];

export const toolNamed = (name, tools = TOOLS) => tools.find((t) => t.name === name) ?? null;

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

// Checks a value against the small part of JSON Schema the tools use, and returns every problem as a
// message naming where it is ('$' for the value itself, '$.tags[1]' inside it); an empty list means it
// passes. Keywords:
//   type: 'object', 'string', 'array', 'integer', 'number' or 'boolean' (an integer is a number too);
//     a mismatch is '$.title: expected string, got number', and the other keywords aren't checked then
//   required: '$: missing "id"' for each absent name, in the list's order
//   properties: each present property checked against its schema, in the schema's order
//   additionalProperties: false: '$: unexpected "ownerId"' for each other key, in the value's order
//   minProperties: '$: expected at least 2 properties, got 1'
//   minLength, maxLength (strings, counted in code points, as JSON Schema counts them): '$.query:
//     longer than 200 characters', or 'shorter than 1 character' ('characters' for any other minimum)
//   pattern: '$.id: does not match ^[0-9a-f]{8}-...' (the pattern itself)
//   maxItems: '$.tags: more than 10 items'; items: each item checked, as '$.tags[0]'
//   enum: '$.mode: must be one of "a", "b"'
// The order: type, then required, properties, additionalProperties and minProperties for an object;
// minLength, maxLength, pattern and enum for a string; maxItems, then items, for an array.
//
// TODO (Step 2).
export function checkArgs(schema, value, where = '$') {
  const errors = [];
  const type = typeOf(value);
  const fits = schema.type === undefined || schema.type === type || (schema.type === 'number' && type === 'integer');
  if (!fits) return [`${where}: expected ${schema.type}, got ${type}`];
  if (type === 'object') {
    for (const name of schema.required ?? []) if (!Object.hasOwn(value, name)) errors.push(`${where}: missing "${name}"`);
    for (const [name, sub] of Object.entries(schema.properties ?? {})) {
      if (Object.hasOwn(value, name)) errors.push(...checkArgs(sub, value[name], `${where}.${name}`));
    }
    if (schema.additionalProperties === false) {
      for (const name of Object.keys(value)) if (!Object.hasOwn(schema.properties ?? {}, name)) errors.push(`${where}: unexpected "${name}"`);
    }
    const count = Object.keys(value).length;
    if (schema.minProperties !== undefined && count < schema.minProperties) errors.push(`${where}: expected at least ${schema.minProperties} properties, got ${count}`);
  }
  if (type === 'string') {
    const length = [...value].length;
    if (schema.minLength !== undefined && length < schema.minLength) errors.push(`${where}: shorter than ${schema.minLength} character${schema.minLength === 1 ? '' : 's'}`);
    if (schema.maxLength !== undefined && length > schema.maxLength) errors.push(`${where}: longer than ${schema.maxLength} characters`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) errors.push(`${where}: does not match ${schema.pattern}`);
  }
  if (schema.enum !== undefined && !schema.enum.includes(value)) errors.push(`${where}: must be one of ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}`);
  if (type === 'array') {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${where}: more than ${schema.maxItems} items`);
    if (schema.items) value.forEach((item, i) => errors.push(...checkArgs(schema.items, item, `${where}[${i}]`)));
  }
  return errors;
}

// The words a search compares, for a query and a note alike: lowercase runs of letters and digits, so
// "Ada's" holds "ada" and "07:40" holds "07" and "40".
const wordsOf = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// The part of a note a search shows: the window of `words` words that holds the most of the query's
// words (then the most matches), centred among the windows that tie, with "..." where text was cut.
// A note's first words are often not the ones that answer: the first version showed the first 40, and
// the agent, which could read the rest, almost never did.
export function snippet(text, query = '', words = 40) {
  const all = text.split(/\s+/).filter(Boolean);
  if (all.length <= words) return all.join(' ');
  const wanted = new Set(wordsOf(query));
  const hits = all.map((w) => wordsOf(w).filter((k) => wanted.has(k)));
  let best = [-1, -1];
  let starts = [];
  for (let i = 0; i + words <= all.length; i++) {
    const inWindow = hits.slice(i, i + words).flat();
    const score = [new Set(inWindow).size, inWindow.length];
    if (score[0] > best[0] || (score[0] === best[0] && score[1] > best[1])) [best, starts] = [score, [i]];
    else if (score[0] === best[0] && score[1] === best[1]) starts.push(i);
  }
  const start = best[0] === 0 ? 0 : starts[Math.floor(starts.length / 2)];
  const end = start + words;
  return `${start > 0 ? '... ' : ''}${all.slice(start, end).join(' ')}${end < all.length ? ' ...' : ''}`;
}
const normalizeTags = (tags) => [...new Set(tags.map((t) => t.trim().toLowerCase()))];

// A search that needs no search service: the user's notes ranked by how many of the query's words
// their title and text hold. For tests, and for a laptop without Chapter 35's and 42's services; the
// server passes Chapter 43's hybrid retriever instead.
export function simpleSearch(store) {
  return async ({ ownerId, q, limit = 5 }) => {
    const query = [...new Set(wordsOf(q))];
    const notes = await store.list({ ownerId });
    return notes
      .map((n) => ({ note: n, hits: query.filter((w) => new Set(wordsOf(`${n.title} ${n.body}`)).has(w)).length }))
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, limit)
      .map(({ note }) => ({ noteId: note.id, title: note.title, text: note.body, updatedAt: note.updatedAt }));
  };
}

// The tools bound to one user. run(name, args, { key }) checks the arguments, runs the tool as ownerId,
// and resolves to { ok: true, result } or { ok: false, error }: a bad argument or a missing note is an
// answer the model can read and act on, not an exception. key, for create_note, makes the new note's
// id, so running the same call twice (a retry after a crash) can't make two notes. A tool gets toolMs
// (20 s) to finish, with a signal search may use: one that takes longer answers { ok: false, error:
// 'the tool took too long' }, so a hung search can't hold a run, and its approval, for ever. A write
// that takes too long may still happen, so its error says to check.
//
// seen, if given, is an object the toolbox keeps up to date: each note's updatedAt when the agent last
// saw it. With it, update_note refuses a note that changed since, or that the agent never saw: the
// user may approve a change hours after it was proposed, and their own edits in between must not be
// overwritten. It checks just before it writes; an edit in the milliseconds between is still lost, as
// tag_note's race is.
export function createToolbox({ store, search, ownerId, tools = TOOLS, toolMs = 20_000, seen = null }) {
  if (!ownerId) throw new TypeError('createToolbox needs the signed-in user\'s id');
  const saw = (noteId, updatedAt) => {
    if (seen && updatedAt) seen[noteId] = updatedAt;
  };
  const handlers = {
    async search_notes({ query }, { signal }) {
      const found = await search({ ownerId, q: query, limit: 5, signal });
      for (const n of found.slice(0, 5)) saw(n.noteId, n.updatedAt);
      return { notes: found.slice(0, 5).map((n) => ({ id: n.noteId, title: n.title, snippet: snippet(n.text, query) })) };
    },
    async read_note({ id: noteId }) {
      const note = await store.get(noteId, { ownerId });
      saw(noteId, note?.updatedAt);
      return note ? { id: note.id, title: note.title, body: note.body, tags: note.tags } : null;
    },
    async create_note({ title, body = '', tags = [] }, { key }) {
      const noteId = key ? uuidFrom(`agent:${ownerId}:${key}`) : undefined;
      try {
        const note = await store.create({ id: noteId, title: title.trim(), body, tags: normalizeTags(tags), ownerId });
        saw(note.id, note.updatedAt);
        return { id: note.id, title: note.title, created: true };
      } catch (err) {
        if (err.code !== 'already_exists') throw err;
        const note = await store.get(noteId, { ownerId });
        return { id: noteId, title: note?.title ?? title, created: false };
      }
    },
    async update_note({ id: noteId, title, body }) {
      if (seen) {
        const now = await store.get(noteId, { ownerId });
        if (!now) return null;
        if (!Object.hasOwn(seen, noteId)) return { error: 'read the note before you change it' };
        if (seen[noteId] !== now.updatedAt) return { error: 'the note has changed since you read it: read it again, and propose the change again if it still applies' };
      }
      const note = await store.update(noteId, { title: title?.trim(), body }, { ownerId });
      saw(noteId, note?.updatedAt);
      return note ? { id: note.id, title: note.title, updated: true } : null;
    },
    async tag_note({ id: noteId, add = [], remove = [] }) {
      const note = await store.get(noteId, { ownerId });
      if (!note) return null;
      const drop = new Set(normalizeTags(remove));
      const tags = normalizeTags([...note.tags.filter((t) => !drop.has(t)), ...normalizeTags(add).filter((t) => !drop.has(t))]);
      if (tags.length > 10) return { error: 'a note can have at most 10 tags' };
      const updated = await store.update(noteId, { tags }, { ownerId });
      if (seen?.[noteId] === note.updatedAt) saw(noteId, updated?.updatedAt); // our own change: still as the agent knows it
      return updated ? { id: updated.id, tags: updated.tags } : null;
    },
  };
  return {
    tools,
    async run(name, args, { key } = {}) {
      const tool = toolNamed(name, tools);
      if (!tool || !handlers[name]) return { ok: false, error: `there is no tool named ${JSON.stringify(name)}` };
      args = JSON.parse(storableJson(args ?? null));
      const problems = checkArgs(tool.parameters, args);
      if (problems.length) return { ok: false, error: `bad arguments: ${problems.join('; ')}` };
      let result;
      try {
        result = await withTimeout((signal) => handlers[name](args, { key, signal }), toolMs);
      } catch (err) {
        if (err instanceof ResilienceError && err.code === 'timeout') return { ok: false, error: tool.write ? 'the tool took too long, and may still have made the change: check before you try again' : 'the tool took too long' };
        throw err;
      }
      if (result === null) return { ok: false, error: 'no such note' };
      if (result.error) return { ok: false, error: result.error };
      return { ok: true, result };
    },
  };
}
