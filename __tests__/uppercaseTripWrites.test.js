import { tripService } from '../src/config/firebase';
import { activateWorkspace } from '../src/services/workspace';
import {
  getDocsFromServer,
  runTransaction,
} from '@react-native-firebase/firestore';

jest.mock('@react-native-firebase/app', () => ({ getApps: () => [{}] }));
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'actor' } }),
}));
jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: () => ({}),
  collection: (_db, ...parts) => parts.join('/'),
  doc: (reference, id) => ({
    path: reference + '/' + (id || 'generated'),
    id: id || 'generated',
  }),
  query: (reference, ...constraints) => ({ reference, constraints }),
  where: (...args) => args,
  limit: value => value,
  getDocsFromServer: jest.fn(),
  runTransaction: jest.fn(),
  serverTimestamp: () => 'SERVER_TIME',
}));
const root = 'workspaces/owner/';
let records, transaction;
const snapshot = reference => ({
  exists: () => records.has(reference.path),
  data: () => records.get(reference.path),
});
beforeEach(() => {
  activateWorkspace('owner');
  records = new Map([
    [
      root + 'parties/Party-MixedId',
      { to: 'Party Alpha', partyKey: 'party alpha', loadCount: 0 },
    ],
    [
      root + 'fromcustomers/Origin-MixedId',
      {
        from: 'Warehouse\nGate 2',
        fromlower: 'warehouse\ngate 2',
        loadCount: 3,
      },
    ],
    [
      root + 'drivers/Driver-MixedId',
      { driverName: 'John Doe', driverKey: 'john doe' },
    ],
  ]);
  transaction = {
    get: jest.fn(async reference => snapshot(reference)),
    set: jest.fn((reference, data, options) =>
      records.set(
        reference.path,
        options?.merge ? { ...records.get(reference.path), ...data } : data,
      ),
    ),
    update: jest.fn((reference, data) =>
      records.set(reference.path, { ...records.get(reference.path), ...data }),
    ),
    delete: jest.fn(reference => records.delete(reference.path)),
  };
  runTransaction.mockImplementation((_db, callback) => callback(transaction));
  getDocsFromServer.mockImplementation(async ({ reference, constraints }) => ({
    docs: [...records.entries()]
      .filter(
        ([path, data]) =>
          path.startsWith(reference + '/') &&
          !path.slice(reference.length + 1).includes('/') &&
          constraints
            .filter(Array.isArray)
            .every(([field, _op, value]) => data[field] === value),
      )
      .map(([path, data]) => ({ id: path.split('/').pop(), data: () => data })),
  }));
});
const trip = {
  clientId: 'Client-MixedId',
  vehicleNo: 'ka01 aa1234',
  driverName: 'John Doe',
  amount: 25,
  date: '03-11-2026',
  locations: [{ from: 'Warehouse\nGate 2', to: 'Party Alpha' }],
};

test('trip creation stores capitals, keeps exact IDs and reuses driver/origin references', async () => {
  await tripService.addTrip(trip, 'owner');
  const saved = records.get(root + 'tripEntries/Client-MixedId');
  expect(saved).toMatchObject({
    vehicleNo: 'KA01 AA1234',
    driverName: 'JOHN DOE',
    clientId: 'Client-MixedId',
    locations: [
      {
        from: 'WAREHOUSE\nGATE 2',
        to: 'PARTY ALPHA',
        partyId: 'Party-MixedId',
      },
    ],
  });
  expect(records.get(root + 'loads/Client-MixedId__0')).toMatchObject({
    driverName: 'JOHN DOE',
    from: 'WAREHOUSE\nGATE 2',
    to: 'PARTY ALPHA',
    partyId: 'Party-MixedId',
  });
  expect(records.get(root + 'fromcustomers/Origin-MixedId')).toMatchObject({
    from: 'WAREHOUSE\nGATE 2',
    fromlower: 'warehouse\ngate 2',
    loadCount: 4,
  });
  expect(records.get(root + 'drivers/Driver-MixedId')).toEqual({
    driverName: 'JOHN DOE',
    driverKey: 'john doe',
  });
  expect(
    [...records.keys()].filter(path =>
      path.startsWith(root + 'fromcustomers/'),
    ),
  ).toHaveLength(1);
  expect(
    [...records.keys()].filter(path => path.startsWith(root + 'drivers/')),
  ).toHaveLength(1);
});

