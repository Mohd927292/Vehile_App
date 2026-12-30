import { NativeModules } from 'react-native';
import { getAuth } from '@react-native-firebase/auth';
import { getWorkspaceId } from './workspace';

const root = 'https://rank-fleet-api-909048811451.asia-south1.run.app';
const bridge = NativeModules.FleetFiles;
// A head marker sees ordinary writes. Bound reuse even for an out-of-band
// change to an older document that leaves both heads unchanged.
const maxSnapshotAge = 30 * 60 * 1000;
let generation = 0;
let session = null;

const expired = () => new Error('Sign in to Rank Billing again.');
function sameWorkspace(uid) {
  try {
    return (
      uid && getAuth().currentUser?.uid === uid && getWorkspaceId() === uid
    );
  } catch {
    return false;
  }
}

export async function rankLogout() {
  if (session) session.pages = {};
  session = null;
  generation++;
  bridge?.reset();
}

function assertCurrent(ref) {
  if (!ref || ref !== session || !sameWorkspace(ref.owner)) {
    throw expired();
  }
}

export async function rankSession() {
  if (session && !sameWorkspace(session.owner)) await rankLogout();
  return session?.email || null;
}

function checkAbort(signal) {
  if (signal?.aborted) throw new Error('Rank request cancelled.');
}

async function post(url, data, headers, auth = false, signal) {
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
    if (auth)
      throw new Error(
        result.status === 429
          ? 'Too many attempts. Try again later.'
          : 'Check your Rank Billing email and password.',
      );
    const message = {
      401: 'Rank sign-in expired. Disconnect and sign in again.',
      403: 'Use a Rank owner or administrator with financial and payment access.',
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

function authHeaders(type) {
  if (!bridge?.rankAuthKey || !bridge?.signingCertificate) {
    throw new Error('Install the signed TripTrack update to connect Rank.');
  }
  return {
    'Content-Type': type,
    'X-Android-Package': bridge.appId,
    'X-Android-Cert': bridge.signingCertificate,
  };
}

// Rank's Firebase Auth is independent. No email matching, permanent session,
// credential on disk or secondary SDK auto-sign-in across workspace changes.
export async function rankLogin(email, password) {
  await rankLogout();
  const attempt = generation;
  const owner = getAuth().currentUser?.uid;
  if (!sameWorkspace(owner)) throw expired();
  const headers = authHeaders('application/json');
  const data = await post(
    'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' +
      bridge.rankAuthKey,
    JSON.stringify({ email: email.trim(), password, returnSecureToken: true }),
    headers,
    true,
  );
  if (
    !data.idToken ||
    !data.refreshToken ||
    !data.email ||
    !data.localId ||
    attempt !== generation ||
    !sameWorkspace(owner)
  )
    throw expired();
  session = {
    email: data.email,
    uid: data.localId,
    pages: {},
    owner,
    token: data.idToken,
    refresh: data.refreshToken,
    validUntil: Date.now() + (Number(data.expiresIn) - 120) * 1000,
  };
  return session.email;
}

async function accessToken(ref) {
  assertCurrent(ref);
  if (Date.now() < ref.validUntil) return ref.token;
  if (!ref.renewal) {
    ref.renewal = (async () => {
      const response = await post(
        'https://securetoken.googleapis.com/v1/token?key=' + bridge.rankAuthKey,
        'grant_type=refresh_token&refresh_token=' +
          encodeURIComponent(ref.refresh),
        authHeaders('application/x-www-form-urlencoded'),
        true,
      );
      assertCurrent(ref);
      if (
        !response.id_token ||
        response.user_id !== ref.uid ||
        !response.refresh_token
      )
        throw expired();
      ref.token = response.id_token;
      ref.refresh = response.refresh_token;
      ref.validUntil = Date.now() + (Number(response.expires_in) - 120) * 1000;
    })().finally(() => {
      ref.renewal = null;
    });
  }
  await ref.renewal;
  assertCurrent(ref);
  return ref.token;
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
    false,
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
  const ref = session;
  assertCurrent(ref);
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

export async function openFleetMedia(row, media, save = false) {
  if (!['audio', 'photo'].includes(media) || !row[media])
    throw new Error('No attachment.');
  const ref = session;
  const token = await accessToken(ref);
  assertCurrent(ref);
  // A tap can finish after a refresh or account change. A matching bill ID
  // alone does not prove the row came from this account's current snapshot.
  if (!ref.pages['/list']?.rows.includes(row)) {
    throw new Error('Entry changed. Refresh Rank and try again.');
  }
  try {
    await bridge.open(token, row.billId, row.kind, media, save);
  } catch (error) {
    if (error.code === 'FLEET_CANCELLED') return false;
    if (error.code === 'FLEET_DENIED') {
      assertCurrent(ref);
      ref.pages = {};
      bridge?.reset();
      const denied = new Error('Rank access changed. Check your sign-in.');
      denied.status = 403;
      throw denied;
    }
    throw new Error(
      'Could not verify or open this attachment. Check your Rank access and retry.',
    );
  }
  assertCurrent(ref);
  return true;
}
