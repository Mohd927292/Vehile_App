const mockReset = jest.fn();
const mockOpen = jest.fn();
const mockReadExtra = jest.fn();
const mockOpenLocal = jest.fn();
const mockPlayLocal = jest.fn();
const mockPlayRank = jest.fn();
const mockThumbLocal = jest.fn();
const mockThumbRank = jest.fn();
jest.mock('../src/services/tripExtras', () => ({
  readExtraMedia: (...args) => mockReadExtra(...args),
}));
const mockGetIdToken = jest.fn();
const mockWorkspace = jest.fn();
jest.mock('react-native', () => ({
  NativeModules: {
    FleetFiles: {
      reset: mockReset,
      open: mockOpen,
      openLocal: mockOpenLocal,
      playLocal: mockPlayLocal,
      playRank: mockPlayRank,
      thumbnailLocal: mockThumbLocal,
      thumbnailRank: mockThumbRank,
    },
  },
}));
jest.mock('@react-native-firebase/auth', () => ({
  getIdToken: user => mockGetIdToken(user),
  getAuth: () => ({ currentUser: { uid: 'owner' } }),
}));
jest.mock('../src/services/workspace', () => ({
  getWorkspaceId: () => mockWorkspace(),
}));
const {
  rankLogout,
  loadFleet,
  loadRankBills,
  openFleetMedia,
} = require('../src/services/fleet');
const beforeFetch = global.fetch;
test('separate photo and voice cells use authorized inline paths for each source', async () => {
  const row = { billId: 'rank', kind: 'repair', photo: true, audio: true };
  const local = { ...row, billId: 'trip:A', entryId: 'A', owner: 'owner' };
  global.fetch.mockResolvedValueOnce(reply({ rows: [row], nextCursor: null }));
  await loadFleet();
  const preview = { current: () => true, thumbnail: true };
  const player = { current: () => true, id: 'voice-1' };
  const state = { playing: true, duration: 2450, position: 0 };
  mockThumbRank.mockResolvedValueOnce('thumb1');
  mockThumbLocal.mockResolvedValueOnce('thumb2');
  mockPlayRank.mockResolvedValueOnce(state);
  mockPlayLocal.mockResolvedValueOnce(state);
  await expect(openFleetMedia(row, 'photo', false, preview)).resolves.toBe(
    'thumb1',
  );
  expect(mockThumbRank).toHaveBeenCalledWith('trip-token', 'rank', 'repair');
  await expect(openFleetMedia(row, 'audio', false, player)).resolves.toEqual(
    state,
  );
  expect(mockPlayRank).toHaveBeenCalledWith(
    'voice-1',
    'trip-token',
    'rank',
    'repair',
  );
  mockReadExtra
    .mockResolvedValueOnce({ data: 'abcd', mime: 'image/jpeg' })
    .mockResolvedValueOnce({ data: 'efgh', mime: 'audio/mp4' });
  await expect(openFleetMedia(local, 'photo', false, preview)).resolves.toBe(
    'thumb2',
  );
  expect(mockThumbLocal).toHaveBeenCalledWith('abcd', 'image/jpeg');
  await expect(openFleetMedia(local, 'audio', false, player)).resolves.toEqual(
    state,
  );
  expect(mockPlayLocal).toHaveBeenCalledWith('voice-1', 'efgh', 'audio/mp4');
  expect(mockOpen).not.toHaveBeenCalled();
  expect(mockOpenLocal).not.toHaveBeenCalled();
});

