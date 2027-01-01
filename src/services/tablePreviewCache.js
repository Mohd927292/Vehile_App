// Saved rows are display-only. Firestore cursors and mutation/export answers
// must never be reconstructed from storage.
const DISK_KEY = 'triptrack:table-previews:v1';
const MAX_AGE = 24 * 60 * 60 * 1000;
const MAX_PREVIEW_CHARACTERS = 128000;
const DISPLAY_FIELDS = [
  'id',
  'tripId',
  'date',
  'vehicleNo',
  'driverName',
  'from',
  'to',
  'amount',
  'amountIsShared',
  'tripAmount',
  'partyId',
];

export function tableQueryKey(actor, workspaceId, options) {
  if (!actor || !workspaceId)
    throw new Error('A signed-in workspace is required.');
  return JSON.stringify([
    actor,
    workspaceId,
    options.vehicleNo || '',
    options.partyId || '',
    options.month || '',
    options.direction,
    options.sortField,
    options.search || '',
    options.fromDate?.getTime() || null,
    options.toDate?.getTime() || null,
  ]);
}

export function createTablePreviewCache({
  now = Date.now,
  maxEntries = 12,
} = {}) {
  const entries = new Map();
  let storage,
    hydration,
    revision = 0,
    writing = Promise.resolve();
  const valid = item =>
    Array.isArray(item?.rows) &&
    item.rows.length <= 40 &&
    item.rows.every(row => typeof row?.id === 'string') &&
    Number.isFinite(item.time) &&
    now() >= item.time &&
    now() - item.time < MAX_AGE;
  const trim = () => {
    while (entries.size > maxEntries)
      entries.delete(entries.keys().next().value);
  };
  const save = () => {
    if (!storage) return;
    writing = writing
      .catch(() => {})
      .then(() => storage.setItem(DISK_KEY, JSON.stringify([...entries])))
      .catch(() => {});
  };
  return {
    configureStorage(value) {
      storage = value;
    },
    getRevision() {
      return revision;
    },
    async read(key) {
      if (storage && !hydration) {
        const token = revision;
        hydration = storage
          .getItem(DISK_KEY)
          .then(raw => {
            if (token !== revision) return;
            const items = JSON.parse(raw || '[]');
            if (!Array.isArray(items)) return;
            for (const record of items) {
              if (!Array.isArray(record)) continue;
              const [savedKey, item] = record;
              if (
                typeof savedKey === 'string' &&
                valid(item) &&
                !entries.has(savedKey)
              )
                entries.set(savedKey, {
                  time: item.time,
                  rows: item.rows.slice(0, 40),
                });
            }
            trim();
          })
          .catch(() => {});
      }
      await hydration;
      const item = entries.get(key);
      return valid(item) ? item : null;
    },
    write(key, rows, expectedRevision = revision) {
      if (expectedRevision !== revision) return;
      const preview = rows
        .slice(0, 40)
        .map(row =>
          Object.fromEntries(
            DISPLAY_FIELDS.filter(field => row[field] !== undefined).map(
              field => [field, row[field]],
            ),
          ),
        );
      // Very large free-text routes remain complete on the server/list. Skip
      // their preview instead of truncating text or filling device storage.
      if (JSON.stringify(preview).length > MAX_PREVIEW_CHARACTERS) return;
      entries.delete(key);
      entries.set(key, { time: now(), rows: preview });
      trim();
      save();
    },
    forget(key) {
      // Invalidate a pending hydration too, so it cannot restore a denied key.
      revision++;
      entries.delete(key);
      save();
    },
    invalidate() {
      revision++;
      entries.clear();
      save();
    },
    // Useful to ensure a completed write before app shutdown and in tests.
    flush() {
      return writing;
    },
  };
}

export const tablePreviewCache = createTablePreviewCache();
