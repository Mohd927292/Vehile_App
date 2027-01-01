import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { NativeModules, Text } from 'react-native';
import { latestRelease } from '../src/services/tripRelease';
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('../src/hooks/useTheme', () => ({
  useTheme: () => ({ colors: {} }),
}));
jest.mock('../src/services/tripRelease', () => ({ latestRelease: jest.fn() }));
const update = jest.fn();
NativeModules.TripUpdates = { enabled: true, code: 11, version: '2.0', update };
const Panel = require('../src/components/UpdatePanel').default;
const release = {
  build: 12,
  version: '2.0.1',
  bytes: 67523000,
  sha256: 'af'.repeat(32),
};
let tree;
const view = () =>
  tree.root
    .findAllByType(Text)
    .map(el => [el.props.children].flat().join(''))
    .join(' ');
const mount = () =>
  act(async () => {
    tree = renderer.create(<Panel />);
  });
const click = async label =>
  act(async () => {
    await tree.root
      .findAll(
        button =>
          button.props.accessibilityLabel === label &&
          typeof button.props.onPress === 'function',
      )[0]
      .props.onPress();
  });
beforeEach(() => {
  latestRelease.mockReset();
  update.mockReset();
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});
it('can check again after an offline launch without blocking the screen', async () => {
  latestRelease
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(null);
  await mount();
  expect(view()).toContain('CHECK FOR UPDATES');
  await click('Check for updates');
  expect(view()).toContain('UP TO DATE');
  expect(update.mock.calls.map(x => x[0])).toEqual(['cleanup']);
});
it('offers an unmetered download first and stops checking when postponed', async () => {
  jest.useFakeTimers();
  latestRelease.mockResolvedValue(release);
  update.mockResolvedValueOnce('wifi').mockResolvedValueOnce('later');
  await mount();
  expect(update).toHaveBeenCalledWith(
    'auto',
    12,
    release.sha256,
    release.bytes,
  );
  expect(view()).toContain('USE MOBILE DATA');
  await click('Later');
  await act(async () => {
    jest.advanceTimersByTime(20000);
  });
  expect(update.mock.calls.map(x => x[0])).toEqual(['auto', 'later']);
});
it('never opens installation until the user asks, even when already downloaded', async () => {
  latestRelease.mockResolvedValue(release);
  update.mockResolvedValueOnce('ready').mockResolvedValueOnce('permission');
  await mount();
  expect(update).toHaveBeenCalledTimes(1);
  await click('Install');
  expect(view()).toContain('ALLOW UPDATES');
  expect(update).toHaveBeenLastCalledWith(
    'install',
    12,
    release.sha256,
    release.bytes,
  );
});
