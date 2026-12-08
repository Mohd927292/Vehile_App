import { getCustomerSuggestions, getDriverSuggestions } from '../src/services/firestoreService';
import { referenceCache } from '../src/services/referenceCache';
import { getDocsFromServer } from '@react-native-firebase/firestore';
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async () => null,
  setItem: async () => {},
}));
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'alice' } }),
}));
jest.mock('../src/services/workspace', () => ({
  getWorkspaceId: () => 'alice',
  workspaceCollection: name => name,
}));
jest.mock('@react-native-firebase/firestore', () => ({
  query: (...args) => args,
  orderBy: value => value,
  startAt: value => value,
  endAt: value => value,
  limit: value => value,
  getDocsFromServer: jest.fn(),
}));
const rows = labels => ({
  docs: labels.map((label, index) => ({
    id: String(index),
    data: () => ({ msName: label, msnamelower: label.toLowerCase() }),
  })),
});
beforeEach(() => {
  referenceCache.invalidate();
  jest.clearAllMocks();
});
test('successive keystrokes filter a complete prefix locally with one database request', async () => {
  getDocsFromServer.mockResolvedValue(rows(['Alpha', 'Alpine', 'Alfred']));
  expect((await getCustomerSuggestions('Al')).length).toBe(3);
  expect((await getCustomerSuggestions('Alp')).map(row => row.name)).toEqual([
    'ALPHA',
    'ALPINE',
  ]);
  expect((await getCustomerSuggestions('Alpha')).map(row => row.name)).toEqual([
    'ALPHA',
  ]);
  expect(getDocsFromServer).toHaveBeenCalledTimes(1);
});
test('a full prefix page narrows on the server so later matches are not lost', async () => {
  getDocsFromServer
    .mockResolvedValueOnce(
      rows(Array.from({ length: 50 }, (_, i) => `Al ${i}`)),
    )
    .mockResolvedValueOnce(rows(['Al Zebra']));
  expect((await getCustomerSuggestions('Al Z')).map(row => row.name)).toEqual([
    'AL ZEBRA',
  ]);
  expect(getDocsFromServer).toHaveBeenCalledTimes(2);
});


test('driver suggestions query the lowercase key and display uppercase names', async () => {
  getDocsFromServer.mockResolvedValue({ docs: [{ id: 'existing-driver-id', data: () => ({ driverKey: 'test driver', driverName: 'TEST DRIVER' }) }] });
  expect(await getDriverSuggestions('Te')).toEqual([{ id: 'existing-driver-id', label: 'TEST DRIVER', name: 'TEST DRIVER', driverName: 'TEST DRIVER', value: 'existing-driver-id' }]);
  expect(getDocsFromServer).toHaveBeenCalledWith(['drivers', 'driverKey', 'te', 'te\uf8ff', 50]);
});
