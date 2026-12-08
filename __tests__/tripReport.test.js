import {
  excelLayout,
  excelRows,
  reportAmount,
  reportHtml,
} from '../src/utils/tripReport';
import { loadRecords } from '../src/utils/loadRecords';

const record = {
  date: '01-11-2026',
  vehicleNo: 'QA1234',
  driverName: 'Test Driver',
  from: 'Warehouse\nGate 2',
  to: 'Test Party',
};

test('PDF text starts at the left page margin and uses the supplied static fonts', () => {
  // A right-aligned folio made PDFium split a repeated route into letters on
  // some pages. Check the margin box as well as the actual visible strings.
  const rows = Array.from({ length: 26 }, () => ({
    ...record,
    from: 'DEPOT TO GATE\nDEPOT TO GATE SET',
  }));
  const html = reportHtml(rows, 'History', { regular: 'AAAA', bold: 'BBBB' });
  expect(html).toMatch(/@top-left\s*\{\s*content: "PAGE " counter\(page\)/);
  expect(html).toContain('font-family:TripReport,Arial,sans-serif');
  expect(html).toContain('base64,AAAA');
  expect(html).toContain('base64,BBBB');
  expect(html.match(/DEPOT TO GATE/g)).toHaveLength(52);
});

test('a shared vehicle amount is shown on each pair without changing stored pair amounts', () => {
  const rows = loadRecords('test', {
    ...record,
    amount: 1250,
    locations: [
      { from: record.from, to: 'Party A', partyId: 'a' },
      { from: 'Depot', to: 'Party B', partyId: 'b' },
    ],
  });
  const html = reportHtml(rows, 'Test report');
  expect(html.match(/AMOUNT: ₹ 1250/g)).toHaveLength(2);
  expect(html).not.toMatch(
    /SHARED TRIP|SHARED VEHICLE TRIP TOTAL|REFERENCE ONLY/,
  );
  expect(rows.map(row => row.amount)).toEqual([null, null]);
  expect(rows.map(reportAmount)).toEqual(['1250', '1250']);
});

test.each([undefined, null, '', ' ', '\n', NaN, Infinity, 'N/A'])(
  'missing or invalid amount %p omits the complete PDF field',
  amount => {
    const row = { ...record, amount };
    const html = reportHtml([row], 'Test report');
    expect(html).not.toContain('<div class="amount">');
    expect(html).not.toContain('AMOUNT:');
    expect(reportAmount(row)).toBe('');
  },
);

test('a shared row with no parent amount omits the field', () => {
  const html = reportHtml(
    [{ ...record, amountIsShared: true, amount: null }],
    'Test report',
  );
  expect(html).not.toContain('AMOUNT:');
});

test('zero remains visible for both ordinary and shared amounts', () => {
  const rows = [
    { ...record, amount: 0 },
    { ...record, amountIsShared: true, amount: null, tripAmount: 0 },
  ];
  expect(reportHtml(rows, 'Zero totals').match(/AMOUNT: ₹ 0/g)).toHaveLength(2);
  expect(rows.map(reportAmount)).toEqual(['0', '0']);
});

test('the spreadsheet has one numeric amount column and blank missing cells', () => {
  const rows = excelRows([
    { ...record, amountIsShared: true, tripAmount: 1250, amount: null },
    { ...record, amount: 0 },
    { ...record, amount: null },
  ]);
  expect(rows.map(row => row.AMOUNT)).toEqual([1250, 0, '']);
  expect(Object.keys(rows[0])).toEqual([
    'SL',
    'DATE',
    'VEHICLE',
    'DRIVER',
    'FROM',
    'TO',
    'AMOUNT',
  ]);
});

test('ordinary numeric strings and legacy shared amount fallback remain visible', () => {
  expect(reportAmount({ amount: '1250.50' })).toBe('1250.5');
  expect(reportAmount({ amount: 1e21 })).toBe('1E+21');
  expect(reportAmount({ amountIsShared: true, amount: 250 })).toBe('250');
});

test('large Excel exports measure all entries without argument-limit failures', () => {
  const data = Array(150000).fill({ From: 'Depot', To: 'Party', AMOUNT: 0 });
  data[data.length - 1] = {
    From: 'Gate 1\nUpper floor\nReception',
    To: 'A longer destination name',
    AMOUNT: '',
  };
  const layout = excelLayout(data);
  expect(layout.rows).toHaveLength(150001);
  expect(layout.rows[0]).toEqual({ hpt: 24 });
  expect(layout.rows[1]).toEqual({ hpt: 24 });
  expect(layout.rows[data.length]).toEqual({ hpt: 45 });
  expect(layout.columns).toEqual([{ wch: 13 }, { wch: 27 }, { wch: 12 }]);
});

test('report text is uppercase before escaping while raw records, newlines and numbers remain intact', () => {
  const row = {
    ...record,
    from: '=route\nGate 2',
    to: 'Party & Sons',
    driverName: '<driver>',
    amount: 1250,
  };
  const original = { ...row };
  const [excel] = excelRows([row]);
  expect(excel).toMatchObject({
    DATE: '01-11-2026',
    VEHICLE: 'QA1234',
    DRIVER: '<DRIVER>',
    FROM: "'=ROUTE\nGATE 2",
    TO: 'PARTY & SONS',
    AMOUNT: 1250,
  });
  const html = reportHtml([row], 'Party report & totals');
  expect(html).toContain('PARTY REPORT &amp; TOTALS');
  expect(html).toContain('TOTAL ROWS: 1');
  expect(html).toContain('&lt;DRIVER&gt;');
  expect(html).toContain('=ROUTE\nGATE 2');
  expect(html).toContain('PARTY &amp; SONS');
  expect(html).toContain('AMOUNT: ₹ 1250');
  expect(row).toEqual(original);
});
