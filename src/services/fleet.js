import { NativeModules } from 'react-native';
import { getAuth, getIdToken } from '@react-native-firebase/auth';
import { getWorkspaceId } from './workspace';
import { readExtraMedia } from './tripExtras';

const root = 'https://rank-fleet-api-909048811451.asia-south1.run.app/trip';
const bridge = NativeModules.FleetFiles;
// A head marker sees ordinary writes. Bound reuse even for an out-of-band
// change to an older document that leaves both heads unchanged.
const maxSnapshotAge = 30 * 60 * 1000;
let session = null;

const expired = () =>
  Object.assign(new Error('TripTrack session changed. Reopen this table.'), {
    status: 401,
  });
function sameWorkspace(uid) {
  try {
    return (
      uid && getAuth().currentUser?.uid === uid && getWorkspaceId() === uid
    );
  } catch {
    return false;
  }
}

export function rankLogout() {
  if (session) session.pages = {};
  session = null;
  bridge?.reset();
}

function assertCurrent(ref) {
  if (!ref || ref !== session || !sameWorkspace(ref.owner)) {
    throw expired();
  }
}

// Only the TripTrack session identifies the caller. The server verifies
// membership and resolves the read-only Rank account on every request.
function currentSession() {
  const owner = getAuth().currentUser?.uid;
  if (!sameWorkspace(owner)) {
    rankLogout();
    throw expired();
  }
  if (session?.owner !== owner) {
    if (session) rankLogout();
    session = { owner, pages: {} };
  }
  return session;
}

function checkAbort(signal) {
  if (signal?.aborted) throw new Error('Rank request cancelled.');
}

async function post(url, data, headers, signal) {
  checkAbort(signal);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel);
  const timer = setTimeout(() => controller.abort(), 45000);
  let result;
  let body;
  try {
    result = await fetch(url, {
      method: 'POST',
      headers,
      body: data,
      signal: controller.signal,
    });
    // Keep permission and retry status even if a gateway returned HTML.
    if (result.ok) body = await result.json();
  } catch {
    const problem = new Error(
      'Cannot connect to Rank. Check your connection and retry.',
    );
    problem.offline = true;
    throw problem;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
  if (!result.ok) {
    const message = {
      401: 'Your TripTrack session has expired. Sign in to TripTrack again.',
      403: 'These entries require active administrator access.',
      409: 'Rank data changed or is incomplete. Refresh to try again.',
    }[result.status];
    const problem = new Error(
      message || 'Rank is unavailable. Please try again.',
    );
    problem.status = result.status;
    throw problem;
  }
  return body;
}

async function accessToken(ref) {
  assertCurrent(ref);
  let token;
  try {
    token = await getIdToken(getAuth().currentUser);
  } catch (error) {
    if (
      ['auth/network-request-failed', 'auth/too-many-requests'].includes(
        error.code,
      )
    ) {
      throw Object.assign(new Error('Check your connection and try again.'), {
        offline: true,
      });
    }
    throw expired();
  }
  assertCurrent(ref);
  if (!token) throw expired();
  return token;
}

async function read(ref, route, body, signal) {
  checkAbort(signal);
  const token = await accessToken(ref);
  assertCurrent(ref);
  const page = await post(
    root + route,
    JSON.stringify(body),
    {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
    },
    signal,
  );
  assertCurrent(ref);
  checkAbort(signal);
  return page;
}

// The first digest is the fleet record version. Only the bills table depends
// on the second digest as well. Unknown formats use full equality.
function marker(route, value) {
  if (typeof value !== 'string' || !value || value.length > 256) return null;
  const match = /^v1\.([a-f0-9]{64})\.[a-f0-9]{64}$/.exec(value);
  return match && route === '/list' ? match[1] : value;
}

