import { createReferenceCache } from '../src/services/referenceCache';

test('reuses results and pending requests but isolates actor and workspace', async () => {
  const cache = createReferenceCache();
  const fetch = jest.fn().mockResolvedValue([{ id: 'a' }]);
  await Promise.all([
    cache.read('alice:alice', 'drivers', fetch),
    cache.read('alice:alice', 'drivers', fetch),
  ]);
  await cache.read('alice:alice', 'drivers', fetch);
  expect(fetch).toHaveBeenCalledTimes(1);
  await cache.read('admin:alice', 'drivers', fetch);
  await cache.read('alice:bob', 'drivers', fetch);
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('expiry and forced refresh fetch again; invalidation rejects a late cache fill', async () => {
  let clock = 1,
    resolve;
  const cache = createReferenceCache({ now: () => clock });
  const fetch = jest.fn().mockResolvedValue([]);
  await cache.read('a:a', 'x', fetch, { ttl: 10 });
  clock = 12;
  await cache.read('a:a', 'x', fetch, { ttl: 10 });
  await cache.read('a:a', 'x', fetch, { forceRefresh: true });
  expect(fetch).toHaveBeenCalledTimes(3);
  const pending = cache.read(
    'a:a',
    'late',
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  await Promise.resolve();
  cache.invalidate();
  resolve(['old']);
  await pending;
  expect(
    await cache.read('a:a', 'late', () => Promise.resolve(['new'])),
  ).toEqual(['new']);
});

test('disk cache survives restart; permission denial never returns stale data', async () => {
  let serialized = null,
    clock = 1;
  const storage = {
    getItem: async () => serialized,
    setItem: async (_key, value) => {
      serialized = value;
    },
  };
  const first = createReferenceCache({ now: () => clock });
  first.configureStorage(storage);
  await first.read('a:a', 'x', () => Promise.resolve(['saved']), {
    persist: true,
  });
  await Promise.resolve();
  await Promise.resolve();
  const second = createReferenceCache({ now: () => clock });
  second.configureStorage(storage);
  const fetch = jest.fn();
  expect(await second.read('a:a', 'x', fetch, { persist: true })).toEqual([
    'saved',
  ]);
  expect(fetch).not.toHaveBeenCalled();
  clock = 70000;
  await expect(
    second.read(
      'a:a',
      'x',
      () => Promise.reject({ code: 'firestore/permission-denied' }),
      { persist: true },
    ),
  ).rejects.toEqual({ code: 'firestore/permission-denied' });
});

test('bounds memory and persisted entries', async () => {
  const cache = createReferenceCache({ maxEntries: 2 });
  const fetch = jest.fn().mockResolvedValue([]);
  for (const key of ['one', 'two', 'three', 'one'])
    await cache.read('a:a', key, fetch);
  expect(fetch).toHaveBeenCalledTimes(4);
});
