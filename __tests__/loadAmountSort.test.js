import { tripService } from '../src/config/firebase';
import { loadRecords } from '../src/utils/loadRecords';
import { reportAmountValue } from '../src/utils/tripReport';
import { orderBy, getDocsFromServer } from '@react-native-firebase/firestore';
import indexes from '../firestore.indexes.json';

jest.mock('@react-native-firebase/app', () => ({ getApps: () => [{}] }));
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'alice' } }),
}));
jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: () => ({}),
  collection: (_db, ...parts) => parts.join('/'),
  query: (...constraints) => constraints,
  where: (...args) => args,
  orderBy: jest.fn((...args) => args),
  limit: value => value,
  startAfter: value => value,
  Timestamp: { fromDate: value => value },
  getDocsFromServer: jest.fn().mockResolvedValue({ docs: [] }),
}));
beforeEach(() => {
  jest.clearAllMocks();
});

test.each(['asc', 'desc'])(
  'amount %s queries the displayed trip total, including party/vehicle searches',
  async direction => {
    await tripService.getLoadPage({
      sortField: 'amount',
      direction,
      workspaceId: 'alice',
      partyId: 'party-a',
      search: 'warehouse',
    });
    expect(orderBy).toHaveBeenLastCalledWith('tripAmount', direction);
    await tripService.getLoadPage({
      sortField: 'amount',
      direction,
      workspaceId: 'alice',
      vehicleNo: 'AB12',
    });
    expect(orderBy).toHaveBeenLastCalledWith('tripAmount', direction);
    expect(getDocsFromServer).toHaveBeenCalledTimes(2);
  },
);

test('a date range retains date ordering instead of silently applying an incompatible amount cursor', async () => {
  await tripService.getLoadPage({
    sortField: 'amount',
    fromDate: new Date(2026, 10, 1),
    workspaceId: 'alice',
  });
  expect(orderBy).toHaveBeenLastCalledWith('dateTimestamp', 'desc');
});

test('all current pair records store the amount sort field with the same value as the table', () => {
  const one = [{ from: 'Depot', to: 'Party A', partyId: 'a' }];
  const two = [...one, { from: 'Warehouse', to: 'Party B', partyId: 'b' }];
  for (const locations of [one, two]) {
    for (const amount of [1250, 0, null, undefined]) {
      const rows = loadRecords('trip', {
        vehicleNo: 'AB12',
        locations,
        amount,
      });
      for (const row of rows) {
        expect(Object.hasOwn(row, 'tripAmount')).toBe(true);
        expect(row.tripAmount).toBe(reportAmountValue(row));
      }
    }
  }
});

test('every existing amount index has an equivalent tripAmount index without removing the old one', () => {
  const originals = indexes.indexes.filter(
    index =>
      index.collectionGroup === 'loads' &&
      index.fields.some(field => field.fieldPath === 'amount'),
  );
  expect(originals).toHaveLength(10);
  for (const original of originals) {
    const replacement = {
      ...original,
      fields: original.fields.map(field => ({
        ...field,
        fieldPath:
          field.fieldPath === 'amount' ? 'tripAmount' : field.fieldPath,
      })),
    };
    expect(indexes.indexes).toContainEqual(replacement);
  }
});