async function readPages(ref, route, onProgress, signal) {
  const rows = [];
  const seen = new Set();
  const ids = new Set();
  let cursor;
  let first;
  do {
    const page = await read(ref, route, { cursor }, signal);
    if (
      !Array.isArray(page?.rows) ||
      !(
        page.nextCursor === null ||
        (typeof page.nextCursor === 'string' &&
          page.nextCursor &&
          !seen.has(page.nextCursor))
      )
    ) {
      throw new Error('Incomplete Rank response. Refresh and try again.');
    }
    if (!first) first = page;
    for (const row of page.rows) {
      const key = JSON.stringify([row.billId, row.kind]);
      if (!row.billId || ids.has(key))
        throw new Error('Duplicate Rank row. Refresh to try again.');
      ids.add(key);
      rows.push(row);
    }
    onProgress?.(rows.length);
    cursor = page.nextCursor;
    seen.add(cursor);
  } while (cursor);
  assertCurrent(ref);
  checkAbort(signal);
  return {
    rows,
    billsCursor: first.billsCursor,
    version: marker(route, first.version),
  };
}

// Cache at most the most recent complete result per table in the authenticated
// session. Recheck access and the current marker before exposing cached rows.
async function snapshot(route, { onProgress, signal, force = false } = {}) {
  const ref = currentSession();
  try {
    const prior = ref.pages[route];
    const age = Date.now() - prior?.loadedAt;
    if (!force && prior?.version && age >= 0 && age < maxSnapshotAge) {
      let change;
      try {
        change = await read(ref, '/changes', {}, signal);
      } catch (error) {
        if (error.status !== 404) throw error;
      }
      assertCurrent(ref);
      checkAbort(signal);
      if (marker(route, change?.version) === prior.version) return prior;
    }
    const result = await readPages(ref, route, onProgress, signal);
    assertCurrent(ref);
    checkAbort(signal);
    result.loadedAt = Date.now();
    ref.pages[route] = result;
    return result;
  } catch (error) {
    if (!signal?.aborted) ref.pages = {};
    if (ref === session && (error.status === 401 || error.status === 403)) {
      // Close an already-open native receipt or voice note on revocation.
      bridge?.reset();
    }
    throw error;
  }
}

export const loadFleet = options => snapshot('/list', options);
export const loadRankBills = options => snapshot('/bills', options);

export async function openFleetMedia(row, media, save = false, request) {
  if (!['audio', 'photo'].includes(media) || !row[media])
    throw new Error('No attachment.');
  const ref = session;
  let token;
  try {
    token = await accessToken(ref);
  } catch (error) {
    if (error.status === 401 && ref === session && ref) {
      ref.pages = {};
      bridge?.reset();
    }
    throw error;
  }
  // A tap can finish after a refresh or account change. A matching bill ID
  // alone does not prove the row came from this account's current snapshot.
  if (!row.entryId && !ref.pages['/list']?.rows.includes(row)) {
    throw new Error('Entry changed. Refresh Rank and try again.');
  }
  const inline = media === 'audio' && !save && request;
  const thumbnail = media === 'photo' && !save && request?.thumbnail;
  if (request && !request.current()) return false;
  let result;
  try {
    if (row.entryId) {
      if (row.owner !== ref.owner) throw expired();
      const file = await readExtraMedia(row, media);
      assertCurrent(ref);
      if (request && !request.current()) return false;
      if (thumbnail) {
        result = await bridge.thumbnailLocal(file.data, file.mime);
      } else if (inline) {
        result = await bridge.playLocal(inline.id, file.data, file.mime);
      } else {
        await bridge.openLocal(file.data, file.mime, media, save);
      }
    } else if (thumbnail) {
      result = await bridge.thumbnailRank(token, row.billId, row.kind);
    } else if (inline) {
      result = await bridge.playRank(inline.id, token, row.billId, row.kind);
    } else {
      await bridge.open(token, row.billId, row.kind, media, save);
    }
  } catch (error) {
    if (error.code === 'FLEET_CANCELLED') return false;
    if (
      error.code === 'FLEET_DENIED' ||
      error.code === 'firestore/permission-denied'
    ) {
      assertCurrent(ref);
      ref.pages = {};
      bridge?.reset();
      const denied = new Error(
        'Admin access changed. Refresh to check access.',
      );
      denied.status = 403;
      throw denied;
    }
    throw new Error(
      'Could not open this attachment. Check your connection and try again.',
    );
  }
  assertCurrent(ref);
  return inline || thumbnail ? result : true;
}
