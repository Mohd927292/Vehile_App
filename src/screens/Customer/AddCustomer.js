import { uppercaseBusinessRecord } from '../../utils/uppercase';
import Text from '../../components/AppText';
import Alert from '../../components/AppAlert';
import { TextInput, Button, Appbar } from '../../components/AppPaper';
import { referenceCache } from '../../services/referenceCache';
import { workspaceCollection, assertWritableWorkspace } from '../../services/workspace';
import React, { useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { Provider as PaperProvider } from 'react-native-paper';
import { useNavigation, useRoute } from '@react-navigation/native';
import { addDoc, serverTimestamp, query, where, limit, getDocs } from '@react-native-firebase/firestore';
import { useTheme } from '../../hooks/useTheme';
import { usePaperTheme } from '../../hooks/usePaperTheme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { normalizeCustomerName, validateCustomerInput } from '../../utils/customerValidation';

const AddCustomer = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const paperTheme = usePaperTheme();
  const insets = useSafeAreaInsets();
  const savingRef = useRef(false);
  const { colors } = useTheme();
  const prefilledName = (route.params?.customerName || '').toUpperCase();
  const [customerData, setCustomerData] = useState({
    msName: prefilledName,
    msnamelower: prefilledName.toLowerCase(),
    address1: '',
    address2: '',
    gstin: '',
    phoneNo: '',
    email: '',
  });

  const handleInputChange = (field, value) => {
    setCustomerData(prev => ({
      ...prev,
      [field]: value.toUpperCase(),
    }));
  };

  const [isSaving, setIsSaving] = useState(false);

  const handleSaveCustomer = async () => {
    if (savingRef.current) return; // Prevent multiple submissions
    
    const validationError = validateCustomerInput(customerData);
    if (validationError) {
      Alert.alert('Check customer', validationError);
      return;
    }
  

    try {
      savingRef.current = true;
      setIsSaving(true);
      assertWritableWorkspace();
      const name = normalizeCustomerName(customerData.msName).toUpperCase();
      const customersRef = workspaceCollection('customers');
      const existing = await getDocs(query(customersRef, where('msnamelower', '==', name.toLowerCase()), limit(1)));
      if (!existing.empty) {
        Alert.alert('Customer already exists', 'Choose the existing customer or use a different name.');
        return;
      }
      
      // Save customer data to Firestore
      const customerDataToSave = uppercaseBusinessRecord({
        msName: name,
        msnamelower: name.toLowerCase(),
        address1: customerData.address1.trim(),
        address2: customerData.address2?.trim() || '',
        gstin: customerData.gstin.trim().toUpperCase(),
        phoneNo: customerData.phoneNo.trim(),
        email: customerData.email?.trim() || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      
      await addDoc(customersRef, customerDataToSave);
      referenceCache.invalidate();
      
      if (navigation.isFocused()) navigation.goBack();
    } catch (error) {
      console.error('Error saving customer:', error);
      if (navigation.isFocused()) Alert.alert(
        'Error', 
        error.message || 'Failed to save customer. Please try again.'
      );
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <PaperProvider theme={paperTheme}>
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.background }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        <Appbar.Header style={[styles.appbar, { backgroundColor: colors.surface }]} elevated>
          <Appbar.BackAction disabled={isSaving} onPress={() => navigation.goBack()} />
          <Appbar.Content title="Add Customer" titleStyle={[styles.appbarTitle, { color: colors.text }]} />
        </Appbar.Header>

        <ScrollView
          style={styles.form}
          contentContainerStyle={styles.formContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={[styles.formCard, { backgroundColor: colors.background , borderColor:colors.border}]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Customer Details</Text>

            <TextInput
              editable={!isSaving}
              label="M/s Name *"
              value={customerData.msName}
              onChangeText={(value) => handleInputChange('msName', value)}
              placeholder="Enter company name"
              autoCapitalize="characters"
                            mode="outlined"
              style={[styles.input, {backgroundColor:colors.surface}]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />

            <TextInput
              editable={!isSaving}
              label="Address 1 "
              value={customerData.address1}
              onChangeText={(value) => handleInputChange('address1', value)}
              placeholder="Enter address line 1"
              
              autoCapitalize="characters"
              multiline
              mode="outlined"
              style={[styles.input, styles.multilineInput,{backgroundColor:colors.surface}]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />

            <TextInput
              editable={!isSaving}
              label="Address 2"
              value={customerData.address2}
              onChangeText={(value) => handleInputChange('address2', value)}
              placeholder="Enter address line 2"
              autoCapitalize="characters"
              multiline
              mode="outlined"
              style={[styles.input, styles.multilineInput,{backgroundColor:colors.surface}]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />

            <TextInput
              editable={!isSaving}
              label="GSTIN "
              value={customerData.gstin}
              onChangeText={(value) => handleInputChange('gstin', value)}
              placeholder="Enter GSTIN"
              autoCapitalize="characters"
              mode="outlined"
              style={[styles.input,{backgroundColor:colors.surface}]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />

            <TextInput
              editable={!isSaving}
              label="Phone No "
              value={customerData.phoneNo}
              onChangeText={(value) => handleInputChange('phoneNo', value)}
              placeholder="10-digit number"
              keyboardType="phone-pad"
              mode="outlined"
              style={[styles.input,{backgroundColor:colors.surface}]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />

            <TextInput
              editable={!isSaving}
              label="Email (Optional)"
              value={customerData.email}
              onChangeText={(value) => handleInputChange('email', value)}
              placeholder="Enter email address"
              keyboardType="email-address"
              autoCapitalize="none"
              mode="outlined"
              style={[styles.input,{backgroundColor:colors.surface}]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />
          </View>
        </ScrollView>

        <Button
          mode="contained"
          onPress={handleSaveCustomer}
          disabled={isSaving}
          loading={isSaving}
          style={[styles.saveButton, { marginBottom: insets.bottom + 12 }]}
          contentStyle={styles.saveButtonContent}
          buttonColor={colors.primary}
        >
          Save Customer
        </Button>
      </KeyboardAvoidingView>
    </PaperProvider>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  appbar: {
    elevation: 2,
  },
  appbarTitle: {
    fontWeight: '700',
  },
  form: {
    flex: 1,
  },
  formContent: {
    padding: 16,
    paddingBottom: 28,
  },
  formCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 14,
  },
  input: {
    marginBottom: 12,
    
  },
  multilineInput: {
    minHeight: 54,
  },
  saveButton: {
    marginHorizontal: 16,
    marginBottom: 18,
    borderRadius: 14,
    elevation: 3,
  },
  saveButtonContent: {
    height: 52,
  },
});

export default AddCustomer;
