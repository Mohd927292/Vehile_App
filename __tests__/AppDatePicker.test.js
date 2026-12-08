import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TouchableOpacity } from 'react-native';
import AppDatePicker from '../src/components/AppDatePicker';

jest.mock('../src/hooks/useTheme', () => ({ useTheme: () => ({ colors: {} }) }));
let tree;
const press = label => tree.root.findAllByType(TouchableOpacity).find(node => node.props.accessibilityLabel === label);
afterEach(async () => { if (tree) await act(async () => tree.unmount()); tree = null; });

test('month and year selectors support a leap-day selection with native-compatible callbacks', async () => {
  const change = jest.fn();
  await act(async () => { tree = renderer.create(<AppDatePicker value={new Date(2026, 1, 28)} onChange={change} />); });
  await act(async () => press('CHOOSE YEAR').props.onPress());
  await act(async () => press('2028').props.onPress());
  await act(async () => press('29').props.onPress());
  const ok = tree.root.findAllByType(TouchableOpacity).find(node => node.props.children?.props?.children === 'OK');
  await act(async () => ok.props.onPress());
  expect(change).toHaveBeenCalledWith(expect.objectContaining({ type: 'set' }), new Date(2028, 1, 29));
});

test('range bounds disable out-of-range days and dismiss returns no accidental selection', async () => {
  const change = jest.fn();
  await act(async () => { tree = renderer.create(<AppDatePicker value={new Date(2026, 10, 10)} minimumDate={new Date(2026, 10, 10)} maximumDate={new Date(2026, 10, 20)} onChange={change} />); });
  expect(press('9').props.disabled).toBe(true);
  expect(press('21').props.disabled).toBe(true);
  expect(press('15').props.disabled).toBe(false);
  const cancel = tree.root.findAllByType(TouchableOpacity).find(node => node.props.children?.props?.children === 'CANCEL');
  await act(async () => cancel.props.onPress());
  expect(change).toHaveBeenCalledWith(expect.objectContaining({ type: 'dismissed' }));
});
