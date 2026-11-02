import { Alert } from 'react-native';
import { uppercaseText } from '../utils/uppercaseText';

const AppAlert = {
  alert(title, message, buttons, options) {
    return Alert.alert(uppercaseText(title), uppercaseText(message),
      (buttons || [{ text: 'OK' }]).map(button => ({
        ...button, text: uppercaseText(button.text),
      })), options);
  },
};
export default AppAlert;
