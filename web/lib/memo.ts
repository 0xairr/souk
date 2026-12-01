// A small TTL cache with a hard cap on entries. Keys can come from URLs (any address, any token id), so the cap
// is what stops a visitor from growing server memory without bound: the oldest entries are evicted first.
export function createMemo(ttlMs: number, maxEntries: number) {
  const store = new Map<string, { at: number; value: Promise<unknown> }>();

  function memo<T>(key: string, fn: () => Promise<T>, now = Date.now()): Promise<T> {
    const hit = store.get(key);
    if (hit && now - hit.at < ttlMs) return hit.value as Promise<T>;
    if (hit) store.delete(key);
    const value = fn();
    store.set(key, { at: now, value });
    value.catch(() => store.delete(key));
    for (const k of store.keys()) {
      if (store.size <= maxEntries) break;
      store.delete(k); // Map iterates in insertion order: oldest first
    }
    return value;
  }

  return { memo, size: () => store.size };
}
