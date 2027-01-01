import {
  choices,
  dateKey,
  filtered,
  monthsOf,
  prepareFleet,
  prepareRows,
  rupees,
  tableTotal,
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

test('costs retain the exact recorded amount and category', () => {
  expect(fleet.repairs.map(item => item.paise)).toEqual([102, 103]);
  const deductions = filtered(fleet.drivers, { month: '2026-11' });
  expect(deductions).toHaveLength(1);
  expect(deductions[0]).toMatchObject({ category: 'deduction', paise: 8 });
  expect([
    rupees(-8),
    rupees(1),
    rupees(1000),
    rupees(123456789),
    rupees(0),
  ]).toEqual(['−₹0.08', '₹0.01', '₹10.00', '₹12,34,567.89', '₹0.00']);
});

test('table totals use integer paise with signed deductions and no source mutation', () => {
  expect(tableTotal([])).toBe('₹0.00');
  expect(tableTotal(fleet.repairs)).toBe('₹2.05');
  expect(tableTotal(fleet.drivers)).toBe('₹0.90');
  expect(tableTotal(filtered(fleet.drivers, { month: '2026-11' }))).toBe(
    '−₹0.08',
  );
  expect(fleet.drivers.map(item => item.paise)).toEqual([3, 8, 95]);
});

test('large totals retain every paise even when the sum exceeds a safe Number', () => {
  const a = { paise: Number.MAX_SAFE_INTEGER, category: 'advance' };
  const b = { ...a, category: 'deduction' };
  expect(tableTotal([a, a])).toBe('₹18,01,43,98,50,94,819.82');
  expect(tableTotal([b, b])).toBe('−₹18,01,43,98,50,94,819.82');
  expect(tableTotal([a, a, { ...a, paise: 1 }, b, b])).toBe('₹0.01');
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

test('original bill and outstanding amounts stay separate and unmodified', () => {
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
  expect(tableTotal(bills)).toBe('₹120.00');
  expect(
    bills.map(({ paise, row: bill }) => [paise, bill.remainingPaise]),
  ).toEqual([
    [9000, 8100],
    [3000, 0],
  ]);
  expect(fleet.active).toBeUndefined();
});

test('repairs and driver payments filter on their own dates with dispatch fallback for old rows', () => {
  const data = prepareFleet({
    ...headers,
    rows: [
      { ...row, entryDate: '2024-02-29' },
      { ...row, kind: 'payment', entryDate: '2026-12-08' },
      { ...row, billId: 'old' },
      { ...row, billId: 'wrong', entryDate: '2026-02-29' },
    ],
  });
  expect(data.rows.map(item => item.month)).toEqual([
    '2026-12',
    '2026-10',
    '2024-02',
    'unknown',
  ]);
  expect(
    filtered(data.repairs, { month: '2024-02', query: '2024-02-29' }),
  ).toHaveLength(1);
  expect(filtered(data.drivers, { month: '2026-10' })).toHaveLength(0);
  expect(data.drivers[0].row.dispatchDate).toBe('2026-10-10');
});

test('inconsistent data never yields partial or fabricated records', () => {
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
  expect(
    prepareRows([
      { ...row, amountPaise: Number.MAX_SAFE_INTEGER },
      { ...row, billId: 'b2' },
    ]),
  ).toHaveLength(2);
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
