// Only user-visible business text is normalized. Identifiers, authentication
// addresses, Firestore timestamps and lowercase query keys retain their types.
export const uppercaseText = value => String(value ?? '').toUpperCase();

const BUSINESS_TEXT_FIELDS = [
  'vehicleNo',
  'driverName',
  'from',
  'to',
  'msName',
  'address',
  'address1',
  'address2',
  'gstin',
  'phone',
  'phoneNo',
  'email',
  'notes',
  'description',
];

export function uppercaseBusinessRecord(record) {
  if (!record || typeof record !== 'object') return record;
  const normalized = { ...record };
  for (const field of BUSINESS_TEXT_FIELDS) {
    if (typeof record[field] === 'string')
      normalized[field] = uppercaseText(record[field]);
  }
  if (Array.isArray(record.locations))
    normalized.locations = record.locations.map(uppercaseBusinessRecord);
  return normalized;
}

// The same normalization supports drafts without changing local IDs or Date.
export const uppercaseTripData = uppercaseBusinessRecord;
