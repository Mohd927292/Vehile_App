import React from 'react';
import { Text } from 'react-native';
import { uppercaseChildren, uppercaseText } from '../utils/uppercaseText';

/**
 * @param {import('react-native').TextProps} props
 * @param {React.ForwardedRef<import('react-native').Text>} ref
 */
function UppercaseText({ children, style, ...props }, ref) {
  return (
  <Text {...props} ref={ref} accessibilityLabel={uppercaseText(props.accessibilityLabel)}
    style={[style, { textTransform: 'uppercase' }]}>
    {uppercaseChildren(children)}
  </Text>
);
}
const AppText = React.forwardRef(UppercaseText);
AppText.displayName = 'AppText';
export default AppText;
