import { vehicleTripService } from '../src/config/firebase';
import { activateWorkspace } from '../src/services/workspace';
import { referenceCache } from '../src/services/referenceCache';
import { getDocsFromServer } from '@react-native-firebase/firestore';
jest.mock('@react-native-firebase/app', () => ({ getApps: () => [{}] }));
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'admin' } }),
}));
jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: () => ({}),
  collection: (_db, ...parts) => parts.join('/'),
  getDocsFromServer: jest.fn(),
}));
test('a workspace switch during a queued cache fetch cannot redirect the query or cache owner', async () => {
  referenceCache.invalidate();
  getDocsFromServer.mockResolvedValue({ docs: [] });
  activateWorkspace('alice');
  const first = vehicleTripService.getVehicleSummaries();
  activateWorkspace('bob');
  await first;
  expect(getDocsFromServer).toHaveBeenLastCalledWith(
    'workspaces/alice/vehicles',
  );
  await vehicleTripService.getVehicleSummaries();
  expect(getDocsFromServer).toHaveBeenLastCalledWith('workspaces/bob/vehicles');
  expect(getDocsFromServer).toHaveBeenCalledTimes(2);
});
