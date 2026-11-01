import { getCustomerSuggestions } from '../src/services/firestoreService';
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
  workspaceCollection: () => 'customers',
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
    'Alpha',
    'Alpine',
  ]);
  expect((await getCustomerSuggestions('Alpha')).map(row => row.name)).toEqual([
    'Alpha',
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
    'Al Zebra',
  ]);
  expect(getDocsFromServer).toHaveBeenCalledTimes(2);
});
