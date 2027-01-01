import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { NativeModules } from 'react-native';
import Alert from '../src/components/AppAlert';
import { validateExtras } from '../src/services/tripExtras';

jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../src/hooks/useTheme', () => ({
  useTheme: () => ({ colors: {} }),
}));
jest.mock('../src/components/AppAlert', () => ({ alert: jest.fn() }));
jest.mock('@react-native-firebase/auth', () => ({}));
jest.mock('@react-native-firebase/firestore', () => ({}));
jest.mock('../src/services/workspace', () => ({}));
const choosePhoto = jest.fn();
const cancel = jest.fn();
NativeModules.FleetCapture = { choosePhoto, cancel };
const {
  default: ExtraMedia,
  photoBudget,
} = require('../src/screens/Fleet/ExtraMedia');

const audio = { mime: 'audio/mp4', chars: 2800000 };
const photo = { mime: 'image/jpeg', chars: 1400000 };
const line = (kind, media) => ({
  kind,
  amount: '45',
  entryDate: '2027-01-01',
  media,
});
let tree;
const change = jest.fn();
const busy = jest.fn();
const pressAdd = () =>
  tree.root.findByProps({ accessibilityLabel: 'Add photo' }).props.onPress();

async function mount(extras) {
  await act(async () => {
    tree = renderer.create(
      <ExtraMedia
        value={extras.driver?.media}
        slot="driver"
        extras={extras}
        onChange={change}
        onBusy={busy}
        color="#234567"
      />,
    );
  });
}
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.clearAllMocks();
});

test('two maximum-sized prepared photos and two full voice notes fit one save in either order', () => {
  const extras = {
    repair: line('repair', { audio, photo }),
    driver: line('advance', { audio, photo }),
  };
  for (const slot of ['repair', 'driver']) {
    expect(photoBudget({}, slot)).toBe(1050000);
    expect(photoBudget(extras, slot)).toBe(1050000);
  }
  expect(validateExtras(extras, true)).toBe('');
});

test('the native picker receives the remaining space even for larger legacy drafts', async () => {
  const large = { ...photo, chars: 2300000 };
  const extras = {
    repair: line('repair', { photo: large, audio }),
    driver: line('payment', { audio }),
  };
  const prepared = { data: 'YWFh', mime: 'image/jpeg' };
  choosePhoto.mockResolvedValueOnce(prepared);
  await mount(extras);
  await act(async () => {
    await pressAdd();
  });
  expect(choosePhoto).toHaveBeenCalledWith(expect.any(String), 375000);
  expect(change).toHaveBeenCalledWith({ photo: prepared, audio });
  expect(busy.mock.calls).toEqual([[true], [false]]);
  expect(Alert.alert).not.toHaveBeenCalled();
});

test('a full old draft keeps its existing media and explains what needs room', async () => {
  await mount({
    repair: line('repair', { photo: { ...photo, chars: 5600000 }, audio }),
  });
  await act(async () => {
    await pressAdd();
  });
  expect(Alert.alert).toHaveBeenCalledWith(
    'Trip attachments full',
    expect.any(String),
  );
  expect(choosePhoto).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
  expect(busy).toHaveBeenLastCalledWith(false);
});

test('leaving the form during image preparation cannot attach it to another entry', async () => {
  let complete;
  choosePhoto.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  );
  await mount({});
  let pending;
  await act(async () => {
    pending = pressAdd();
  });
  await act(async () => tree.unmount());
  tree = null;
  complete({ data: 'YWFh', mime: 'image/jpeg' });
  await pending;
  expect(cancel).toHaveBeenCalledWith(choosePhoto.mock.calls[0][0]);
  expect(change).not.toHaveBeenCalled();
  expect(busy).toHaveBeenLastCalledWith(false);
});

test('cancel and decode errors never overwrite the current note', async () => {
  await mount({ driver: line('payment', { audio }) });
  choosePhoto
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error('Cannot read this photo.'));
  await act(async () => {
    await pressAdd();
  });
  expect(Alert.alert).not.toHaveBeenCalled();
  await act(async () => {
    await pressAdd();
  });
  expect(Alert.alert).toHaveBeenCalledWith(
    'Photo unavailable',
    'Cannot read this photo.',
  );
  expect(change).not.toHaveBeenCalled();
  expect(busy).toHaveBeenLastCalledWith(false);
});
