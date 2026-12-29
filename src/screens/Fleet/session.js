import { rankLogin, rankLogout, rankSession } from '../../services/fleet';

// Serialize changes to the secondary account. A sign-out on a workspace
// switch must win even if a previous login request is still in flight.
let pending = Promise.resolve();
let resetFailed = false;

function enqueue(operation) {
  const result = pending.then(operation);
  pending = result.catch(() => undefined);
  return result;
}

async function disconnect() {
  resetFailed = true;
  await rankLogout();
  resetFailed = false;
}

export const resetRankAccess = () => enqueue(disconnect);
export const currentRankUser = () =>
  enqueue(async () => {
    if (resetFailed) await disconnect();
    return rankSession();
  });
export const connectRank = (email, password) =>
  enqueue(async () => {
    if (resetFailed) await disconnect();
    return rankLogin(email, password);
  });
