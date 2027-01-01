import { searchKey } from './loadRecords';

const ROUTE_FIELDS = [
  'tripId',
  'date',
  'vehicleNo',
  'driverName',
  'from',
  'to',
  'partyId',
];
const timestampValue = value =>
  value?.toMillis?.() ??
  (typeof value?.seconds === 'number'
    ? value.seconds * 1000 + (value.nanoseconds || 0) / 1000000
    : value ?? null);

// Pair IDs contain a route's array index. A remote edit can reuse the same ID
// for a different route, so verify identity before using fresh financial data.
export function selectedExportRows(freshRows, selectedRows, options = {}) {
  const freshById = new Map(freshRows.map(row => [row.id, row]));
  return selectedRows.map(selected => {
    const fresh = freshById.get(selected.id);
    const changed =
      !fresh ||
      ROUTE_FIELDS.some(
        field => String(fresh[field] ?? '') !== String(selected[field] ?? ''),
      ) ||
      timestampValue(fresh.dateTimestamp) !==
        timestampValue(selected.dateTimestamp) ||
      (options.sortField === 'createdAt' &&
        timestampValue(fresh.createdAt) !==
          timestampValue(selected.createdAt)) ||
      (options.search?.trim() &&
        !fresh.searchTokens?.includes(searchKey(options.search)));
    if (changed)
      throw new Error(
        'Some selected entries have changed or been archived. Refresh the table and select them again.',
      );
    return fresh;
  });
}
