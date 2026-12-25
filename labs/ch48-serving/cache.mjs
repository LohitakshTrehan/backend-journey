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
      throw new Error('admit: not written yet (Step 4)');
    },
    append(id, token) {
      throw new Error('append: not written yet (Step 4)');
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
      throw new Error('release: not written yet (Step 4)');
    },
    stats: () => ({ used: blocks - free - idle.size, idle: idle.size, free }),
  };
}
