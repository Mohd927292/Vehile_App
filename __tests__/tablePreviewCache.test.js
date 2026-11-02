import {
  createTablePreviewCache,
  tableQueryKey,
} from '../src/services/tablePreviewCache';

const options = { direction: 'desc', sortField: 'dateTimestamp' };
const key = (actor = 'alice', owner = 'alice', filters = {}) =>
  tableQueryKey(actor, owner, { ...options, ...filters });

test('preview identity includes actor, owner and every query filter', async () => {
  const cache = createTablePreviewCache();
  cache.write(key(), [{ id: 'a', from: 'Warehouse', to: 'Party' }]);
  expect((await cache.read(key())).rows[0].id).toBe('a');
  for (const identity of [
    key('bob'),
    key('alice', 'bob'),
    key('alice', 'alice', { partyId: 'party-b' }),
    key('alice', 'alice', { vehicleNo: 'AB12' }),
    key('alice', 'alice', { search: 'other' }),
    key('alice', 'alice', { month: '2026-02' }),
    key('alice', 'alice', { sortField: 'amount' }),
    key('alice', 'alice', { direction: 'asc' }),
    key('alice', 'alice', { fromDate: new Date(1) }),
    key('alice', 'alice', { toDate: new Date(2) }),
  ])
    expect(await cache.read(identity)).toBeNull();
  expect(() => key(null)).toThrow('signed-in');
});

test('disk stores bounded display rows, preserves typed newlines, and never stores a cursor', async () => {
  let raw;
  const storage = {
    getItem: async () => raw,
    setItem: async (_key, value) => {
      raw = value;
    },
  };
  const cache = createTablePreviewCache({ maxEntries: 2 });
  cache.configureStorage(storage);
  const row = {
    id: 'a',
    from: 'From\nSecond line',
    to: 'To',
    amount: 0,
    tripAmount: 500,
    searchTokens: ['private', 'large'],
    cursor: 'native',
  };
  for (const actor of ['first', 'second', 'third'])
    cache.write(
      key(actor),
      Array.from({ length: 60 }, () => row),
    );
  await cache.flush();
  expect(raw).not.toContain('searchTokens');
  expect(raw).not.toContain('cursor');
  const restored = createTablePreviewCache();
  restored.configureStorage(storage);
  expect(await restored.read(key('first'))).toBeNull();
  const saved = await restored.read(key('third'));
  expect(saved.rows).toHaveLength(40);
  expect(saved.rows[0]).toMatchObject({
    from: 'From\nSecond line',
    amount: 0,
    tripAmount: 500,
  });
});

test('expiry, mutation and late writes never resurrect invalidated previews', async () => {
  let time = 100;
  const cache = createTablePreviewCache({ now: () => time });
  cache.write(key(), [{ id: 'old' }]);
  time += 86400001;
  expect(await cache.read(key())).toBeNull();
  const revision = cache.getRevision();
  cache.invalidate();
  cache.write(key(), [{ id: 'late' }], revision);
  expect(await cache.read(key())).toBeNull();
});

test('permission rejection blocks an in-flight disk hydration', async () => {
  let complete;
  const cache = createTablePreviewCache();
  cache.configureStorage({
    getItem: () =>
      new Promise(resolve => {
        complete = resolve;
      }),
    setItem: async () => {},
  });
  const pending = cache.read(key());
  cache.forget(key());
  complete(
    JSON.stringify([[key(), { time: Date.now(), rows: [{ id: 'denied' }] }]]),
  );
  expect(await pending).toBeNull();
});
