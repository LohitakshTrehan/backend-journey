import { randomUUID } from 'node:crypto';

// Keeps notes in a Map. Every method is async so a database store can replace it later.
export function createMemoryStore() {
  const notes = new Map();
  return {
    async list() {
      return [...notes.values()].reverse(); // newest first
    },
    async get(id) {
      return notes.get(id) ?? null;
    },
    async create({ title, body }) {
      const now = new Date().toISOString();
      const note = { id: randomUUID(), title, body, createdAt: now, updatedAt: now };
      notes.set(note.id, note);
      return note;
    },
    async update(id, changes) {
      const note = notes.get(id);
      if (!note) return null;
      Object.assign(note, changes, { updatedAt: new Date().toISOString() });
      return note;
    },
    async remove(id) {
      return notes.delete(id);
    },
  };
}
