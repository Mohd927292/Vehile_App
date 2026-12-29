import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState, Text, TextInput, TouchableOpacity } from 'react-native';
import FleetScreen from '../src/screens/Fleet/FleetScreen';
import FleetLinks from '../src/screens/Fleet/FleetLinks';
import { useWorkspace } from '../src/context/WorkspaceContext';
import {
  connectRank,
  currentRankUser,
  resetRankAccess,
} from '../src/screens/Fleet/session';
import {
  rankLogin,
  rankLogout,
  rankSession,
  loadRankBills,
  loadFleet,
  openFleetMedia,
} from '../src/services/fleet';

jest.mock('../src/services/fleet', () => ({
  rankSession: jest.fn(),
  rankLogin: jest.fn(),
  rankLogout: jest.fn(),
  loadRankBills: jest.fn(),
  loadFleet: jest.fn(),
  openFleetMedia: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
}));
jest.mock('../src/context/WorkspaceContext', () => ({
  useWorkspace: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../src/hooks/useTheme', () => ({
  useTheme: () => ({ colors: {}, isDark: false }),
}));

const admin = {
  isAdmin: true,
  user: { uid: 'alice' },
  member: { id: 'alice', active: true, role: 'admin' },
  workspace: { id: 'alice' },
};
const row = {
  billId: '123',
  billNumber: 'B123',
  kind: 'repair',
  vehicleNo: 'KA 12',
  driverName: 'RAM',
  partyKey: 'P',
  partyName: 'Party',
  amountPaise: 8500,
  note: 'Test receipt',
  audio: true,
  photo: true,
  dispatchDate: '2026-12-29',
};
const dataset = {
  billsCursor: 'snapshot',
  rows: [row, { ...row, kind: 'deduction', amountPaise: 330 }],
  active: { count: 1, amountPaise: 500 },
  paid: { count: 1, amountPaise: 900 },
};
let tree;
const render = async (page = 'overview', params = {}) =>
  act(async () => {
    tree = renderer.create(
      <FleetScreen
        route={{ params: { page, ...params } }}
        navigation={{ goBack: jest.fn() }}
      />,
    );
  });
const find = label =>
  tree.root
    .findAllByType(TouchableOpacity)
    .find(el => el.props.accessibilityLabel === label);
const click = async label =>
  act(async () => {
    await find(label).props.onPress();
  });
const view = () =>
  tree.root
    .findAllByType(Text)
    .map(el => [el.props.children].flat().join(''))
    .join(' ');

