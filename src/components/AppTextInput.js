import React from 'react';
import { TextInput } from 'react-native';
import { uppercaseInputProps } from '../utils/uppercaseText';

const AppTextInput = React.forwardRef((props, ref) => (
  <TextInput {...uppercaseInputProps(props)} ref={ref} />
));
AppTextInput.displayName = 'AppTextInput';
export default AppTextInput;
