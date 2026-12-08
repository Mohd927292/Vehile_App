import { uppercaseBusinessRecord } from '../../utils/uppercase';
import Text from '../../components/AppText';
import Alert from '../../components/AppAlert';
import { TextInput, Button, Appbar } from '../../components/AppPaper';
import { referenceCache } from '../../services/referenceCache';
import { workspaceCollection, assertWritableWorkspace } from '../../services/workspace';
import React, { useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';

import { Provider as PaperProvider } from 'react-native-paper';
import { useNavigation, useRoute } from '@react-navigation/native';
import { doc, updateDoc, serverTimestamp, getDocs, query, where, limit } from '@react-native-firebase/firestore';
import { useTheme } from '../../hooks/useTheme';
import { usePaperTheme } from '../../hooks/usePaperTheme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { normalizeCustomerName, validateCustomerInput } from '../../utils/customerValidation';
import { partyKey } from '../../utils/tripData';

const EditCustomer = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const paperTheme = usePaperTheme();
  const insets = useSafeAreaInsets();
  const savingRef = useRef(false);
  const customer = route.params?.customer;
  const {colors} = useTheme();
  

  const initialCustomerData = useMemo(() => uppercaseBusinessRecord({
    msName: customer?.msName || '',
    msnamelower: customer?.msnamelower || (customer?.msName ? customer.msName.toLowerCase() : ''),
    address1: customer?.address1 || '',
    address2: customer?.address2 || '',
    gstin: customer?.gstin || '',
    phoneNo: customer?.phoneNo || '',
    email: customer?.email || '',
  }), [customer]);

  const [customerData, setCustomerData] = useState(initialCustomerData);
  const [isSaving, setIsSaving] = useState(false);

  const handleInputChange = (field, value) => {
    setCustomerData(prev => ({
      ...prev,
      [field]: value.toUpperCase(),
    }));
  };

  const handleUpdateCustomer = async () => {
    if (savingRef.current) return;

    if (!customer?.id) {
      Alert.alert('Error', 'Customer not found. Please go back and try again.');
      return;
    }

    const validationError = validateCustomerInput(customerData);
    if (validationError) {
      Alert.alert('Check customer', validationError);
      return;
    }


    try {
      savingRef.current = true;
      setIsSaving(true);
      const workspaceId = assertWritableWorkspace();
      const name = normalizeCustomerName(customerData.msName).toUpperCase();
      const customersRef = workspaceCollection('customers', workspaceId);
      const existing = await getDocs(query(customersRef, where('msnamelower', '==', name.toLowerCase()), limit(2)));
      if (existing.docs.some(snapshot => snapshot.id !== customer.id)) {
        Alert.alert('Customer already exists', 'Choose the existing customer or use a different name.');
        return;
      }

      if (partyKey(name) !== partyKey(customer.msName)) {
        const oldKey = partyKey(customer.msName);
        const [trips, summaries, legacySummaries] = await Promise.all([
          getDocs(query(workspaceCollection('tripEntries', workspaceId), where('partyKeys', 'array-contains', oldKey), limit(1))),
          getDocs(query(workspaceCollection('parties', workspaceId), where('partyKey', '==', oldKey), limit(2))),
          getDocs(query(workspaceCollection('parties', workspaceId), where('to', '==', customer.msName), limit(2))),
        ]);
        if (!trips.empty || [...summaries.docs, ...legacySummaries.docs].some(snapshot => Number(snapshot.data().loadCount) > 0)) {
          Alert.alert(
            'Name has trip history',
            'This name is used by existing trips. Keep the name and update the contact details here; renaming historical routes needs a dedicated data migration.',
          );
          return;
        }
      }

      const customerDataToSave = uppercaseBusinessRecord({
        msName: name,
        msnamelower: name.toLowerCase(),
        address1: customerData.address1.trim(),
        address2: customerData.address2?.trim() || '',
        gstin: customerData.gstin.trim().toUpperCase(),
        phoneNo: customerData.phoneNo.trim(),
        email: customerData.email?.trim() || '',
        updatedAt: serverTimestamp(),
      });

      const customerDoc = doc(customersRef, customer.id);
      await updateDoc(customerDoc, customerDataToSave);
      referenceCache.invalidate();

      if (navigation.isFocused()) navigation.goBack();
    } catch (error) {
      console.error('Error updating customer:', error);
      if (navigation.isFocused()) Alert.alert(
        'Error',
        error.message || 'Failed to update customer. Please try again.'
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
        <Appbar.Header style={[styles.appbar, { backgroundColor: colors.background  }]} elevated>
          <Appbar.BackAction disabled={isSaving} onPress={() => navigation.goBack()} />
          <Appbar.Content title="Edit Customer" titleStyle={[styles.appbarTitle, { color: colors.text }]} />
        </Appbar.Header>

        <ScrollView
          style={styles.form}
          contentContainerStyle={styles.formContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            
         
            <TextInput
              editable={!isSaving}
              label="M/s Name *"
              value={customerData.msName}
              onChangeText={(value) => handleInputChange('msName', value)}
              placeholder="Enter company name"
              autoCapitalize="characters"
              mode="outlined"
              style={[styles.input, { backgroundColor: colors.surface }]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />
            <Text style={[styles.nameHelp, { color: colors.textSecondary }]}>
              Names linked to trip history cannot be changed from this form.
            </Text>

            <TextInput
              editable={!isSaving}
              label="Address 1"
              value={customerData.address1}
              onChangeText={(value) => handleInputChange('address1', value)}
              placeholder="Enter address line 1"
              autoCapitalize="characters"
              multiline
              mode="outlined"
              style={[styles.input, styles.multilineInput, { backgroundColor: colors.surface }]}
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
              style={[styles.input, styles.multilineInput, { backgroundColor: colors.surface }]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />

            <TextInput
              editable={!isSaving}
              label="GSTIN"
              value={customerData.gstin}
              onChangeText={(value) => handleInputChange('gstin', value)}
              placeholder="Enter GSTIN"
              autoCapitalize="characters"
              mode="outlined"
              style={[styles.input, { backgroundColor: colors.surface }]}
              outlineColor={colors.border}
              activeOutlineColor={colors.primary}
              selectionColor={colors.primary}
              textColor={colors.text}
              placeholderTextColor={colors.textSecondary}
            />

            <TextInput
              editable={!isSaving}
              label="Phone No"
              value={customerData.phoneNo}
              onChangeText={(value) => handleInputChange('phoneNo', value)}
              placeholder="10-digit number"
              keyboardType="phone-pad"
              mode="outlined"
              style={[styles.input, { backgroundColor: colors.surface }]}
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
              style={[styles.input, { backgroundColor: colors.surface }]}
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
          onPress={handleUpdateCustomer}
          disabled={isSaving}
          loading={isSaving}
          style={[styles.saveButton, { marginBottom: insets.bottom + 12 }]}
          contentStyle={styles.saveButtonContent}
          buttonColor={colors.primary}
        >
          Update Customer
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
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sectionSubtitle: {
    marginTop: 4,
    marginBottom: 14,
    fontSize: 13,
  },
  input: {
    marginBottom: 12,
  },
  nameHelp: {
    fontSize: 12,
    marginTop: -4,
    marginBottom: 14,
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

export default EditCustomer;
