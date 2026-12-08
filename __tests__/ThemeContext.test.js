import React, { useContext } from 'react';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeContext, ThemeProvider } from '../src/theme/ThemeContext';

jest.mock('react-native', () => ({ useColorScheme: () => 'light' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn().mockResolvedValue(undefined),
}));
let theme, tree;
function Probe() {
  theme = useContext(ThemeContext);
  return null;
}
const mount = async () => {
  await act(async () => {
    tree = renderer.create(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
  });
};
beforeEach(() => {
  jest.clearAllMocks();
  AsyncStorage.getItem.mockResolvedValue(null);
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
});

test('saved theme is hydrated before ready and persists while child surfaces change', async () => {
  let resolve;
  AsyncStorage.getItem.mockReturnValue(
    new Promise(done => {
      resolve = done;
    }),
  );
  await mount();
  expect(theme.ready).toBe(false);
  await act(async () => resolve('dark'));
  expect(theme.ready).toBe(true);
  expect(theme.isDark).toBe(true);
  await act(async () =>
    tree.update(
      <ThemeProvider>
        <Probe key="home" />
      </ThemeProvider>,
    ),
  );
  expect(theme.isDark).toBe(true);
  expect(AsyncStorage.getItem).toHaveBeenCalledTimes(1);
});

test('rapid toggles use the latest state and persist their final order', async () => {
  await mount();
  await act(async () => {
    theme.toggleTheme();
    await theme.toggleTheme();
  });
  expect(theme.isDark).toBe(false);
  expect(AsyncStorage.setItem.mock.calls).toEqual([
    ['theme', 'dark'],
    ['theme', 'light'],
  ]);
});

test('a delayed saved preference cannot overwrite a newer toggle', async () => {
  let resolve;
  AsyncStorage.getItem.mockReturnValue(
    new Promise(done => {
      resolve = done;
    }),
  );
  await mount();
  await act(async () => theme.toggleTheme());
  await act(async () => resolve('light'));
  expect(theme.ready).toBe(true);
  expect(theme.isDark).toBe(true);
});
