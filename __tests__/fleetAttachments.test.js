import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { NativeModules, TouchableOpacity, Text, Image } from 'react-native';
import FleetAttachments, {
  createPreviewQueue,
} from '../src/screens/Fleet/FleetAttachments';
import { openFleetMedia } from '../src/services/fleet';

jest.mock('../src/services/fleet', () => ({ openFleetMedia: jest.fn() }));
jest.mock('../src/components/AppAlert', () => ({ alert: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
let tree, active, previews, onDenied;
const rows = [{ billNumber: 'A' }, { billNumber: 'B' }];
function cells(kind = 'audio', visible = true) {
  return rows.map(row => (
    <FleetAttachments
      key={row.billNumber}
      row={row}
      kind={kind}
      tint="#006D64"
      active={active}
      onDenied={onDenied}
      borderColor="#dddddd"
      previews={previews}
      visible={visible}
    />
  ));
}
const render = async (...args) =>
  act(async () => {
    if (tree) tree.update(cells(...args));
    else tree = renderer.create(cells(...args));
  });
const press = label =>
  tree.root
    .findAllByType(TouchableOpacity)
    .find(el => el.props.accessibilityLabel === label)
    .props.onPress();
const advance = ms =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });
const snapshot = (position, playing = true) => ({
  position,
  playing,
  duration: 12500,
  finished: false,
});
const control = jest.fn();
const prior = NativeModules.FleetFiles;
beforeEach(() => {
  jest.useFakeTimers();
  active = { current: null };
  onDenied = jest.fn();
  previews = createPreviewQueue();
  NativeModules.FleetFiles = { controlVoice: control };
  control.mockResolvedValue(null);
  openFleetMedia.mockReset().mockResolvedValue(snapshot(0));
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = null;
  NativeModules.FleetFiles = prior;
  jest.clearAllMocks();
  jest.useRealTimers();
});
test('quick play, pause, resume, seek and swap leave one active recording and no stale poll', async () => {
  await render();
  await act(async () => press('Play recording A'));
  const id = active.current.id;
  control.mockResolvedValueOnce(snapshot(1150));
  await advance(225);
  expect(control).toHaveBeenCalledWith(id, 'progress', 0);
  expect(
    tree.root
      .findAllByType(Text)
      .some(el => [el.props.children].flat().join('').includes('0:01 / 0:12')),
  ).toBe(true);
  control.mockResolvedValueOnce(snapshot(1200, false));
  await act(async () => press('Pause recording A'));
  await advance(1500);
  expect(control).toHaveBeenCalledTimes(2);
  control.mockResolvedValueOnce(snapshot(1200));
  await act(async () => press('Play recording A'));
  expect(control).toHaveBeenCalledWith(id, 'resume', 0);
  expect(openFleetMedia).toHaveBeenCalledTimes(1);
  const slider = tree.root
    .findAllByType(TouchableOpacity)
    .find(el => el.props.accessibilityLabel === 'Recording position A');
  control.mockResolvedValueOnce(snapshot(6200));
  await act(async () =>
    slider.props.onAccessibilityAction({
      nativeEvent: { actionName: 'increment' },
    }),
  );
  expect(control).toHaveBeenCalledWith(id, 'seek', 6200);
  await act(async () => press('Play recording B'));
  expect(control).toHaveBeenCalledWith(id, 'stop', 0);
  const second = active.current.id;
  expect(second).not.toBe(id);
  await act(async () => tree.unmount());
  expect(control).toHaveBeenCalledWith(second, 'stop', 0);
  expect(active.current).toBeNull();
});
test('late download cannot replace the selected voice', async () => {
  let finish;
  openFleetMedia.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  await render();
  await act(async () => {
    press('Play recording A');
  });
  const request = openFleetMedia.mock.calls[0][3];
  await act(async () => press('Play recording B'));
  expect(request.current()).toBe(false);
  await act(async () => {
    finish(snapshot(1200));
  });
  expect(active.current.id).not.toBe(request.id);
  expect(
    tree.root
      .findAllByType(TouchableOpacity)
      .filter(x => x.props.accessibilityLabel.startsWith('Pause recording'))
      .map(x => x.props.accessibilityLabel),
  ).toEqual(['Pause recording B']);
});
test('visible photos load once, hidden photos are skipped and one unavailable image keeps its tap action', async () => {
  await render('photo', false);
  await advance(500);
  expect(openFleetMedia).not.toHaveBeenCalled();
  openFleetMedia
    .mockResolvedValueOnce('data:image/jpeg;base64,aGVsbG8=')
    .mockRejectedValueOnce(new Error('offline'));
  await render('photo');
  await advance(205);
  expect(tree.root.findAllByType(Image)).toHaveLength(1);
  expect(openFleetMedia).toHaveBeenCalledTimes(2);
  await act(async () => press('View receipt B'));
  expect(openFleetMedia).toHaveBeenLastCalledWith(rows[1], 'photo', false);
  await render('photo', false);
  await render('photo', true);
  await advance(190);
  expect(openFleetMedia).toHaveBeenCalledTimes(4);
});
test('scrolling a photo out immediately cancels the pending work, denial hides access', async () => {
  await render('photo');
  await render('photo', false);
  await advance(300);
  expect(openFleetMedia).not.toHaveBeenCalled();
  openFleetMedia.mockRejectedValueOnce(
    Object.assign(new Error('denied'), { status: 403 }),
  );
  await render('photo');
  await advance(200);
  expect(onDenied).toHaveBeenCalledTimes(1);
});
