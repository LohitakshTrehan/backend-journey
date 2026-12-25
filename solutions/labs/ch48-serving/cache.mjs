// The KV cache's memory, handed out in blocks (Chapter 48).
import { createHash } from 'node:crypto';

// A full block's key: its own tokens and the key of the block before it ('' for the first), so two
// blocks have the same key only when everything up to their end is the same.
export function blockKey(parent, tokens) {
  return createHash('sha256').update(`${parent}|${tokens.join(',')}`).digest('base64');
}

// A cache with room for everything, for the steps before this one.
export function unlimitedCache() {
  return { admit: () => 0, append: () => true, commit: () => {}, release: () => {}, stats: () => ({ used: 0, idle: 0, free: Infinity }) };
}

// Memory for `blocks` blocks of `blockTokens` tokens each. Every block is in use by one or more
// requests, idle (no request uses it, but it still holds a prefix a later one may share), or free.
//
// - admit(id, tokens): room for a request's tokens, all at once. The full blocks at its start that the
//   cache already holds are shared, not taken again, but at least one token is always left to read: the
//   model needs a pass to write anything. Returns how many tokens are shared, or null, changing nothing,
//   when there isn't room for the rest.
// - append(id, token): room for one more token, in a new block when the last one is full. Returns false,
//   changing nothing, when it needs a block and there is none.
// - commit(id, count): the request's first `count` tokens have been read into the cache, so every full
//   block among them can be shared from now on. If another block already has the same key, that one
//   stays the shared one.
// - release(id): the request is done, or paused. A block nobody uses any more goes idle if it can be
//   shared, and free if it can't.
// - stats(): { used, idle, free }, in blocks. They add up to `blocks`.
//
// A new block comes from the free ones first. When none is free, the block that has been idle longest
// gives up what it holds. A request's blocks go idle last one first, so the start of a prompt, the part
// most likely to be shared, is the last to go.
export function createCache({ blocks, blockTokens = 16 }) {
  // A block is { key, users }: its key once it can be shared, else null, and how many requests use it.
  const requests = new Map(); // id -> { tokens, blocks, committed (how many blocks), parent (the last one's key) }
  const shared = new Map(); // key -> block, for every block that can be shared
  const idle = new Set(); // the idle blocks, the one that has been idle longest first
  let free = blocks; // how many blocks are free

  // A new block with one user. Ask only when one is free or idle.
  function take() {
    if (free > 0) free--;
    else {
      const [oldest] = idle;
      idle.delete(oldest);
      shared.delete(oldest.key);
    }
    return { key: null, users: 1 };
  }

  return {
    admit(id, tokens) {
      const hits = [];
      let parent = '';
      for (let end = blockTokens; end < tokens.length; end += blockTokens) { // <, not <=: one token is always left
        const key = blockKey(parent, tokens.slice(end - blockTokens, end));
        if (!shared.has(key)) break;
        hits.push(shared.get(key));
        parent = key;
      }
      const need = Math.ceil(tokens.length / blockTokens) - hits.length;
      if (need > free + idle.size - hits.filter((b) => b.users === 0).length) return null;
      for (const block of hits) if (block.users++ === 0) idle.delete(block);
      const mine = [...hits, ...Array.from({ length: need }, take)];
      requests.set(id, { tokens: [...tokens], blocks: mine, committed: hits.length, parent });
      return hits.length * blockTokens;
    },
    append(id, token) {
      const r = requests.get(id);
      if (r.tokens.length === r.blocks.length * blockTokens) {
        if (free + idle.size === 0) return false;
        r.blocks.push(take());
      }
      r.tokens.push(token);
      return true;
    },
    commit(id, count) {
      const r = requests.get(id);
      while ((r.committed + 1) * blockTokens <= count) {
        const start = r.committed * blockTokens;
        const key = blockKey(r.parent, r.tokens.slice(start, start + blockTokens));
        const block = r.blocks[r.committed];
        if (!shared.has(key)) {
          block.key = key;
          shared.set(key, block);
        }
        r.parent = key;
        r.committed++;
      }
    },
    release(id) {
      for (const block of requests.get(id).blocks.reverse()) {
        if (--block.users > 0) continue;
        if (block.key === null) free++;
        else idle.add(block);
      }
      requests.delete(id);
    },
    stats: () => ({ used: blocks - free - idle.size, idle: idle.size, free }),
  };
}
