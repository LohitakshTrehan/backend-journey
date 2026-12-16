// A least-recently-used cache with optional expiry: the classic machine-coding question.
// A Map finds an entry by key in constant time. A doubly linked list keeps the entries in order of
// use, newest at the tail, so moving one to the tail and dropping the oldest are constant time too.
export class LruCache {
  #nodes = new Map(); // key -> node { key, value, expiresAt, prev, next }
  #head = { next: null }; // sentinels: head.next is the least recently used node, tail.prev the most
  #tail = { prev: null };
  #maxEntries;
  #ttlMs;
  #now;
  #onEvict;
  #stats = { hits: 0, misses: 0, evictions: 0, expirations: 0 };

  constructor({ maxEntries, ttlMs = Infinity, now = () => performance.now(), onEvict = () => {} } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new RangeError('maxEntries must be a whole number, 1 or more');
    if (!(ttlMs > 0)) throw new RangeError('ttlMs must be more than 0');
    this.#maxEntries = maxEntries;
    this.#ttlMs = ttlMs;
    this.#now = now;
    this.#onEvict = onEvict;
    this.#head.next = this.#tail;
    this.#tail.prev = this.#head;
  }

  get size() {
    return this.#nodes.size;
  }

  get(key) {
    const node = this.#live(key);
    if (!node) {
      this.#stats.misses++;
      return undefined;
    }
    this.#stats.hits++;
    this.#unlink(node);
    this.#append(node); // now the most recently used
    return node.value;
  }

  has(key) {
    return this.#live(key) !== undefined; // a peek: it doesn't count as a use
  }

  set(key, value, { ttlMs = this.#ttlMs } = {}) {
    if (!(ttlMs > 0)) throw new RangeError('ttlMs must be more than 0');
    const old = this.#nodes.get(key);
    if (old) this.#unlink(old);
    const node = { key, value, expiresAt: this.#now() + ttlMs, prev: null, next: null };
    this.#nodes.set(key, node);
    this.#append(node);
    if (this.#nodes.size > this.#maxEntries) {
      const oldest = this.#head.next;
      this.#unlink(oldest);
      this.#nodes.delete(oldest.key);
      this.#stats.evictions++;
      this.#onEvict(oldest.key, oldest.value, 'capacity');
    }
    return this;
  }

  delete(key) {
    const node = this.#nodes.get(key);
    if (!node) return false;
    this.#unlink(node);
    this.#nodes.delete(key);
    return true;
  }

  stats() {
    return { ...this.#stats };
  }

  // The node for key if it's there and not expired. An expired entry is removed on the spot.
  #live(key) {
    const node = this.#nodes.get(key);
    if (!node) return undefined;
    if (this.#now() >= node.expiresAt) {
      this.#unlink(node);
      this.#nodes.delete(key);
      this.#stats.expirations++;
      this.#onEvict(key, node.value, 'expired');
      return undefined;
    }
    return node;
  }

  #unlink(node) {
    node.prev.next = node.next;
    node.next.prev = node.prev;
  }

  #append(node) {
    node.prev = this.#tail.prev;
    node.next = this.#tail;
    this.#tail.prev.next = node;
    this.#tail.prev = node;
  }
}
