export const releaseUrl =
  'https://rna-triptrack-vehicle.web.app/releases/android/latest.json';

export function parseRelease(value, code) {
  if (
    value?.applicationId !== 'com.rna.vehicle_details_v2' ||
    !Number.isSafeInteger(value.build) ||
    value.build < 1 ||
    value.build > 2147483647 ||
    typeof value.version !== 'string' ||
    !/^\d{1,4}(\.\d{1,4}){1,3}$/.test(value.version) ||
    !Number.isInteger(value.bytes) ||
    value.bytes <= 0 ||
    value.bytes > 150 * 1024 * 1024 ||
    typeof value.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.sha256)
  ) {
    throw new Error('Invalid TripTrack release');
  }
  const { build, version, bytes, sha256 } = value;
  return build > code ? { build, version, bytes, sha256 } : null;
}

let lastCheck = 0;
let cached;
let pending;
export async function latestRelease(code, force = false) {
  if (pending) return pending;
  if (!force && lastCheck && Date.now() - lastCheck < 600000) return cached;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  pending = fetch(releaseUrl + '?check=' + Date.now(), {
    signal: controller.signal,
    headers: { 'Cache-Control': 'no-cache' },
  })
    .then(async res => {
      if (!res.ok) throw new Error('Check failed');
      cached = parseRelease(await res.json(), code);
      lastCheck = Date.now();
      return cached;
    })
    .finally(() => {
      clearTimeout(timeout);
      pending = null;
    });
  return pending;
}
