import { tripService } from '../src/config/firebase';
import { activateWorkspace } from '../src/services/workspace';
import { getDocFromServer } from '@react-native-firebase/firestore';

jest.mock('@react-native-firebase/app', () => ({ getApps: () => [{}] }));
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'admin' } }),
}));
jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: () => ({}),
  collection: (_db, ...parts) => parts.join('/'),
  doc: (collection, id) => `${collection}/${id}`,
  getDocFromServer: jest.fn(),
}));

test('selected exports read server values for exact IDs and retain captured owner across batches', async () => {
  let complete;
  getDocFromServer.mockImplementation(reference => {
    const snapshot = {
      exists: () => true,
      id: reference.split('/').pop(),
      data: () => ({ amount: 987, tripAmount: 987 }),
    };
    if (reference.endsWith('/0'))
      return new Promise(resolve => {
        complete = () => resolve(snapshot);
      });
    return Promise.resolve(snapshot);
  });
  activateWorkspace('alice');
  const ids = Array.from({ length: 22 }, (_, i) => String(i));
  const task = tripService.getLoadRecordsByIds(ids, 'alice');
  activateWorkspace('bob');
  complete();
  const rows = await task;
  expect(rows).toHaveLength(22);
  expect(rows.map(row => row.id)).toEqual(ids);
  expect(rows.every(row => row.amount === 987)).toBe(true);
  expect(getDocFromServer.mock.calls.map(([reference]) => reference)).toEqual(
    ids.map(id => `workspaces/alice/loads/${id}`),
  );
});
