import {
  choices,
  billBalances,
  dateKey,
  filtered,
  monthsOf,
  prepareFleet,
  prepareRows,
  rupees,
  totalRows,
} from '../src/screens/Fleet/ledger';

const headers = {
  billsCursor: 'snapshot',
  active: { count: 3, amountPaise: 1000 },
  paid: { count: 2, amountPaise: 2200 },
};
const row = {
  billId: 'b1',
  billNumber: 'B_1',
  dispatchDate: '2026-10-10',
  vehicleNo: 'KA 01',
  driverName: 'SAM',
  partyKey: 'p1',
  partyName: 'ORION',
  note: 'multiline\nwork note',
  kind: 'repair',
  amountPaise: 102,
};
const fleet = prepareFleet({
  ...headers,
  rows: [
    row,
    { ...row, kind: 'advance', amountPaise: 95 },
    {
      ...row,
      billId: 'b2',
      kind: 'deduction',
      amountPaise: 8,
      dispatchDate: '2026-11-01',
      vehicleNo: 'KA01',
      partyKey: 'p2',
    },
    {
      ...row,
      billId: 'b3',
      kind: 'payment',
      amountPaise: 3,
      dispatchDate: '01-12-2026',
      driverName: 'SAM R',
    },
    {
      ...row,
      billId: 'b4',
      kind: 'repair',
      amountPaise: 103,
      dispatchDate: '',
      driverName: 'sam',
    },
  ],
});

test('costs use integer paise with exact driver and vehicle sign conventions', () => {
  expect(totalRows(fleet.rows)).toEqual({
    repair: 205,
    driver: 90,
    gross: 98,
    advance: 95,
    payment: 3,
    deduction: 8,
    billed: 0,
    net: 295,
  });
  expect(totalRows(fleet.repairs).net).toBe(205);
  expect(totalRows(filtered(fleet.drivers, { month: '2026-11' })).net).toBe(-8);
  expect([
    rupees(-8),
    rupees(1),
    rupees(1000),
    rupees(123456789),
    rupees(0),
  ]).toEqual(['−₹0.08', '₹0.01', '₹10.00', '₹12,34,567.89', '₹0.00']);
});

test('month filters and exact vehicle, driver and party keys never use fuzzy matches', () => {
  expect(monthsOf(fleet.rows).map(o => o.value)).toEqual([
    '2026-12',
    '2026-11',
    '2026-10',
    'unknown',
  ]);
  expect(dateKey('2026-02-29')).toBe('');
  expect(dateKey('29/02/2024')).toBe('2024-02-29');
  for (const [field, name, count] of [
    ['driverName', 'SAM', 3],
    ['vehicleNo', 'KA 01', 4],
    ['partyKey', 'ORION · p1', 4],
  ]) {
    const selected = choices(fleet.rows, field).find(
      option => option.label === name,
    );
    expect(
      filtered(fleet.rows, { facets: { [field]: selected.value } }),
    ).toHaveLength(count);
  }
  expect(
    filtered(fleet.rows, { query: 'MULTILINE work', month: '2026-10' }),
  ).toHaveLength(2);
  expect(fleet.rows.find(item => item.row === row).row.note).toBe(
    'multiline\nwork note',
  );
});

test('billed gross uses active and paid bill totals, independent of status balances', () => {
  const bills = prepareRows(
    [
      {
        billId: 'b1',
        status: 'active',
        totalPaise: 9000,
        remainingPaise: 8100,
      },
      { billId: 'b2', status: 'paid', totalPaise: 3000, remainingPaise: 0 },
      { billId: 'b3', status: 'cancelled', totalPaise: 1200 },
    ],
    true,
  );
  expect(bills).toHaveLength(2);
  expect(totalRows(bills).billed).toBe(12000);
  expect(fleet.active).toBeUndefined();
  expect(billBalances(bills)).toEqual({
    activeCount: 1,
    paidCount: 1,
    remaining: 8100,
    paidFace: 3000,
  });
});

test('inconsistent data never yields partial or fabricated totals', () => {
  expect(() => prepareRows([row, row])).toThrow();
  expect(() => prepareRows([{ ...row, kind: 'unknown' }])).toThrow();
  for (const n of [
    null,
    -2,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    0.1,
    '100',
  ]) {
    expect(() => prepareRows([{ ...row, amountPaise: n }])).toThrow();
    expect(() =>
      prepareRows([{ billId: 'b1', status: 'active', totalPaise: n }], true),
    ).toThrow();
  }
  expect(() =>
    totalRows(
      prepareRows([
        { ...row, amountPaise: Number.MAX_SAFE_INTEGER },
        { ...row, billId: 'b2' },
      ]),
    ),
  ).toThrow();
  expect(() =>
    prepareFleet({ rows: [], ...headers, billsCursor: null }),
  ).toThrow();
  expect(() =>
    prepareRows(
      [{ billId: 'b1', status: 'paid', totalPaise: 100, remainingPaise: 1 }],
      true,
    ),
  ).toThrow();
});
