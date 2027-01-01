import React from 'react';

export const uppercaseText = value =>
  typeof value === 'string' ? value.toUpperCase() : value;

// Only rendered content is transformed. IDs, callbacks and other element props
// retain their original identity and values.
export const uppercaseChildren = children =>
  React.Children.map(children, child => {
    if (typeof child === 'string') return child.toUpperCase();
    if (React.isValidElement(child) && child.props.children !== undefined)
      return React.cloneElement(child, {}, uppercaseChildren(child.props.children));
    return child;
  });

export const uppercaseInputProps = props => ({
  ...props,
  value: uppercaseText(props.value),
  defaultValue: uppercaseText(props.defaultValue),
  placeholder: uppercaseText(props.placeholder),
  label: uppercaseText(props.label),
  accessibilityLabel: uppercaseText(props.accessibilityLabel),
  autoCapitalize: 'characters',
  autoCorrect: false,
  onChangeText: props.onChangeText
    ? value => props.onChangeText(uppercaseText(value))
    : undefined,
});
