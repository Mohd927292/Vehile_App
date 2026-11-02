import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Portal } from 'react-native-paper';
import { Keyboard, FlatList, TextInput, TouchableOpacity } from 'react-native';
import AutoSuggestInput, {
  suggestionPlacement,
} from '../src/components/AutoSuggestInput';

jest.mock('../src/hooks/useTheme', () => ({
  useTheme: () => ({ colors: {} }),
}));
jest.mock('react-native', () => {
  const R = require('react');
  const listeners = new Map();
  return {
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    ActivityIndicator: 'ActivityIndicator',
    StyleSheet: { create: x => x, absoluteFill: {} },
    useWindowDimensions: () => ({ width: 400, height: 800 }),
    FlatList: props =>
      R.createElement(
        'List',
        null,
        props.data.map((item, index) =>
          R.createElement(
            R.Fragment,
            { key: item.id },
            props.renderItem({ item, index }),
          ),
        ),
      ),
    View: R.forwardRef((props, ref) => {
      R.useImperativeHandle(ref, () => ({
        measureInWindow: callback =>
          props.pointerEvents === 'box-none'
            ? callback(0, 0, 400, 800)
            : callback(16, 100, 368, 56),
      }));
      return R.createElement('View', props);
    }),
    Keyboard: {
      metrics: () => undefined,
      dismiss: jest.fn(),
      addListener: (name, callback) => {
        listeners.set(name, callback);
        return { remove: () => listeners.delete(name) };
      },
      emit: (name, event) => listeners.get(name)?.(event),
    },
  };
});
jest.mock('react-native-paper', () => {
  const ReactModule = require('react');
  const { TextInput: NativeInput, Text } = require('react-native');
  return {
    Text,
    Portal: ({ children }) => children,
    TextInput: ReactModule.forwardRef((props, ref) => {
      ReactModule.useImperativeHandle(ref, () => ({
        blur: () => props.onBlur?.(),
      }));
      return ReactModule.createElement(NativeInput, props);
    }),
  };
});

let tree;
const base = {
  label: 'Destination',
  value: 'Al',
  onChangeText: jest.fn(),
  onSuggestionSelect: jest.fn(),
};
const render = async props => {
  await act(async () => {
    tree = renderer.create(<AutoSuggestInput {...base} {...props} />);
  });
};
const focus = async () => {
  await act(async () => tree.root.findByType(TextInput).props.onFocus({}));
  await act(async () => {
    tree.root
      .findAllByType('View')
      .filter(node => node.props.pointerEvents === 'box-none')
      .forEach(node => node.props.onLayout?.());
  });
};
beforeEach(() => jest.useFakeTimers());
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.clearAllMocks();
  jest.useRealTimers();
});

test('does not fetch or reopen a restored field until it receives focus', async () => {
  const fetch = jest.fn().mockResolvedValue([{ id: 'a', label: 'Alpha' }]);
  await render({ getSuggestions: fetch });
  expect(fetch).not.toHaveBeenCalled();
  await focus();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(
    tree.root.findByType(FlatList).props.showsVerticalScrollIndicator,
  ).toBe(true);
});

test('hiding keyboard closes the list and rejects a late network response', async () => {
  let resolve;
  const fetch = jest.fn(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  const onBlur = jest.fn();
  await render({ getSuggestions: fetch, onBlur });
  await focus();
  await act(async () => Keyboard.emit('keyboardDidHide'));
  await act(async () => jest.advanceTimersByTime(200));
  expect(onBlur).not.toHaveBeenCalled();
  await act(async () => resolve([{ id: 'a', label: 'Alpha' }]));
  expect(tree.root.findAllByType(FlatList)).toHaveLength(0);
});

test('choosing a suggestion does not validate the incomplete typed prefix', async () => {
  const onBlur = jest.fn(),
    onSuggestionSelect = jest.fn();
  await render({
    getSuggestions: () => Promise.resolve([{ id: 'a', label: 'Alpha' }]),
    onBlur,
    onSuggestionSelect,
  });
  await focus();
  const choice = tree.root
    .findAllByType(TouchableOpacity)
    .find(node => node.props.accessibilityLabel === 'Use ALPHA');
  await act(async () => {
    choice.props.onPressIn();
    choice.props.onPress();
  });
  await act(async () => jest.advanceTimersByTime(200));
  expect(onSuggestionSelect).toHaveBeenCalledWith({ id: 'a', label: 'ALPHA' });
  expect(onBlur).not.toHaveBeenCalled();
  expect(tree.root.findAllByType(FlatList)).toHaveLength(0);
});

test('dragging the form dismisses the portal and cancels pending results', async () => {
  const props = {
    getSuggestions: () => Promise.resolve([{ id: 'a', label: 'Alpha' }]),
    dismissSignal: 0,
  };
  await render(props);
  await focus();
  await act(async () =>
    tree.update(<AutoSuggestInput {...base} {...props} dismissSignal={1} />),
  );
  expect(tree.root.findAllByType(FlatList)).toHaveLength(0);
});

test('final field opens upwards above the keyboard with an explicitly bounded list', () => {
  const layout = suggestionPlacement(
    { x: 16, y: 460, width: 368, height: 56 },
    { x: 0, y: 24, width: 400, height: 776 },
    540,
    30,
  );
  expect(layout).toEqual({ left: 16, top: 192, width: 368, height: 240 });
  expect(layout.top + layout.height).toBeLessThan(460 - 24);
});

test('position accounts for safe area, narrow screen and fully hidden field', () => {
  const viewport = { x: 0, y: 24, width: 320, height: 600 };
  expect(
    suggestionPlacement(
      { x: 300, y: 50, width: 400, height: 50 },
      viewport,
      450,
      2,
    ),
  ).toEqual({ left: 8, top: 80, width: 304, height: 104 });
  expect(
    suggestionPlacement(
      { x: 16, y: 700, width: 300, height: 50 },
      viewport,
      450,
      20,
    ),
  ).toBeNull();
});

test('typing preserves the portal and matching choices while refreshing, and removes nonmatching choices immediately', async () => {
  let complete;
  const fetch = jest
    .fn()
    .mockResolvedValueOnce([
      { id: 'a', label: 'Alpha' },
      { id: 'b', label: 'Alpine' },
    ])
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          complete = resolve;
        }),
    );
  await render({ getSuggestions: fetch });
  await focus();
  const portal = tree.root.findByType(Portal);
  await act(async () => {
    tree.root.findByType(TextInput).props.onChangeText('ALPH');
    tree.update(
      <AutoSuggestInput {...base} value="ALPH" getSuggestions={fetch} />,
    );
  });
  expect(tree.root.findByType(Portal)).toBe(portal);
  expect(tree.root.findByType(FlatList).props.data.map(row => row.id)).toEqual([
    'a',
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTime(180));
  expect(fetch).toHaveBeenLastCalledWith('ALPH');
  expect(tree.root.findByType(FlatList).props.data.map(row => row.id)).toEqual([
    'a',
  ]);
  await act(async () => complete([{ id: 'a', label: 'Alpha' }]));
  expect(tree.root.findByType(Portal)).toBe(portal);
  await act(async () => {
    tree.root.findByType(TextInput).props.onChangeText('Z');
    tree.update(
      <AutoSuggestInput {...base} value="Z" getSuggestions={fetch} />,
    );
  });
  expect(tree.root.findAllByType(FlatList)).toHaveLength(0);
  expect(tree.root.findByType(Portal)).toBe(portal);
});
