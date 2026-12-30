import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  AppState,
  FlatList,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
} from 'react-native';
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
  version: 'original',
  rows: [
    row,
    { ...row, kind: 'deduction', amountPaise: 330, entryDate: '2026-11-30' },
  ],
};
let tree;
const render = async (page = 'repairs', params = {}, navigation = {}) =>
  act(async () => {
    tree = renderer.create(
      <FleetScreen
        route={{ params: { page, ...params } }}
        navigation={{ goBack: jest.fn(), ...navigation }}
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

const originalAppState = AppState.currentState;
beforeEach(() => {
  AppState.currentState = 'active';
  useWorkspace.mockReturnValue(admin);
  rankSession.mockResolvedValue('example@example.test');
  loadFleet.mockResolvedValue(dataset);
  loadRankBills.mockResolvedValue({
    version: 'bills',
    rows: [
      {
        ...row,
        kind: undefined,
        status: 'active',
        totalPaise: 22200,
        remainingPaise: 20000,
      },
    ],
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.clearAllMocks();
  jest.restoreAllMocks();
  AppState.currentState = originalAppState;
  jest.useRealTimers();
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
  expect(find('Rank Bills')).toBeTruthy();
  expect(find('Rank Overview')).toBeUndefined();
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
  expect(view()).toContain('₹3.30');
  expect(view()).not.toContain('−₹3.30');
  expect(view()).toContain('DEDUCTION');
  expect(view()).toContain('2026-11-30');
  expect(view()).toContain('2026-12-29');
  expect(loadRankBills).not.toHaveBeenCalled();
  await click('Disconnect Rank');
  expect(rankLogout).toHaveBeenCalled();
  expect(view()).not.toContain('TEST RECEIPT');
});

test('reads bills only on demand with no combined results or derived figures', async () => {
  await render();
  expect(view()).toContain('₹85.00');
  expect(view()).not.toContain('₹81.70');
  expect(find('Overview')).toBeUndefined();
  expect(loadRankBills).not.toHaveBeenCalled();
  await click('Bills');
  expect(loadRankBills).toHaveBeenCalledTimes(1);
  expect(view()).toContain('₹222.00');
  expect(view()).not.toContain('TEST RECEIPT');
  expect(view()).toContain('₹200.00');
  expect(view()).not.toContain('₹140.30');
  expect(view()).not.toContain('₹81.70');
  await click('Driver payments');
  expect(view()).not.toContain('₹222.00');
  expect(view()).toContain('₹3.30');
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
  loadRankBills.mockResolvedValueOnce({
    rows: [
      bill,
      { ...bill, billId: 'b', partyKey: 'P2' },
      { ...bill, billId: 'c', to: 'WEST 1' },
      { ...bill, billId: 'd', dispatchDate: '2026-11-15' },
      { ...bill, billId: 'e', partyName: 'WEST', to: 'EAST' },
    ],
  });
  await render('bills', { destination: 'WEST', month: '2026-12' });
  expect(view()).toContain('2 BILLS');
  expect(view()).not.toContain('₹22.00');
  expect(find('Driver name · All drivers')).toBeUndefined();
  await click('Party · All parties');
  await click('Select Party · P2');
  expect(view()).toContain('1 BILL');
  expect(view()).not.toContain('₹22.00');
  await click('Clear all filters');
  expect(view()).toContain('5 BILLS');
  expect(view()).not.toContain('₹55.00');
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

test('file picker return restores scroll only after rechecking access in the same table', async () => {
  let changed;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((type, callback) => {
      if (type === 'change') changed = callback;
      return { remove: jest.fn() };
    });
  const horizontal = () =>
    tree.root
      .findAllByType(ScrollView)
      .find(el => el.props.directionalLockEnabled);
  const vertical = () => tree.root.findByType(FlatList);
  await render('repairs');
  const scroll = { nativeEvent: { contentOffset: { x: 235, y: 321 } } };
  act(() => {
    horizontal().props.onScroll(scroll);
    vertical().props.onScroll(scroll);
  });
  await act(async () => changed('background'));
  expect(view()).not.toContain('TEST RECEIPT');
  expect(horizontal()).toBeUndefined();
  let finish;
  loadFleet.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  await act(async () => changed('active'));
  expect(horizontal()).toBeUndefined();
  await act(async () => finish(dataset));
  expect(horizontal().props.contentOffset).toEqual({ x: 235, y: 0 });
  expect(vertical().props.contentOffset).toEqual({ x: 0, y: 321 });
  await act(async () =>
    tree.root.findByType(TextInput).props.onChangeText('receipt'),
  );
  await act(async () => changed('background'));
  await act(async () => changed('active'));
  expect(vertical().props.contentOffset.y).toBe(0);
  await click('Driver payments');
  expect(horizontal().props.contentOffset.x).toBe(0);
  expect(vertical().props.contentOffset.y).toBe(0);
  await click('Vehicle repairs');
  expect(horizontal().props.contentOffset.x).toBe(0);
});

test('a denied attachment clears rows and rejects a late refresh', async () => {
  await render('repairs');
  let finish;
  loadFleet.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  await act(async () => {
    find('Refresh Rank').props.onPress();
  });
  openFleetMedia.mockRejectedValueOnce(
    Object.assign(new Error('Rank access changed'), { status: 403 }),
  );
  await click('Save Voice B123');
  expect(view()).toContain('RANK ACCESS CHANGED');
  expect(view()).not.toContain('TEST RECEIPT');
  await act(async () => finish(dataset));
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

test('only visible tables poll, honor remote deletes and retain filters', async () => {
  jest.useFakeTimers();
  const listeners = {};
  const advance = () => act(async () => jest.advanceTimersByTime(45000));
  await render(
    'repairs',
    {},
    {
      isFocused: () => false,
      addListener: (event, fn) => {
        listeners[event] = fn;
        return () => delete listeners[event];
      },
    },
  );
  expect(loadFleet).not.toHaveBeenCalled();
  await act(async () => listeners.focus());
  expect(view()).toContain('TEST RECEIPT');
  await act(async () =>
    tree.root.findByType(TextInput).props.onChangeText('receipt'),
  );
  await advance();
  expect(loadFleet).toHaveBeenCalledTimes(2);
  loadFleet.mockResolvedValueOnce({ ...dataset, version: 'deleted', rows: [] });
  await advance();
  expect(view()).not.toContain('TEST RECEIPT');
  expect(tree.root.findByType(TextInput).props.value).toBe('RECEIPT');
  await act(async () => listeners.blur());
  await advance();
  expect(loadFleet).toHaveBeenCalledTimes(3);
  await act(async () => listeners.focus());
  expect(loadFleet).toHaveBeenCalledTimes(4);
  await click('Refresh Rank');
  expect(loadFleet).toHaveBeenLastCalledWith(
    expect.objectContaining({ force: true }),
  );
  await click('Disconnect Rank');
  await advance();
  expect(loadFleet).toHaveBeenCalledTimes(5);
  expect(view()).not.toContain('TEST RECEIPT');
});

test('a delayed response after switching tables cannot replace a bills page', async () => {
  let complete;
  loadFleet.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  );
  await render('repairs');
  const { signal } = loadFleet.mock.calls[0][0];
  await click('Bills');
  expect(signal.aborted).toBe(true);
  await act(async () => complete(dataset));
  expect(view()).not.toContain('TEST RECEIPT');
  expect(view()).toContain('₹222.00');
});

test('vehicle and entry month filters select exact repairs independent of dispatch dates', async () => {
  loadFleet.mockResolvedValueOnce({
    ...dataset,
    rows: [
      row,
      { ...row, billId: 'b2', vehicleNo: 'KA 123', amountPaise: 12 },
      { ...row, billId: 'b3', entryDate: '2026-11-30', amountPaise: 32000 },
    ],
  });
  await render('repairs');
  expect(view()).toContain('3 ENTRIES');
  await click('Vehicle number · All vehicles');
  await click('Select KA 12');
  expect(view()).toContain('2 ENTRIES');
  expect(view()).not.toContain('₹0.12');
  await click('Entry month · All months');
  await click('Select Nov 2026');
  expect(view()).toContain('₹320.00');
  expect(view()).not.toContain('₹85.00');
  await click('Clear all filters');
  expect(view()).toContain('3 ENTRIES');
});

test('bill dates and amounts are available even with no connected expenses', async () => {
  loadRankBills.mockResolvedValueOnce({
    rows: [
      {
        billId: 'a1',
        dispatchDate: '2026-11-30',
        status: 'paid',
        totalPaise: 900,
        remainingPaise: 0,
      },
    ],
  });
  await render('bills');
  expect(loadFleet).not.toHaveBeenCalled();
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
