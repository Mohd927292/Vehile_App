import { selectedExportRows } from '../src/utils/selectedExportRows';

const original = {
  id: 'trip__0',
  tripId: 'trip',
  partyId: 'party-a',
  date: '01/11/2026',
  dateTimestamp: { toMillis: () => 1000 },
  createdAt: { toMillis: () => 1000 },
  vehicleNo: 'AB12',
  driverName: 'Driver',
  from: 'Warehouse',
  to: 'Party A',
  amount: 500,
  searchTokens: ['party a', 'warehouse'],
};

test.each([
  ['tripId', 'other-trip'],
  ['partyId', 'party-b'],
  ['date', '02/11/2026'],
  ['vehicleNo', 'CD34'],
  ['driverName', 'Different driver'],
  ['from', 'New origin'],
  ['to', 'Party B'],
  ['dateTimestamp', { toMillis: () => 2000 }],
])('rejects reused row IDs after a remote change to %s', (field, value) => {
  expect(() =>
    selectedExportRows([{ ...original, [field]: value }], [original]),
  ).toThrow('Refresh the table and select them again');
});

test('uses current amounts while retaining the exact selected order', () => {
  const second = { ...original, id: 'trip__1', to: 'Second route' };
  const changedAmount = {
    ...original,
    amount: null,
    amountIsShared: true,
    tripAmount: 900,
  };
  expect(
    selectedExportRows([second, changedAmount], [original, second]),
  ).toEqual([changedAmount, second]);
});

test('rejects archived rows and entries that no longer match active search or created-date ordering', () => {
  expect(() => selectedExportRows([], [original])).toThrow('Refresh the table');
  expect(() =>
    selectedExportRows([{ ...original, searchTokens: [] }], [original], {
      search: 'warehouse',
    }),
  ).toThrow('Refresh the table');
  expect(() =>
    selectedExportRows(
      [{ ...original, createdAt: { seconds: 2 } }],
      [original],
      { sortField: 'createdAt' },
    ),
  ).toThrow('Refresh the table');
  expect(
    selectedExportRows(
      [{ ...original, dateTimestamp: { seconds: 1 } }],
      [original],
      { search: 'WAREHOUSE' },
    ),
  ).toHaveLength(1);
});
