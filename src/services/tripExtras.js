import {
  collection,
  doc,
  getFirestore,
  getDocFromServer,
  serverTimestamp,
  onSnapshot,
} from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import { assertWritableWorkspace } from './workspace';
import { parseTripDate } from '../utils/tripData';

export const slots = ['repair', 'driver'];
const types = ['advance', 'payment', 'deduction'];
export const mediaKeys = ['photo', 'audio'];
const chunkSize = 700000;

export function localDay(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}
export function amountPaise(value) {
  const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? '').trim());
  if (!parts) return null;
  const paise =
    Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(paise) && paise > 0 && paise <= 99999999999
    ? paise
    : null;
}
export function hasValue(line) {
  return !!(
    line &&
    (String(line.amount ?? '').trim() ||
      line.note?.trim() ||
      line.media?.photo ||
      line.media?.audio)
  );
}
export function validateExtras(extras, allowed) {
  let total = 0;
  for (const slot of slots) {
    const line = extras?.[slot];
    if (!hasValue(line)) continue;
    if (!allowed)
      return 'Only an administrator in their own workspace can save these extra entries.';
    const label = slot === 'repair' ? 'repair' : 'driver';
    if (!amountPaise(line.amount))
      return (
        'Enter a positive ' + label + ' amount with up to two decimal places.'
      );
    if (
      !parseTripDate(line.entryDate) ||
      !/^\d{4}-\d\d-\d\d$/.test(line.entryDate)
    )
      return 'Check the ' + label + ' date.';
    if (slot === 'repair' ? line.kind !== 'repair' : !types.includes(line.kind))
      return 'Check the entry type.';
    if ((line.note || '').toUpperCase().length > 1500)
      return 'Shorten the ' + label + ' note to 1,500 characters.';
    for (const key of mediaKeys) {
      const file = line.media?.[key];
      if (!file) continue;
      const length = file.data?.length ?? file.chars;
      if (
        !Number.isInteger(length) ||
        !length ||
        length % 4 ||
        length > chunkSize * 10 ||
        !(
          key === 'photo' ? ['image/jpeg', 'image/png'] : ['audio/mp4']
        ).includes(file.mime)
      )
        return 'Reattach the ' + key + '.';
      total += length;
    }
  }
  if (total > 8400000)
    return 'Attachments must total 6 MB or less per trip. Use smaller photos or shorter recordings.';
  return '';
}
function refs(owner, media = false) {
  if (!owner || getAuth().currentUser?.uid !== owner)
    throw new Error('Reopen your own workspace.');
  assertWritableWorkspace(owner);
  return collection(
    getFirestore(),
    'workspaces',
    owner,
    media ? 'tripExtraMedia' : 'tripExtras',
  );
}

// No extra is placed on the trip, its per-route documents or the PDF payload.
// The trip and every new line and attachment are committed together.
export function extraWrites(owner, tripId, trip, extras) {
  if (!extras) return [];
  const message = validateExtras(extras, true);
  if (message) throw new Error(message);
  const result = [];
  for (const slot of slots) {
    const line = extras[slot];
    if (!hasValue(line)) continue;
    const id = tripId + '_' + slot;
    const record = {
      tripId,
      vehicleNo: trip.vehicleNo,
      driverName: trip.driverName,
      dispatchDate: trip.date,
      kind: line.kind,
      entryDate: line.entryDate,
      amountPaise: amountPaise(line.amount),
      note: (line.note || '').trim().toUpperCase(),
      photo: null,
      audio: null,
    };
    const chunks = [];
    for (const media of mediaKeys) {
      const file = line.media?.[media];
      if (!file) continue;
      if (!file.data) throw new Error('Reattach the ' + media + '.');
      const count = Math.ceil(file.data.length / chunkSize);
      record[media] = { count, mime: file.mime };
      for (let index = 0; index < count; index++) {
        const chunkId = id + '_' + media + '_' + index;
        chunks.push([
          doc(refs(owner, true), chunkId),
          {
            entryId: id,
            index,
            media,
            data: file.data.slice(index * chunkSize, (index + 1) * chunkSize),
          },
        ]);
      }
    }
    result.push({ ref: doc(refs(owner), id), record, chunks });
  }
  return result;
}
export function commitExtras(tx, writes) {
  for (const { ref, record, chunks } of writes) {
    tx.set(ref, { ...record, createdAt: serverTimestamp() });
    for (const [target, chunk] of chunks) tx.set(target, chunk);
  }
}
export async function checkExtras(tx, writes, replay) {
  for (const { ref, record, chunks } of writes) {
    const prior = await tx.get(ref);
    if (!replay && !prior.exists()) continue;
    const data = prior.data();
    const same =
      !!data &&
      Object.keys(record).every(key =>
        mediaKeys.includes(key)
          ? data[key]?.mime === record[key]?.mime &&
            data[key]?.count === record[key]?.count
          : data[key] === record[key],
      );
    if (!replay || !same)
      throw new Error(
        'This trip was already saved. Review its extra entries before continuing.',
      );
    for (const [target, chunk] of chunks) {
      if ((await tx.get(target)).data()?.data !== chunk.data)
        throw new Error('This attachment differs from the saved trip.');
    }
  }
}
export async function savedExtras(owner, tripId) {
  const base = refs(owner);
  const rows = await Promise.all(
    slots.map(slot => getDocFromServer(doc(base, tripId + '_' + slot))),
  );
  refs(owner);
  return { repair: rows[0].data(), driver: rows[1].data() };
}
export function observeExtras(owner, receive, failed) {
  return onSnapshot(
    refs(owner),
    { includeMetadataChanges: true },
    snap => {
      if (snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) return;
      receive(
        snap.docs.map(item => {
          const data = item.data();
          return {
            ...data,
            entryId: item.id,
            owner,
            billId: 'trip:' + item.id,
            billNumber: 'TRIP ' + data.tripId.slice(-6).toUpperCase(),
          };
        }),
      );
    },
    failed,
  );
}
export async function readExtraMedia(row, media) {
  const ref = refs(row.owner, true);
  const file = row[media];
  if (
    !mediaKeys.includes(media) ||
    !Number.isInteger(file?.count) ||
    file.count < 1 ||
    file.count > 10
  )
    throw new Error('Attachment missing.');
  const blocks = await Promise.all(
    Array.from({ length: file.count }, async (_, i) => {
      const snap = await getDocFromServer(
        doc(ref, row.entryId + '_' + media + '_' + i),
      );
      const chunk = snap.data();
      if (
        !chunk ||
        chunk.index !== i ||
        chunk.entryId !== row.entryId ||
        chunk.media !== media ||
        !chunk.data
      )
        throw new Error('Incomplete attachment.');
      return chunk.data;
    }),
  );
  refs(row.owner, true);
  return { data: blocks.join(''), mime: file.mime };
}