test('a superseded local transfer cannot start a recording or return the wrong photo', async () => {
  global.fetch.mockResolvedValueOnce(reply({ rows: [], nextCursor: null }));
  await loadFleet();
  const row = { entryId: 'A', owner: 'owner', photo: true, audio: true };
  for (const media of ['photo', 'audio']) {
    let active = true;
    mockReadExtra.mockImplementationOnce(async () => {
      active = false;
      return { data: 'late' };
    });
    await expect(
      openFleetMedia(row, media, false, {
        id: 'late',
        thumbnail: media === 'photo',
        current: () => active,
      }),
    ).resolves.toBe(false);
  }
  expect(mockThumbLocal).not.toHaveBeenCalled();
  expect(mockPlayLocal).not.toHaveBeenCalled();
});
function reply(data, status = 200) {
  return { ok: status === 200, status, json: async () => data };
}
beforeEach(() => {
  mockWorkspace.mockReturnValue('owner');
  mockGetIdToken.mockResolvedValue('trip-token');
  global.fetch = jest.fn();
});
afterEach(async () => {
  await rankLogout();
  global.fetch = beforeFetch;
  jest.clearAllMocks();
  jest.useRealTimers();
});
test('TripTrack sign-in covers all Rank pages without separate credentials', async () => {
  global.fetch
    .mockResolvedValueOnce(
      reply({ rows: [], nextCursor: null, billsCursor: 'same-time' }),
    )
    .mockResolvedValueOnce(
      reply({ rows: [{ billId: 'a' }], nextCursor: 'page2' }),
    )
    .mockResolvedValueOnce(
      reply({ rows: [{ billId: 'b' }], nextCursor: null }),
    );
  await loadFleet();
  const { rows } = await loadRankBills();
  expect(rows.map(row => row.billId)).toEqual(['a', 'b']);
  const calls = global.fetch.mock.calls;
  expect(calls).toHaveLength(3);
  expect(mockGetIdToken).toHaveBeenCalledTimes(3);
  expect(JSON.parse(calls[1][1].body)).toEqual({});
  expect(JSON.parse(calls[2][1].body).cursor).toBe('page2');
  for (const [url, req] of calls) {
    expect(url).toMatch(
      /^https:\/\/rank-fleet-api-[^.]+\.asia-south1\.run\.app\/trip\/(bills|list)$/,
    );
    expect(req.headers.Authorization).toBe('Bearer trip-token');
    expect(req.body).not.toMatch(/password|email|trip-token/);
  }
});
test('duplicate pages or mismatched workspace cannot display or download records', async () => {
  const data = {
    rows: [{ billId: 'b', kind: 'repair' }],
    nextCursor: 'repeated',
  };
  global.fetch.mockResolvedValue(reply(data));
  await expect(loadFleet()).rejects.toThrow('Incomplete');
  mockWorkspace.mockReturnValue('other');
  await expect(openFleetMedia({ audio: true }, 'audio')).rejects.toThrow();
  expect(mockOpen).not.toHaveBeenCalled();
  await expect(loadFleet()).rejects.toThrow('session changed');
});
test('sign out while reading invalidates even a successful response', async () => {
  global.fetch.mockImplementationOnce(async () => {
    await rankLogout();
    return reply({ rows: [], nextCursor: null, billsCursor: 'one' });
  });
  await expect(loadFleet()).rejects.toThrow('session changed');
});
test('a rejected bill page cannot be mistaken for a complete result', async () => {
  global.fetch
    .mockResolvedValueOnce(reply({ rows: [{ billId: 'a' }], nextCursor: 'n' }))
    .mockResolvedValueOnce(reply({}, 403));
  await expect(loadRankBills()).rejects.toThrow('administrator');
});

test('marker polling reuses exact snapshots, changes invalidate only dependent tables', async () => {
  const ver = (a, b) => 'v1.' + a.repeat(64) + '.' + b.repeat(64);
  const page = {
    rows: [{ billId: 'A' }],
    nextCursor: null,
    version: ver('a', 'b'),
  };
  global.fetch
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply({ version: ver('a', 'c') }))
    .mockResolvedValueOnce(reply({ version: ver('a', 'c') }))
    .mockResolvedValueOnce(reply({ ...page, version: ver('a', 'c'), rows: [] }))
    .mockResolvedValueOnce(reply({ version: ver('d', 'c') }))
    .mockResolvedValueOnce(
      reply({ ...page, version: ver('d', 'c'), rows: [] }),
    );
  const first = await loadFleet();
  const bills = await loadRankBills();
  expect(await loadFleet()).toBe(first);
  expect((await loadRankBills()).rows).toEqual([]);
  expect(bills.rows).toEqual([{ billId: 'A' }]);
  expect((await loadFleet()).rows).toEqual([]);
  expect(global.fetch.mock.calls.map(([url]) => url.split('/').pop())).toEqual([
    'list',
    'bills',
    'changes',
    'changes',
    'bills',
    'changes',
    'list',
  ]);
});

test('access denial purges all cached pages, fresh logins and manual refresh never reuse them', async () => {
  const page = { rows: [], nextCursor: null, version: 'one' };
  global.fetch
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply({}, 403))
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply(page));
  const first = await loadFleet();
  await expect(loadFleet()).rejects.toThrow('administrator');
  expect(await loadFleet()).not.toBe(first);
  await loadFleet({ force: true });
  rankLogout();
  await loadFleet();
  expect(
    global.fetch.mock.calls.filter(([url]) => url.endsWith('/list')),
  ).toHaveLength(4);
});

test('aborting during pagination stops page reads and keeps incomplete results out of the cache', async () => {
  const ctl = new AbortController();
  global.fetch
    .mockResolvedValueOnce(
      reply({ rows: [{ billId: 'a' }], nextCursor: 'b', version: 'v' }),
    )
    .mockResolvedValueOnce(reply({ rows: [], nextCursor: null }));
  await expect(
    loadFleet({ signal: ctl.signal, onProgress: () => ctl.abort() }),
  ).rejects.toThrow('cancelled');
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect((await loadFleet()).rows).toHaveLength(0);
  expect(global.fetch.mock.calls[1][0]).toMatch(/\/list$/);
});

test('legacy responses work without a version or a changes endpoint', async () => {
  const page = { rows: [], nextCursor: null };
  global.fetch
    .mockResolvedValueOnce(reply({ ...page, version: 'one' }))
    .mockResolvedValueOnce(reply({}, 404))
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply(page));
  await loadFleet();
  await loadFleet();
  await loadFleet();
  expect(global.fetch.mock.calls.map(([url]) => url.split('/').pop())).toEqual([
    'list',
    'changes',
    'list',
    'list',
  ]);
});

