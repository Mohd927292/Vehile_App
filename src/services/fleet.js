import { NativeModules } from 'react-native';
import { getAuth } from '@react-native-firebase/auth';
import { getWorkspaceId } from './workspace';

const root = 'https://rank-fleet-api-909048811451.asia-south1.run.app';
const bridge = NativeModules.FleetFiles;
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

async function post(url, data, headers, auth = false) {
  const controller = new AbortController();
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
    body = await result.json();
  } catch {
    throw new Error('Cannot connect to Rank. Check your connection and retry.');
  } finally {
    clearTimeout(timer);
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
      409: 'Rank data changed or is incomplete. Refresh before using totals.',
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

async function readPages(route, onProgress, snapshot) {
  const ref = session;
  const rows = [];
  const seen = new Set();
  const ids = new Set();
  let cursor = snapshot;
  let first;
  do {
    const token = await accessToken(ref);
    assertCurrent(ref);
    const page = await post(root + route, JSON.stringify({ cursor }), {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
    });
    assertCurrent(ref);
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
        throw new Error('Duplicate Rank row. Refresh before using totals.');
      ids.add(key);
      rows.push(row);
    }
    onProgress?.(rows.length);
    cursor = page.nextCursor;
    seen.add(cursor);
  } while (cursor);
  assertCurrent(ref);
  return { rows, billsCursor: first.billsCursor };
}

export const loadFleet = ({ onProgress } = {}) =>
  readPages('/list', onProgress);
export async function loadRankBills({ onProgress, billsCursor } = {}) {
  if (!billsCursor)
    throw new Error('Refresh the cost records before comparing bills.');
  return (await readPages('/bills', onProgress, billsCursor)).rows;
}

export async function openFleetMedia(row, media, save = false) {
  if (!['audio', 'photo'].includes(media) || !row[media])
    throw new Error('No attachment.');
  const ref = session;
  const token = await accessToken(ref);
  assertCurrent(ref);
  try {
    await bridge.open(token, row.billId, row.kind, media, save);
  } catch (error) {
    if (error.code === 'FLEET_CANCELLED')
      throw new Error('Download cancelled.');
    throw new Error(
      'Could not verify or open this attachment. Check your Rank access and retry.',
    );
  }
  assertCurrent(ref);
}
