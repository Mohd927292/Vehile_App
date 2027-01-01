import {
  amountPaise,
  validateExtras,
  localDay,
  extraWrites,
} from '../src/services/tripExtras';
import {
  clearMedia,
  storeMedia,
  restoreMedia,
} from '../src/services/extraDraft';
import FS from 'react-native-fs';
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'admin' } }),
}));
jest.mock('@react-native-firebase/firestore', () => ({
  doc: (parent, id) => parent + '/' + id,
  collection: (_db, ...parts) => parts.join('/'),
  getFirestore: () => ({}),
}));
jest.mock('../src/services/workspace', () => ({
  assertWritableWorkspace: jest.fn(),
}));
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/private',
  mkdir: jest.fn(),
  writeFile: jest.fn(),
  readFile: jest.fn(),
  exists: jest.fn(),
  unlink: jest.fn(),
}));
const repair = {
  kind: 'repair',
  entryDate: '2026-12-31',
  amount: '100.15',
  note: 'tyre',
};
const driver = {
  kind: 'payment',
  entryDate: '2027-01-01',
  amount: '234.5',
  note: 'paid',
};
const trip = {
  vehicleNo: 'KA 12',
  driverName: 'ARUN',
  date: '01-01-2027',
  amount: 999,
};
test('separate extras keep exact dates and paise even with multiple pairs', () => {
  const writes = extraWrites(
    'admin',
    'id',
    { ...trip, locations: [{}, {}] },
    { repair, driver },
  );
  expect(writes).toHaveLength(2);
  expect(writes[0].ref).toBe('workspaces/admin/tripExtras/id_repair');
  expect(writes[1].ref).toBe('workspaces/admin/tripExtras/id_driver');
  expect(writes[0].record).toMatchObject({
    note: 'TYRE',
    entryDate: '2026-12-31',
    amountPaise: 10015,
  });
  expect(writes[1].record).toMatchObject({
    note: 'PAID',
    entryDate: '2027-01-01',
    amountPaise: 23450,
  });
  expect(writes[0].record.amount).toBeUndefined();
  expect(localDay(new Date(2027, 0, 1, 0, 1))).toBe('2027-01-01');
  expect(trip.amount).toBe(999);
});
test('invalid amounts cannot be silently rounded or interpreted as an empty field', () => {
  for (const value of [
    '12.345',
    '1e4',
    '-1',
    '0',
    '0.00',
    '1,5',
    '1000000000',
    'Infinity',
  ])
    expect(amountPaise(value)).toBeNull();
  expect(amountPaise('0.01')).toBe(1);
  expect(validateExtras({ repair: { ...repair, amount: '' } }, true)).toMatch(
    /positive/,
  );
  expect(
    validateExtras({ driver: { ...driver, entryDate: '2026-02-29' } }, true),
  ).toMatch(/date/);
  expect(
    extraWrites('admin', 'id', trip, { driver: { amount: '', note: '' } }),
  ).toEqual([]);
});
test('demoted and switched accounts cannot submit hidden lines', () => {
  expect(validateExtras({ driver }, false)).toMatch(/administrator/);
  expect(() => extraWrites('other', 'id', trip, { repair })).toThrow(
    /workspace/,
  );
});
test('receipt and voice draft survives restart without Android escaping or inline bytes', async () => {
  const photo = { data: 'YWFh', mime: 'image/png' },
    audio = { data: 'Yg==', mime: 'audio/mp4' };
  const data = {
    trips: [{ extras: { repair: { ...repair, media: { photo, audio } } } }],
  };
  const files = new Map();
  FS.writeFile.mockImplementation((name, bytes) =>
    files.set(decodeURIComponent(name), bytes),
  );
  FS.readFile.mockImplementation(name => files.get(decodeURIComponent(name)));
  const scope = 'alice_a:alice_a';
  const saved = await storeMedia(data, scope);
  expect(JSON.stringify(saved)).not.toContain(photo.data);
  const dir = FS.mkdir.mock.calls[0][0];
  expect(dir).not.toContain('%');
  expect(
    Array.from(files.keys()).every(path => path.startsWith(dir + '/')),
  ).toBe(true);
  const restored = await restoreMedia(JSON.parse(JSON.stringify(saved)), scope);
  expect(restored).toEqual(data);
  expect(await storeMedia(restored, scope)).toEqual(saved);
  expect(FS.writeFile).toHaveBeenCalledTimes(2);
  FS.exists.mockResolvedValueOnce(true);
  await clearMedia(scope);
  expect(FS.unlink).toHaveBeenCalledWith(dir);
});
