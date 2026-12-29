// A restore can leave the previous edit stamp intact. Compare *both* at
// Firestore precision so two changes in the same millisecond stay distinct.
function stamp(value) {
  if (value == null) return null;
  if (typeof value.seconds === 'number')
    return [value.seconds, value.nanoseconds || 0];
  return String(value);
}

export function tripRevision(data) {
  return JSON.stringify(
    [data.createdAt, data.updatedAt, data.restoredAt, data.deletedAt].map(
      stamp,
    ),
  );
}

export function checkRevision(data, expected) {
  if (expected !== undefined && tripRevision(data) !== expected)
    throw new Error(
      'This entry changed on another device. Reopen it and review the latest version before continuing.',
    );
}
