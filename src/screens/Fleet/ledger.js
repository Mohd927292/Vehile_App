// Keep the exact identities, document values and amounts returned by Rank.
// Only the text search folds case. The facets never compare normalized names.
const kinds = new Set(['repair', 'advance', 'payment', 'deduction']);
const billStatuses = new Set(['active', 'paid']);

function amount(value, allowNegative = false) {
  if (!Number.isSafeInteger(value) || (!allowNegative && value < 0)) {
    throw new Error(
      'Rank amount unavailable. Totals hidden to avoid an incorrect balance.',
    );
  }
  return value;
}

export function rupees(value) {
  const digits = String(Math.abs(amount(value, true))).padStart(3, '0');
  const whole = digits.slice(0, -2);
  const prefix = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (
    (value < 0 ? '−' : '') +
    '₹' +
    (prefix ? prefix + ',' : '') +
    whole.slice(-3) +
    '.' +
    digits.slice(-2)
  );
}

export function dateKey(date) {
  const raw = String(date || '');
  const legacy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(raw);
  const iso = legacy ? [legacy[3], legacy[2], legacy[1]].join('-') : raw;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const time = Date.parse(iso + 'T00:00:00Z');
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === iso
    ? iso
    : '';
}

export const monthLabel = month => {
  if (!month) return 'All months';
  if (month === 'unknown') return 'No valid date';
  const names = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  return names[Number(month.slice(-2)) - 1] + ' ' + month.slice(0, 4);
};

const searchable = text =>
  String(text || '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

export function prepareRows(rows, bills = false) {
  const result = [];
  const seen = new Set();
  for (const row of rows) {
    if (bills && !billStatuses.has(row.status)) continue;
    const id = bills ? row.billId : JSON.stringify([row.billId, row.kind]);
    if (!row.billId || seen.has(id) || (!bills && !kinds.has(row.kind))) {
      throw new Error(
        'Rank entries are inconsistent. Refresh before reviewing totals.',
      );
    }
    seen.add(id);
    const date = dateKey(row.dispatchDate);
    const paise = amount(bills ? row.totalPaise : row.amountPaise);
    if (
      bills &&
      (amount(row.remainingPaise) > paise ||
        (row.status === 'paid' && row.remainingPaise !== 0))
    ) {
      throw new Error(
        'Review the outstanding amounts in Rank before comparing bills.',
      );
    }
    const text = searchable(
      [
        row.billNumber,
        row.dispatchDate,
        row.partyName,
        row.vehicleNo,
        row.driverName,
        row.from,
        row.to,
        bills ? row.status : row.kind,
        bills ? '' : row.note,
        rupees(paise).replace(/,/g, ''),
      ].join(' '),
    );
    result.push({
      id,
      date,
      month: date.slice(0, 7) || 'unknown',
      paise,
      text,
      row,
      category: bills ? 'billed' : row.kind,
    });
  }
  return result.sort((a, b) =>
    a.date === b.date ? 0 : a.date < b.date ? 1 : -1,
  );
}

export function prepareFleet({ rows, billsCursor }) {
  if (typeof billsCursor !== 'string' || !billsCursor) {
    throw new Error('The Rank snapshot is unavailable. Refresh to retry.');
  }
  const entries = prepareRows(rows);
  return {
    rows: entries,
    billsCursor,
    repairs: entries.filter(item => item.row.kind === 'repair'),
    drivers: entries.filter(item => item.row.kind !== 'repair'),
  };
}

export function billBalances(rows) {
  const data = { activeCount: 0, paidCount: 0, remaining: 0, paidFace: 0 };
  for (const { row, paise } of rows) {
    if (row.status === 'active') {
      data.activeCount++;
      data.remaining = amount(data.remaining + row.remainingPaise);
    } else {
      data.paidCount++;
      data.paidFace = amount(data.paidFace + paise);
    }
  }
  return data;
}

export function totalRows(rows) {
  const sums = { repair: 0, advance: 0, payment: 0, deduction: 0, billed: 0 };
  for (const { category: key, paise } of rows) {
    sums[key] = amount(sums[key] + paise);
  }
  const gross = amount(sums.advance + sums.payment);
  const driver = gross - sums.deduction;
  // Verify gross before any subtraction so every filtered subset also fits.
  const net = amount(sums.repair + gross) - sums.deduction;
  return { ...sums, driver, gross, net };
}

export function monthsOf(...sources) {
  const months = new Set();
  for (const rows of sources) for (const item of rows) months.add(item.month);
  const unknown = months.delete('unknown');
  const options = Array.from(months).sort().reverse();
  if (unknown) options.push('unknown');
  return options.map(value => ({ value, label: monthLabel(value) }));
}

function identity(row, field) {
  const key = row[field];
  return key
    ? JSON.stringify([field, key])
    : JSON.stringify([field, null, row.billId]);
}

// TripTrack's party is a destination. It has no Rank party key. Apply only
// literal destination and vehicle values and keep this lookup on the device.
export function tripBillFilters(params) {
  const facets = {};
  if (params?.page !== 'bills') return { facets, month: '' };
  const { vehicleNo, destination, month } = params;
  if (typeof vehicleNo === 'string' && vehicleNo)
    facets.vehicleNo = identity({ vehicleNo }, 'vehicleNo');
  if (typeof destination === 'string' && destination)
    facets.to = identity({ to: destination }, 'to');
  return {
    facets,
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : '',
  };
}

export function choices(rows, field) {
  const values = new Map();
  for (const { row } of rows) {
    if ((field === 'driverName' || field === 'to') && !row[field]) continue;
    const value = identity(row, field);
    if (values.has(value)) continue;
    const label =
      field === 'partyKey'
        ? [row.partyName, row.partyKey].filter(Boolean).join(' · ')
        : row[field];
    values.set(
      value,
      row[field]
        ? label
        : (label || 'Unknown') + ' · ' + (row.billNumber || row.billId),
    );
  }
  return Array.from(values, ([value, label]) => ({ value, label })).sort(
    (a, b) => a.label.localeCompare(b.label),
  );
}

export function filtered(rows, { month, query, facets = {} }) {
  const filter = Object.entries(facets).filter(([, value]) => value);
  const needle = searchable(query).replace(/(\d),(?=\d)/g, '$1');
  if (!month && !filter.length && !needle) return rows;
  return rows.filter(
    item =>
      (!month || month === item.month) &&
      (!needle || item.text.includes(needle)) &&
      filter.every(([field, value]) => identity(item.row, field) === value),
  );
}
