import { randomUUID } from 'node:crypto';

// Which owner a call is about: { ownerId } for one user's notes, or { allOwners: true } on purpose.
// Anything else throws, so a handler that forgets the owner fails loudly instead of leaking.
export function ownerOf(scope = {}) {
  if (scope.allOwners === true) return undefined;
  if (typeof scope.ownerId === 'string') return scope.ownerId;
  throw new Error('Store calls must pass { ownerId } or { allOwners: true }');
}

// Keeps notes in a Map. Every method is async so a database store can replace it later.
export function createMemoryStore() {
  const notes = new Map();
  const visible = (note, ownerId) => Boolean(note) && (ownerId === undefined || note.ownerId === ownerId);
  return {
    async list(scope) {
      const ownerId = ownerOf(scope);
      return [...notes.values()].reverse().filter((note) => visible(note, ownerId)); // newest first
    },
    async get(id, scope) {
      const note = notes.get(id);
      return visible(note, ownerOf(scope)) ? note : null;
    },
    async create({ title, body, ownerId }) {
      ownerOf({ ownerId });
      const now = new Date().toISOString();
      const note = { id: randomUUID(), title, body, ownerId, createdAt: now, updatedAt: now };
      notes.set(note.id, note);
      return note;
    },
    async update(id, changes, scope) {
      const note = notes.get(id);
      if (!visible(note, ownerOf(scope))) return null;
      Object.assign(note, changes, { updatedAt: new Date().toISOString() });
      return note;
    },
    async remove(id, scope) {
      return visible(notes.get(id), ownerOf(scope)) ? notes.delete(id) : false;
    },
  };
}
