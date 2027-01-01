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
  loadRankBills,
  loadFleet,
  openFleetMedia,
} from '../src/services/fleet';

const mockObserve = jest.fn();
jest.mock('../src/services/tripExtras', () => ({
  observeExtras: (...args) => mockObserve(...args),
}));
jest.mock('../src/services/fleet', () => ({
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
    const screen = (
      <FleetScreen
        route={{ params: { page, ...params } }}
        navigation={{ goBack: jest.fn(), ...navigation }}
      />
    );
    if (tree) tree.update(screen);
    else tree = renderer.create(screen);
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
const total = () => {
  const node = tree.root
    .findAllByType(Text)
    .find(el => el.props.testID === 'fleet-total');
  return node && [node.props.children].flat().join('');
};

const originalAppState = AppState.currentState;
beforeEach(() => {
  mockObserve.mockImplementation((_, receive) => {
    receive([]);
    return () => {};
  });
  AppState.currentState = 'active';
  useWorkspace.mockReturnValue(admin);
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

test('admin opens repair and driver cards directly without extra sign-in', async () => {
  await render('repairs');
  expect(loadFleet).toHaveBeenCalledTimes(1);
  expect(find('Connect Rank')).toBeUndefined();
  expect(total()).toBeUndefined();
  expect(tree.root.findAllByProps({ accessibilityRole: 'tab' })).toHaveLength(
    0,
  );
  expect(view()).not.toContain('TEST RECEIPT');
  expect(find('Open vehicle KA 12')).toBeTruthy();
  await click('Open vehicle KA 12');
  expect(view()).toContain('TEST RECEIPT');
  expect(view()).toContain('₹85.00');
  expect(total()).toBe('₹85.00');
  expect(view()).toContain('PHOTO');
  expect(view()).toContain('VOICE');
  expect(view()).not.toContain('ATTACHMENTS');
  expect(find('Show photo and voice columns')).toBeTruthy();
  await click('Show photo and voice columns');
  expect(find('Show entry details')).toBeTruthy();
  await click('Show entry details');
  expect(find('Driver payments')).toBeUndefined();
  expect(find('Bills')).toBeUndefined();
  expect(view()).not.toContain('DEDUCTION');
  await click('View receipt B123');
  expect(openFleetMedia).toHaveBeenCalledWith(row, 'photo', false);
  await click('Play recording B123');
  expect(openFleetMedia).toHaveBeenCalledWith(
    row,
    'audio',
    false,
    expect.any(Object),
  );
  await click('Save Receipt B123');
  expect(openFleetMedia).toHaveBeenCalledWith(row, 'photo', true);
  await render('drivers');
  await click('Open driver RAM');
  expect(view()).toContain('₹3.30');
  expect(view()).toContain('NET PAID');
  expect(total()).toBe('−₹3.30');
  expect(view()).toContain('DEDUCTION');
  expect(view()).toContain('2026-11-30');
  expect(view()).toContain('2026-12-29');
  expect(loadRankBills).not.toHaveBeenCalled();
  await click('Back');
  expect(find('Open driver RAM')).toBeTruthy();
  expect(total()).toBeUndefined();
  expect(view()).not.toContain('TEST RECEIPT');
});

test('driver total subtracts deductions and tracks the filtered rows', async () => {
  loadFleet.mockResolvedValueOnce({
    ...dataset,
    rows: [
      ...dataset.rows,
      { ...row, kind: 'advance', amountPaise: 501, note: 'FUEL' },
      { ...row, kind: 'payment', amountPaise: 1109, note: 'WAGES' },
    ],
  });
  await render('drivers');
  await click('All drivers — complete table');
  expect(total()).toBe('₹12.80');
  await act(async () =>
    tree.root.findByType(TextInput).props.onChangeText('fuel'),
  );
  expect(total()).toBe('₹5.01');
  expect(view()).toContain('1 ENTRY');
  await click('Clear all filters');
  expect(total()).toBe('₹12.80');
  await click('Entry month · All months');
  await click('Select Nov 2026');
  expect(total()).toBe('−₹3.30');
});

test('reads bills only on demand and keeps each table total independent', async () => {
  await render();
  await click('All vehicles — complete table');
  expect(view()).toContain('₹85.00');
  expect(view()).not.toContain('₹81.70');
  expect(find('Overview')).toBeUndefined();
  expect(loadRankBills).not.toHaveBeenCalled();
  await render('bills');
  expect(loadRankBills).toHaveBeenCalledTimes(1);
  expect(total()).toBe('₹222.00');
  expect(view()).toContain('₹222.00');
  expect(view()).not.toContain('TEST RECEIPT');
  expect(view()).toContain('₹200.00');
  expect(view()).not.toContain('₹140.30');
  expect(view()).not.toContain('₹81.70');
  await render('drivers');
  await click('Open driver RAM');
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
  expect(total()).toBe('₹22.00');
  expect(find('Driver name · All drivers')).toBeUndefined();
  await click('Party · All parties');
  await click('Select Party · P2');
  expect(view()).toContain('1 BILL');
  expect(total()).toBe('₹11.00');
  await click('Clear all filters');
  expect(view()).toContain('5 BILLS');
  expect(total()).toBe('₹55.00');
});

test('an absent exact vehicle never falls back to all Rank bills', async () => {
  await render('bills', { vehicleNo: 'KA 1' });
  expect(view()).toContain('NO MATCHES');
  expect(total()).toBe('₹0.00');
  expect(view()).not.toContain('₹222.00');
  await click('Clear all filters');
  expect(view()).toContain('₹222.00');
  await render('bills', { vehicleNo: 'KA 12', month: '2026-11' });
  expect(total()).toBe('₹0.00');
  await render('bills', { vehicleNo: 'KA 12', month: '2026-12' });
  expect(total()).toBe('₹222.00');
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
  await click('Open vehicle KA 12');
  await act(async () =>
    tree.root.findByType(TextInput).props.onChangeText('unmatched'),
  );
  expect(view()).not.toContain('TEST RECEIPT');
  expect(total()).toBe('₹0.00');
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
  expect(total()).toBeUndefined();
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
  await click('Open vehicle KA 12');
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
  await render('drivers');
  await click('Open driver RAM');
  expect(horizontal().props.contentOffset.x).toBe(0);
  expect(vertical().props.contentOffset.y).toBe(0);
  await render('repairs');
  await click('Open vehicle KA 12');
  expect(horizontal().props.contentOffset.x).toBe(0);
});

test('a denied attachment clears rows and rejects a late refresh', async () => {
  await render('repairs');
  await click('Open vehicle KA 12');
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

test('only visible tables poll, honor remote deletes and retain filters', async () => {
  // Leave React's native status bar and async act callbacks on the same
  // immediate queue across mount, polling and teardown.
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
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
  await click('Open vehicle KA 12');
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
  await act(async () => listeners.blur());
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
  await render('bills');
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
  await click('All vehicles — complete table');
  expect(view()).toContain('3 ENTRIES');
  expect(total()).toBe('₹405.12');
  await click('Vehicle number · All vehicles');
  await click('Select KA 12');
  expect(view()).toContain('2 ENTRIES');
  expect(total()).toBe('₹405.00');
  expect(view()).not.toContain('₹0.12');
  await click('Entry month · All months');
  await click('Select Nov 2026');
  expect(total()).toBe('₹320.00');
  expect(view()).toContain('₹320.00');
  expect(view()).not.toContain('₹85.00');
  await click('Clear all filters');
  expect(view()).toContain('3 ENTRIES');
  expect(total()).toBe('₹405.12');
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

test('late results cannot restore rows after admin demotion', async () => {
  let done;
  loadFleet.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        done = resolve;
      }),
  );
  await render('repairs');
  useWorkspace.mockReturnValue({ ...admin, isAdmin: false });
  await act(async () => tree.update(<FleetScreen />));
  await act(async () => done(dataset));
  expect(view()).not.toContain('TEST RECEIPT');
  expect(tree.toJSON()).toBeNull();
});

test.each([
  ['repairs', 'vehicleNo', 'KA 12', 'KA 123', 'vehicle', 'repair'],
  ['drivers', 'driverName', 'RAM', 'RAMAN', 'driver', 'payment'],
])(
  '%s: browse by month only or tap for full history, preserving the card scope',
  async (page, field, name, other, kind, type) => {
    const record = { ...row, kind: type };
    loadFleet.mockResolvedValueOnce({
      ...dataset,
      rows: [
        record,
        { ...record, billId: 'b2', [field]: other, amountPaise: 12 },
        {
          ...record,
          billId: 'b3',
          entryDate: '2026-11-30',
          amountPaise: 32000,
        },
        {
          ...record,
          billId: 'b4',
          [field]: name.toLowerCase(),
          amountPaise: 32,
        },
        { ...record, billId: 'b5', [field]: '', amountPaise: 92 },
      ],
    });
    await render(page);
    expect(find('Open ' + kind + ' ' + name)).toBeTruthy();
    expect(find('Open ' + kind + ' ' + other)).toBeTruthy();
    await click('Browse months for ' + name);
    expect(find('Select All history')).toBeUndefined();
    expect(find('Select Dec 2026')).toBeTruthy();
    await click('Select Nov 2026');
    expect(total()).toBe('₹320.00');
    expect(view()).toContain('₹320.00');
    expect(view()).not.toContain('₹85.00');
    await click('Clear all filters');
    expect(total()).toBe('₹405.00');
    expect(view()).toContain('₹85.00');
    expect(view()).not.toContain('₹0.12');
    expect(view()).not.toContain('₹0.32');
    expect(view()).not.toContain('₹0.92');
    await click('Back');
    await click('Open ' + kind + ' ' + name);
    expect(view()).toContain('2 ENTRIES');
    expect(total()).toBe('₹405.00');
    await click('Back');
    await click('All ' + kind + 's — complete table');
    expect(view()).toContain('5 ENTRIES');
    expect(total()).toBe('₹406.36');
    expect(view()).toContain('₹0.92');
  },
);
test('an open card never widens when its last row disappears', async () => {
  await render();
  await click('Open vehicle KA 12');
  loadFleet.mockResolvedValueOnce({
    ...dataset,
    rows: [{ ...row, vehicleNo: 'KA 123', amountPaise: 99 }],
  });
  await click('Refresh Rank');
  expect(view()).not.toContain('₹0.99');
  expect(view()).not.toContain('₹85.00');
  await click('Back');
  expect(find('Open vehicle KA 123')).toBeTruthy();
  expect(find('Open vehicle KA 12')).toBeUndefined();
});

test('extra field opens an exact history and only follows its matching trip rows', async () => {
  let receive;
  mockObserve.mockImplementationOnce((_, next) => {
    receive = next;
    next([]);
    return () => {};
  });
  const goBack = jest.fn();
  await render('repairs', { entity: 'KA 12' }, { goBack });
  expect(view()).toContain('₹85.00');
  const saved = {
    ...row,
    entryId: 'id_repair',
    billId: 'trip:id_repair',
    billNumber: 'TRIP ID',
    amountPaise: 12345,
  };
  await act(async () =>
    receive([
      saved,
      {
        ...saved,
        entryId: 'other_repair',
        vehicleNo: 'KA 123',
        amountPaise: 9999,
      },
    ]),
  );
  expect(view()).toContain('₹123.45');
  expect(total()).toBe('₹208.45');
  expect(view()).not.toContain('₹99.99');
  await click('Back');
  expect(goBack).toHaveBeenCalledTimes(1);
  await render('bills');
  expect(view()).not.toContain('₹123.45');
});
