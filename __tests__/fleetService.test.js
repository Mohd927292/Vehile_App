const mockReset = jest.fn();
const mockOpen = jest.fn();
const mockWorkspace = jest.fn();
jest.mock('react-native', () => ({
  NativeModules: {
    FleetFiles: {
      rankAuthKey: 'fixture',
      signingCertificate: 'fixture',
      appId: 'fixture',
      reset: mockReset,
      open: mockOpen,
    },
  },
}));
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'owner' } }),
}));
jest.mock('../src/services/workspace', () => ({
  getWorkspaceId: () => mockWorkspace(),
}));
const {
  rankLogin,
  rankLogout,
  rankSession,
  loadFleet,
  loadRankBills,
  openFleetMedia,
} = require('../src/services/fleet');
const beforeFetch = global.fetch;
function reply(data, status = 200) {
  return { ok: status === 200, status, json: async () => data };
}
const login = {
  idToken: 'rank-session',
  refreshToken: 'r',
  email: 'sample@example.test',
  localId: 'rank',
  expiresIn: '3600',
};
beforeEach(async () => {
  mockWorkspace.mockReturnValue('owner');
  global.fetch = jest.fn().mockResolvedValueOnce(reply(login));
  await rankLogin('sample@example.test', 'MixedCase!');
});
afterEach(async () => {
  await rankLogout();
  global.fetch = beforeFetch;
  jest.clearAllMocks();
});
test('credentials stay on the identity endpoint, the Rank snapshot spans all pages', async () => {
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
  const { billsCursor } = await loadFleet();
  const rows = await loadRankBills({ billsCursor });
  expect(rows.map(row => row.billId)).toEqual(['a', 'b']);
  const calls = global.fetch.mock.calls;
  expect(calls[0][0]).toContain('identitytoolkit.googleapis.com/');
  expect(JSON.parse(calls[0][1].body).password).toBe('MixedCase!');
  expect(JSON.parse(calls[2][1].body).cursor).toBe('same-time');
  expect(JSON.parse(calls[3][1].body).cursor).toBe('page2');
  for (const [url, req] of calls.slice(1)) {
    expect(url).toMatch(
      /^https:\/\/rank-fleet-api-[^.]+\.asia-south1\.run\.app\/(bills|list)$/,
    );
    expect(req.headers.Authorization).toBe('Bearer rank-session');
    expect(req.body).not.toContain('MixedCase!');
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
  expect(await rankSession()).toBeNull();
});
test('sign out while reading invalidates even a successful response', async () => {
  global.fetch.mockImplementationOnce(async () => {
    await rankLogout();
    return reply({ rows: [], nextCursor: null, billsCursor: 'one' });
  });
  await expect(loadFleet()).rejects.toThrow('Sign in');
});
test('a rejected bill page cannot be mistaken for a partial total', async () => {
  global.fetch
    .mockResolvedValueOnce(reply({ rows: [{ billId: 'a' }], nextCursor: 'n' }))
    .mockResolvedValueOnce(reply({}, 403));
  await expect(loadRankBills({ billsCursor: 'start' })).rejects.toThrow(
    'owner',
  );
});
