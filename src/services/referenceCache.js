// Cache only reference lookups. Authoritative trip writes, export queries and
// pagination cursors must never use this cache.
export function createReferenceCache({ now = Date.now, maxEntries = 80 } = {}) {
  const entries = new Map(),
    pending = new Map();
  let storage,
    hydration,
    revision = 0,
    writing = Promise.resolve();
  const diskKey = 'triptrack:reference-cache:v1';
  const save = () => {
    if (!storage) return;
    writing = writing
      .catch(() => {})
      .then(() =>
        storage.setItem(
          diskKey,
          JSON.stringify([...entries].filter(([, item]) => item.persist)),
        ),
      )
      .catch(() => {});
  };
  const trim = () => {
    while (entries.size > maxEntries)
      entries.delete(entries.keys().next().value);
  };
  const hydrate = async () => {
    if (!storage) return;
    if (!hydration) {
      const generation = revision;
      hydration = storage
        .getItem(diskKey)
        .then(raw => {
          if (generation !== revision) return;
          const records = JSON.parse(raw || '[]');
          if (!Array.isArray(records)) return;
          for (const [key, item] of records) {
            if (
              typeof key === 'string' &&
              Array.isArray(item?.data) &&
              now() - item.time < 86400000 &&
              !entries.has(key)
            )
              entries.set(key, item);
          }
          trim();
        })
        .catch(() => {});
    }
    await hydration;
  };
  return {
    configureStorage(value) {
      storage = value;
    },
    async read(
      scope,
      name,
      fetch,
      { ttl = 60000, persist = false, forceRefresh = false } = {},
    ) {
      if (!scope)
        throw new Error('A signed-in workspace is required for cached data.');
      if (persist) await hydrate();
      const key = JSON.stringify([scope, name]);
      const cached = entries.get(key);
      if (!forceRefresh && cached && now() - cached.time < ttl)
        return cached.data;
      if (pending.has(key)) return pending.get(key);
      const generation = revision;
      const task = Promise.resolve()
        .then(fetch)
        .then(data => {
          if (generation === revision) {
            entries.delete(key);
            entries.set(key, { time: now(), data, persist });
            trim();
            if (persist) save();
          }
          return data;
        })
        .catch(error => {
          // Never hide permission/authentication errors with a cached answer.
          if (
            persist &&
            cached &&
            now() - cached.time < 86400000 &&
            /(?:unavailable|deadline-exceeded|network-request-failed)$/.test(
              error.code || '',
            )
          )
            return cached.data;
          entries.delete(key);
          if (persist) save();
          throw error;
        })
        .finally(() => {
          if (pending.get(key) === task) pending.delete(key);
        });
      pending.set(key, task);
      return task;
    },
    invalidate() {
      // Conservative cross-reference invalidation after a successful mutation.
      // Outstanding requests may finish for their caller but cannot repopulate it.
      revision++;
      entries.clear();
      pending.clear();
      save();
    },
  };
}

export const referenceCache = createReferenceCache();