test('case-only edits preserve origin counts and old references while normalizing partial writes', async () => {
  await tripService.addTrip(trip, 'owner');
  await tripService.updateTrip('Client-MixedId', {
    driverName: 'john doe',
    amount: 30,
    locations: [{ from: 'warehouse\ngate 2', to: 'party alpha' }],
  });
  expect(records.get(root + 'fromcustomers/Origin-MixedId').loadCount).toBe(4);
  expect(records.get(root + 'tripEntries/Client-MixedId')).toMatchObject({
    amount: 30,
    driverName: 'JOHN DOE',
    locations: [
      {
        from: 'WAREHOUSE\nGATE 2',
        to: 'PARTY ALPHA',
        partyId: 'Party-MixedId',
      },
    ],
  });
});

test('the PDF save path receives the committed trip even when a draft retries', async () => {
  const routes = [
    trip.locations[0],
    { from: 'Yard B', to: 'Party Beta' },
  ];
  const saved = await tripService.addTrip({ ...trip, locations: routes }, 'owner', {
    returnSavedTrip: true,
  });
  expect(saved).toBe(records.get(root + 'tripEntries/Client-MixedId'));
  expect(saved.locations.map(({ to }) => to)).toEqual(['PARTY ALPHA', 'PARTY BETA']);
  const writes = transaction.set.mock.calls.length;
  await expect(
    tripService.addTrip({ ...trip, amount: 999 }, 'owner', { returnSavedTrip: true }),
  ).resolves.toEqual(saved);
  await expect(tripService.addTrip(trip, 'owner')).resolves.toBe(trip.clientId);
  expect(transaction.set).toHaveBeenCalledTimes(writes);
});

test('archiving never overwrites an existing archive, replay never revives a deleted trip', async () => {
  await tripService.addTrip(trip, 'owner');
  const active = root + 'tripEntries/' + trip.clientId;
  const archived = root + 'archivedTrips/' + trip.clientId;
  records.set(archived, {old: true});
  await expect(tripService.deleteTrip(trip.clientId)).rejects.toThrow(/already uses/);
  expect(records.get(archived)).toEqual({old:true});
  expect(records.has(active)).toBe(true);
  records.delete(active);
  await expect(tripService.addTrip(trip, 'owner')).rejects.toThrow(/archived/);
  expect(records.has(active)).toBe(false);
});

test('archiving and restoring legacy mixed-case content normalize text without losing its party identity', async () => {
  const legacy = {
    ...trip,
    locations: [{ ...trip.locations[0], partyId: 'Party-MixedId' }],
  };
  records.set(root + 'tripEntries/Legacy-MixedId', legacy);
  records.set(root + 'parties/Party-MixedId', {
    to: 'Party Alpha',
    partyKey: 'party alpha',
    loadCount: 1,
  });
  await tripService.deleteTrip('Legacy-MixedId');
  expect(records.get(root + 'archivedTrips/Legacy-MixedId')).toMatchObject({
    driverName: 'JOHN DOE',
    locations: [
      {
        from: 'WAREHOUSE\nGATE 2',
        to: 'PARTY ALPHA',
        partyId: 'Party-MixedId',
      },
    ],
  });
  expect(records.get(root + 'fromcustomers/Origin-MixedId').loadCount).toBe(2);
  await tripService.restoreTrip('Legacy-MixedId');
  expect(records.get(root + 'tripEntries/Legacy-MixedId')).toMatchObject({
    driverName: 'JOHN DOE',
    locations: [
      {
        from: 'WAREHOUSE\nGATE 2',
        to: 'PARTY ALPHA',
        partyId: 'Party-MixedId',
      },
    ],
  });
  expect(records.get(root + 'fromcustomers/Origin-MixedId').loadCount).toBe(3);
  expect(records.has(root + 'archivedTrips/Legacy-MixedId')).toBe(false);
});
