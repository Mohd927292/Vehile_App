jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput, TouchableOpacity } from 'react-native';
import { getDocFromServer as getDoc } from '@react-native-firebase/firestore';
import { tripService } from '../src/config/firebase';
import EditTrip from '../src/screens/Vehicle/EditTrip';

const mockNavigation = { goBack: jest.fn(), isFocused: jest.fn(() => true) };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: { tripId: 'test-trip' } }),
}));
let mockIsAdmin = false;
jest.mock('@react-native-firebase/auth', () => ({getAuth: () => ({currentUser:{uid:'alice'}})}));
jest.mock('../src/context/WorkspaceContext', () => ({
  useWorkspace: () => ({isAdmin:mockIsAdmin,user:{uid:'alice'},workspace:{id:'alice'},member:{id:'alice',role:mockIsAdmin?'admin':'user',active:true}}),
}));
jest.mock('../src/services/workspace', () => ({ workspaceCollection: jest.fn(), getWorkspaceId: () => 'alice', assertWritableWorkspace: jest.fn() }));
jest.mock('../src/config/firebase', () => ({ tripService: { updateTrip: jest.fn() } }));
jest.mock('../src/hooks/useTheme', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 24 }) }));
jest.mock('@react-native-community/datetimepicker', () => 'DatePicker');
jest.mock('@react-native-firebase/firestore', () => ({
  doc: jest.fn(), collection:jest.fn(), getFirestore:jest.fn(), getDocFromServer: jest.fn(), Timestamp: { fromDate: value => value },
}));

const trip = { date: '01-11-2026', vehicleNo: 'QA92TEST', driverName: 'Test Driver', amount: 0,
  locations: [{ from: 'Origin A', to: 'Party A' }, { from: 'Origin B', to: 'Party B' }] };
let tree;
const button = label => tree.root.findAllByType(TouchableOpacity)
  .find(item => item.props.accessibilityLabel === label);
afterEach(async () => {
  mockIsAdmin = false;
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test('failed edit loading cannot expose an empty editable trip, and retry loads the stored routes', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  getDoc.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ exists: () => true, data: () => trip });
  await act(async () => { tree = renderer.create(<EditTrip />); });
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
  expect(button('Save trip')).toBeUndefined();
  const retry = tree.root.findAllByType(TouchableOpacity).find(item => item !== button('Back'));
  await act(async () => retry.props.onPress());
  expect(tree.root.findAllByType(TextInput).map(item => item.props.value)).toContain('ORIGIN B');
  expect(button('Save trip')).toBeDefined();
  expect(button('Vehicle repair extra entry')).toBeUndefined();
  expect(button('Driver payment extra entry')).toBeUndefined();
});

test('removing a route saves the remaining pair and never writes view-only route IDs', async () => {
  getDoc.mockResolvedValue({ exists: () => true, data: () => trip });
  tripService.updateTrip.mockResolvedValue(undefined);
  await act(async () => { tree = renderer.create(<EditTrip />); });
  await act(async () => button('Remove location 1').props.onPress());
  expect(tree.root.findAllByType(TextInput).map(item => item.props.value)).not.toContain('ORIGIN A');
  await act(async () => button('Save trip').props.onPress());
  expect(tripService.updateTrip).toHaveBeenCalledWith('test-trip', expect.objectContaining({
    amount: 0, locations: [{ from: 'ORIGIN B', to: 'PARTY B' }],
  }), {workspaceId: 'alice', expectedRevision: '[null,null,null,null]'});
});

test('admin can open both visible actions and save a payment separately from the trip amount', async () => {
  mockIsAdmin = true;
  getDoc.mockResolvedValueOnce({data:()=>undefined}).mockResolvedValueOnce({data:()=>undefined})
    .mockResolvedValue({exists:()=>true,data:()=>trip});
  await act(async () => {tree = renderer.create(<EditTrip />);});
  expect(button('Vehicle repair extra entry')).toBeDefined();
  await act(async () => button('Driver payment extra entry').props.onPress());
  const field = tree.root.findAllByType(TextInput).find(el=>el.props.accessibilityLabel==='DRIVER PAYMENT AMOUNT');
  await act(async ()=>field.props.onChangeText('24.65'));
  await act(async () => button('Save trip').props.onPress());
  expect(tripService.updateTrip).toHaveBeenCalledWith('test-trip',expect.objectContaining({amount:0}),
    expect.objectContaining({extras:expect.objectContaining({driver:expect.objectContaining({kind:'advance',amount:'24.65'})})}));
});
