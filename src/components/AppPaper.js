import React from 'react';
import * as Paper from 'react-native-paper';
import { uppercaseChildren, uppercaseInputProps, uppercaseText } from '../utils/uppercaseText';

const textComponent = Component => {
  const Uppercase = React.forwardRef(({ children, ...props }, ref) => (
    <Component {...props} ref={ref} accessibilityLabel={uppercaseText(props.accessibilityLabel)}>
      {uppercaseChildren(children)}
    </Component>
  ));
  Uppercase.displayName = `Uppercase${Component?.displayName || 'PaperText'}`;
  return Uppercase;
};
export const Text = textComponent(Paper.Text);
export const Title = textComponent(Paper.Title);
export const Paragraph = textComponent(Paper.Paragraph);
export const Button = textComponent(Paper.Button);
export const TextInput = React.forwardRef((props, ref) => (
  <Paper.TextInput {...uppercaseInputProps(props)} ref={ref} />
));
TextInput.displayName = 'UppercasePaperTextInput';
TextInput.Icon = Paper.TextInput?.Icon;
TextInput.Affix = Paper.TextInput?.Affix;
const NativeAppbarContent = Paper.Appbar?.Content;
const AppbarContent = props => (
  <NativeAppbarContent {...props} title={uppercaseText(props.title)} subtitle={uppercaseText(props.subtitle)} />
);
export const Appbar = { ...Paper.Appbar, Content: AppbarContent };
export const Dialog = textComponent(Paper.Dialog);
Dialog.Title = textComponent(Paper.Dialog?.Title);
Dialog.Content = Paper.Dialog?.Content;
Dialog.Actions = Paper.Dialog?.Actions;
Dialog.ScrollArea = Paper.Dialog?.ScrollArea;