beforeEach(() => {
  useWorkspace.mockReturnValue(admin);
  rankSession.mockResolvedValue('example@example.test');
  loadFleet.mockResolvedValue(dataset);
  loadRankBills.mockResolvedValue([
    {
      ...row,
      kind: undefined,
      status: 'active',
      totalPaise: 22200,
      remainingPaise: 20000,
    },
  ]);
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

test('only an active admin in their own workspace sees Rank links and can read', async () => {
  for (const change of [
    { isAdmin: false },
    { member: { ...admin.member, active: false } },
    { workspace: { id: 'other' } },
    { readOnly: true },
    { user: { uid: 'other' } },
  ]) {
    useWorkspace.mockReturnValue({ ...admin, ...change });
    await act(async () => {
      tree = renderer.create(
        <>
          <FleetLinks />
          <FleetScreen />
        </>,
      );
    });
    expect(tree.toJSON()).toBeNull();
    await act(async () => tree.unmount());
  }
  expect(rankSession).not.toHaveBeenCalled();
  expect(loadFleet).not.toHaveBeenCalled();
  useWorkspace.mockReturnValue(admin);
  await act(async () => {
    tree = renderer.create(<FleetLinks />);
  });
  expect(find('Rank Vehicle repairs')).toBeTruthy();
  expect(find('Rank Driver payments')).toBeTruthy();
});

test('separate sign-in sends the exact password and tables link to receipt, audio and save', async () => {
  rankSession.mockResolvedValueOnce(null);
  rankLogin.mockResolvedValue('name@example.test');
  await render('repairs');
  expect(loadFleet).not.toHaveBeenCalled();
  const inputs = tree.root.findAllByType(TextInput);
  await act(async () => {
    inputs[0].props.onChangeText('name@example.test');
    inputs[1].props.onChangeText('MiXeD');
  });
  await click('Connect Rank');
  expect(rankLogin).toHaveBeenCalledWith('name@example.test', 'MiXeD');
  expect(view()).toContain('TEST RECEIPT');
  expect(view()).toContain('₹85.00');
  expect(view()).not.toContain('DEDUCTION');
  await click('View receipt B123');
  expect(openFleetMedia).toHaveBeenCalledWith(row, 'photo', false);
  await click('Play recording B123');
  expect(openFleetMedia).toHaveBeenCalledWith(row, 'audio', false);
  await click('Save Receipt B123');
  expect(openFleetMedia).toHaveBeenCalledWith(row, 'photo', true);
  await click('Driver payments');
  expect(view()).toContain('−₹3.30');
  expect(loadRankBills).not.toHaveBeenCalled();
  await click('Disconnect Rank');
  expect(rankLogout).toHaveBeenCalled();
  expect(view()).not.toContain('TEST RECEIPT');
});

test('loads gross billed separately and compares it with monthly net costs', async () => {
  await render();
  expect(view()).toContain('₹81.70');
  expect(view()).not.toContain('₹5.00');
  expect(loadRankBills).not.toHaveBeenCalled();
  await click('Bills');
  expect(loadRankBills).toHaveBeenCalledTimes(1);
  expect(view()).toContain('₹222.00');
  expect(view()).not.toContain('TEST RECEIPT');
  await click('Overview');
  expect(view()).toContain('₹222.00');
  expect(view()).toContain('₹200.00');
  expect(view()).toContain('₹140.30');
  expect(view()).toContain('₹81.70');
});

test('trip shortcuts filter by literal destination and dispatch month, then Rank party key', async () => {
  const bill = {
    ...row,
    kind: undefined,
    status: 'active',
    totalPaise: 1100,
    remainingPaise: 1100,
    to: 'WEST',
    driverName: '',
  };
  loadRankBills.mockResolvedValueOnce([
    bill,
    { ...bill, billId: 'b', partyKey: 'P2' },
    { ...bill, billId: 'c', to: 'WEST 1' },
    { ...bill, billId: 'd', dispatchDate: '2026-11-15' },
    { ...bill, billId: 'e', partyName: 'WEST', to: 'EAST' },
  ]);
  await render('bills', { destination: 'WEST', month: '2026-12' });
  expect(view()).toContain('₹22.00');
  expect(find('Driver name · All drivers')).toBeUndefined();
  await click('Party · All parties');
  await click('Select Party · P2');
  expect(view()).toContain('1 BILL');
  expect(view()).not.toContain('₹22.00');
  await click('Clear all filters');
  expect(view()).toContain('₹55.00');
});

test('an absent exact vehicle never falls back to all Rank bills', async () => {
  await render('bills', { vehicleNo: 'KA 1' });
  expect(view()).toContain('NO MATCHES');
  expect(view()).not.toContain('₹222.00');
  await click('Clear all filters');
  expect(view()).toContain('₹222.00');
});

test('foreground refresh retains filter, hides stale rows and reports a failed fetch', async () => {
  let changed;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((type, callback) => {
      if (type === 'change') changed = callback;
      return { remove: jest.fn() };
    });
  await render('repairs');
  await act(async () =>
    tree.root.findByType(TextInput).props.onChangeText('unmatched'),
  );
  expect(view()).not.toContain('TEST RECEIPT');
  await act(async () => {
    changed('background');
    changed('active');
  });
  expect(tree.root.findByType(TextInput).props.value).toBe('UNMATCHED');
  await click('Clear all filters');
  expect(view()).toContain('TEST RECEIPT');
  loadFleet.mockRejectedValueOnce(new Error('Rank access removed'));
  await click('Refresh Rank');
  expect(view()).toContain('RANK ACCESS REMOVED');
  expect(view()).not.toContain('TEST RECEIPT');
});

test('reset beats any older sign-in still in flight', async () => {
  let finish;
  rankLogin.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  const login = connectRank('x', 'y');
  await Promise.resolve();
  const reset = resetRankAccess();
  const session = currentRankUser();
  expect(rankLogout).not.toHaveBeenCalled();
  finish('x');
  await Promise.all([login, reset, session]);
  expect(rankLogout.mock.invocationCallOrder[0]).toBeLessThan(
    rankSession.mock.invocationCallOrder[0],
  );
});

test('vehicle and dispatch month filters support individual and universal repair totals', async () => {
  loadFleet.mockResolvedValueOnce({
    ...dataset,
    rows: [
      row,
      { ...row, billId: 'b2', vehicleNo: 'KA 123', amountPaise: 12 },
      { ...row, billId: 'b3', dispatchDate: '2026-11-30', amountPaise: 32000 },
    ],
  });
  await render('repairs');
  expect(view()).toContain('₹405.12');
  await click('Vehicle number · All vehicles');
  await click('Select KA 12');
  expect(view()).toContain('₹405.00');
  await click('Dispatch month · All months');
  await click('Select Nov 2026');
  expect(view()).toContain('₹320.00');
  expect(view()).not.toContain('₹85.00');
  await click('Clear all filters');
  expect(view()).toContain('₹405.12');
});

test('on-demand comparison includes months with bills but no costs', async () => {
  loadRankBills.mockResolvedValueOnce([
    {
      billId: 'a1',
      dispatchDate: '2026-11-30',
      status: 'paid',
      totalPaise: 900,
      remainingPaise: 0,
    },
  ]);
  await render();
  await click('Load bills to compare costs');
  await click('Dispatch month · All months');
  await click('Select Nov 2026');
  expect(view()).toContain('₹9.00');
  expect(view()).toContain('₹0.00');
  expect(view()).not.toContain('₹81.70');
});

test('late results cannot restore a previous account after manual disconnect', async () => {
  let done;
  loadFleet.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        done = resolve;
      }),
  );
  await render('repairs');
  await click('Disconnect Rank');
  await act(async () => done(dataset));
  expect(view()).not.toContain('TEST RECEIPT');
  expect(find('Connect Rank')).toBeTruthy();
});