test('an old cached row removed out of band ages out even if the newest document never changed', async () => {
  jest.useFakeTimers();
  const page = {
    rows: [{ billId: 'old', kind: 'repair' }],
    nextCursor: null,
    version: 'same',
  };
  global.fetch
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply({ version: page.version }))
    .mockResolvedValueOnce(reply({ ...page, rows: [] }));
  const first = await loadFleet();
  jest.advanceTimersByTime(29 * 60 * 1000);
  expect(await loadFleet()).toBe(first);
  jest.advanceTimersByTime(60 * 1000);
  expect((await loadFleet()).rows).toEqual([]);
  expect(global.fetch.mock.calls.map(([url]) => url.split('/').pop())).toEqual([
    'list',
    'changes',
    'list',
  ]);
});

test('only rows in the current authorized snapshot can open or download files', async () => {
  const row = { billId: 'b1', kind: 'payment', photo: true, audio: true };
  const page = { rows: [row], nextCursor: null, version: 'same' };
  global.fetch
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply({ ...page, rows: [{ ...row }] }));
  await loadFleet();
  await expect(openFleetMedia(row, 'photo')).resolves.toBe(true);
  expect(mockOpen).toHaveBeenCalledWith(
    'trip-token',
    row.billId,
    row.kind,
    'photo',
    false,
  );
  mockOpen.mockRejectedValueOnce({ code: 'FLEET_CANCELLED' });
  await expect(openFleetMedia(row, 'audio', true)).resolves.toBe(false);
  expect(mockOpen).toHaveBeenCalledWith(
    'trip-token',
    row.billId,
    row.kind,
    'audio',
    true,
  );
  await loadFleet({ force: true });
  await expect(openFleetMedia(row, 'photo', true)).rejects.toThrow(
    'Entry changed',
  );
  expect(mockOpen).toHaveBeenCalledTimes(2);
});

test('a denied attachment request also expires the cached table immediately', async () => {
  const row = { billId: 'b1', kind: 'repair', photo: true, audio: true };
  global.fetch.mockResolvedValueOnce(
    reply({ rows: [row], nextCursor: null, version: 'same' }),
  );
  await loadFleet();
  mockReset.mockClear();
  mockOpen.mockRejectedValueOnce({ code: 'FLEET_DENIED' });
  await expect(openFleetMedia(row, 'audio', true)).rejects.toMatchObject({
    status: 403,
  });
  expect(mockReset).toHaveBeenCalledTimes(1);
  await expect(openFleetMedia(row, 'photo')).rejects.toThrow('Entry changed');
  expect(mockOpen).toHaveBeenCalledTimes(1);
});

test('revoked access clears previews and blocks even a pending tap when the gateway sends no JSON', async () => {
  const row = { billId: 'b1', kind: 'payment', audio: true };
  const page = { rows: [row], nextCursor: null, version: 'same' };
  global.fetch
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce({ ok: false, status: 403 });
  await loadFleet();
  mockReset.mockClear();
  await expect(loadFleet()).rejects.toMatchObject({ status: 403 });
  expect(mockReset).toHaveBeenCalledTimes(1);
  await expect(openFleetMedia(row, 'audio')).rejects.toThrow('Entry changed');
  expect(mockOpen).not.toHaveBeenCalled();
});

test('workspace reset wins while Firebase renews a token', async () => {
  let done;
  mockGetIdToken.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        done = resolve;
      }),
  );
  const pending = loadFleet();
  rankLogout();
  done('late');
  await expect(pending).rejects.toThrow('session changed');
  expect(global.fetch).not.toHaveBeenCalled();
});
test('no token or expired session cannot make a delegated request', async () => {
  mockGetIdToken.mockResolvedValueOnce(null);
  await expect(loadFleet()).rejects.toMatchObject({ status: 401 });
  expect(global.fetch).not.toHaveBeenCalled();
  expect(mockReset).toHaveBeenCalled();
});

test('local extras open only for their own session and never fetch by Rank bill ID', async () => {
  global.fetch.mockResolvedValueOnce(reply({ rows: [], nextCursor: null }));
  await loadFleet();
  const line = { entryId: 'sample_repair', owner: 'owner', photo: true };
  mockReadExtra.mockResolvedValueOnce({ mime: 'image/jpeg', data: 'QUJD' });
  await expect(openFleetMedia(line, 'photo', true)).resolves.toBe(true);
  expect(mockOpenLocal).toHaveBeenCalledWith(
    'QUJD',
    'image/jpeg',
    'photo',
    true,
  );
  expect(mockOpen).not.toHaveBeenCalled();
  mockReadExtra.mockImplementationOnce(async () => {
    rankLogout();
    return { mime: 'image/jpeg', data: 'ZGVm' };
  });
  await expect(openFleetMedia(line, 'photo')).rejects.toThrow();
  expect(mockOpenLocal).toHaveBeenCalledTimes(1);
});
