import FS from 'react-native-fs';
import { slots, mediaKeys } from './tripExtras';

// Keep large receipts out of Android's small AsyncStorage rows. A separate
// immutable file per attachment also avoids encoding photos on every keypress.
const tracked = new WeakMap();
// Android's file writer treats percent escapes as URI sequences, while
// mkdir takes a literal path. Use the same safe, reversible key for both.
const folder = scope =>
  FS.DocumentDirectoryPath +
  '/trip-extra-' +
  encodeURIComponent(scope).replace(/_/g, '_5F').replace(/%/g, '_');
let serial = 0;
async function transform(data, convert) {
  const trips = await Promise.all(
    data.trips.map(async trip => {
      if (!trip.extras) return trip;
      const extras = { ...trip.extras };
      for (const slot of slots) {
        const line = extras[slot];
        if (!line?.media) continue;
        const media = { ...line.media };
        for (const key of mediaKeys)
          if (media[key]) media[key] = await convert(media[key]);
        extras[slot] = { ...line, media };
      }
      return { ...trip, extras };
    }),
  );
  return { ...data, trips };
}
export async function storeMedia(data, scope) {
  return transform(data, async file => {
    if (!file.data) return file;
    if (tracked.has(file)) return tracked.get(file);
    const dir = folder(scope);
    const name =
      Date.now() +
      '-' +
      ++serial +
      '-' +
      Math.floor(Math.random() * 1000000000);
    await FS.mkdir(dir);
    await FS.writeFile(dir + '/' + name, file.data, 'base64');
    const ref = { name, mime: file.mime, chars: file.data.length };
    tracked.set(file, ref);
    return ref;
  });
}
export async function restoreMedia(data, scope) {
  return transform(data, async file => {
    if (!/^\d+-\d+-\d+$/.test(file.name)) return file;
    try {
      const contents = await FS.readFile(
        folder(scope) + '/' + file.name,
        'base64',
      );
      if (contents.length !== file.chars) return file;
      const restored = { data: contents, mime: file.mime };
      tracked.set(restored, file);
      return restored;
    } catch {
      return file;
    }
  });
}
export async function clearMedia(scope) {
  const dir = folder(scope);
  if (await FS.exists(dir)) await FS.unlink(dir);
}
