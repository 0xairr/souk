// A small TTL cache with a hard cap on entries. Keys can come from URLs (any address, any token id), so the cap
// is what stops a visitor from growing server memory without bound: the oldest entries are evicted first.
// Once a value has been computed, an expired entry is served as-is while a fresh one is computed in the background
// (stale-while-revalidate), so no visitor waits on a recompute. Only the very first computation is waited on.
export function createMemo(ttlMs: number, maxEntries: number) {
  const store = new Map<string, { at: number; value: Promise<unknown>; settled: boolean; refreshing: boolean }>();

  function compute<T>(key: string, fn: () => Promise<T>, now: number): Promise<T> {
    const value = fn();
    const entry = { at: now, value: value as Promise<unknown>, settled: false, refreshing: false };
    store.set(key, entry);
    value.then(
      () => (entry.settled = true),
      () => store.get(key) === entry && store.delete(key),
    );
    for (const k of store.keys()) {
      if (store.size <= maxEntries) break;
      store.delete(k); // Map iterates in insertion order: oldest first
    }
    return value;
  }

  function memo<T>(key: string, fn: () => Promise<T>, now = Date.now()): Promise<T> {
    const hit = store.get(key);
    if (!hit) return compute(key, fn, now);
    if (now - hit.at < ttlMs) return hit.value as Promise<T>;
    if (!hit.settled) return hit.value as Promise<T>; // still computing
    if (!hit.refreshing) {
      hit.refreshing = true;
      fn().then(
        (v) => {
          if (store.get(key) === hit) store.set(key, { at: Date.now(), value: Promise.resolve(v), settled: true, refreshing: false });
        },
        () => (hit.refreshing = false), // keep serving the last good value; retry on a later request
      );
    }
    return hit.value as Promise<T>;
  }

  return { memo, size: () => store.size };
}
