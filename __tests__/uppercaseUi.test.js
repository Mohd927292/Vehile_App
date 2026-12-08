import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text, TextInput, Alert } from 'react-native';
import AppText from '../src/components/AppText';
import AppTextInput from '../src/components/AppTextInput';
import AppAlert from '../src/components/AppAlert';
import { TextInput as PaperInput } from '../src/components/AppPaper';

jest.mock('react-native-paper', () => {
  const R = require('react');
  const Native = require('react-native');
  return { Text: Native.Text, TextInput: R.forwardRef((props, ref) => <Native.TextInput {...props} ref={ref} />) };
});

let tree;
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.restoreAllMocks();
});

test('rendered labels and nested historical data are uppercase without changing identity props', async () => {
  await act(async () => { tree = renderer.create(<AppText nativeID="CaseSensitiveId">Driver: <Text>Old Mixed Name</Text>{0}</AppText>); });
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('DRIVER: ');
  expect(json).toContain('OLD MIXED NAME');
  expect(json).toContain('CaseSensitiveId');
});

test.each([AppTextInput, PaperInput])('typed and pasted text, displayed legacy values and placeholders are uppercase', async Component => {
  const change = jest.fn();
  await act(async () => { tree = renderer.create(<Component value="Old value" placeholder="Type here" label="From location" onChangeText={change} />); });
  const input = tree.root.findByType(TextInput);
  expect(input.props.value).toBe('OLD VALUE');
  expect(input.props.placeholder).toBe('TYPE HERE');
  expect(input.props.label).toBe('FROM LOCATION');
  input.props.onChangeText('Gate a\nsecond Floor 42');
  expect(change).toHaveBeenCalledWith('GATE A\nSECOND FLOOR 42');
});

test('native alerts uppercase their text and preserve action callbacks', () => {
  const show = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const callback = jest.fn();
  AppAlert.alert('Save failed', 'Please retry', [{ text: 'Retry', onPress: callback }]);
  expect(show).toHaveBeenCalledWith('SAVE FAILED', 'PLEASE RETRY', [{ text: 'RETRY', onPress: callback }], undefined);
});
