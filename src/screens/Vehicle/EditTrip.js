import { savedExtras, validateExtras } from '../../services/tripExtras';
import ExtraField from '../Fleet/ExtraField';
import { canOpenRank } from '../Fleet/FleetLinks';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uppercaseTripData } from '../../utils/uppercase';
import Text from '../../components/AppText';
import TextInput from '../../components/AppTextInput';
import Alert from '../../components/AppAlert';
import { getWorkspaceId, workspaceCollection } from '../../services/workspace';
import { tripRevision } from '../../utils/tripRevision';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, StyleSheet, StatusBar, TouchableOpacity, ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { doc, getDocFromServer as getDoc, Timestamp } from '@react-native-firebase/firestore';
import { tripService } from '../../config/firebase';
import { parseTripDate } from '../../utils/tripData';
import DateTimePicker from '../../components/AppDatePicker';
import { useTheme } from '../../hooks/useTheme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

const formatTripDate = date =>
  `${String(date.getDate()).padStart(2, '0')}-${String(
    date.getMonth() + 1,
  ).padStart(2, '0')}-${date.getFullYear()}`;

const EditTrip = () => {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const tripId = route.params?.tripId;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const request = useRef(0);
  const scope = useRef(getWorkspaceId()).current;
  const revision = useRef();
  const nextLocationId = useRef(0);
  const [saving, setSaving] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(null);
  const extrasAllowed = canOpenRank(useWorkspace());
  const [extras, setExtras] = useState({});
  const [savedLines, setSavedLines] = useState(null);
  useEffect(() => {
    let live = true;
    if (!extrasAllowed || !tripId) {
      setSavedLines(null);
      setExtras({});
      return;
    }
    savedExtras(scope, tripId).then(
      lines => { if (live) setSavedLines(lines); },
      () => { if (live) setSavedLines({ unavailable: true }); },
    );
    return () => { live = false; };
  }, [extrasAllowed, scope, tripId]);
  const changeExtra = (slot, value) =>
    setExtras(previous => ({ ...previous, [slot]: value }));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const savingRef = useRef(false);
  const [tripData, setTripData] = useState({
    date: '',
    vehicleNo: '',
    driverName: '',
    amount: '',
    locations: [],
  });

  const fetchTripData = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setLoadError('');
    try {
      if (!tripId) throw new Error('Trip ID is missing');
      const tripDoc = await getDoc(
        doc(workspaceCollection('tripEntries', scope), tripId),
      );
      if (id !== request.current) return;
      if (tripDoc.exists()) {
        const data = uppercaseTripData(tripDoc.data());
        revision.current = tripRevision(data);
        setTripData({
          date: data.date || '',
          vehicleNo: data.vehicleNo || '',
          driverName: data.driverName || '',
          amount: data.amount != null ? data.amount.toString() : '',
          locations: (data.locations || []).map(location => ({
            ...location,
            localId: ++nextLocationId.current,
          })),
        });
      } else {
        setLoadError('This trip is no longer available. Go back and refresh the table.');
      }
    } catch (error) {
      console.error('Error fetching trip:', error);
      if (id === request.current) setLoadError('Unable to load this trip. Check your connection and try again.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [tripId, scope]);

  useEffect(() => {
    const pendingRequest = request;
    fetchTripData();
    return () => { pendingRequest.current++; };
  }, [fetchTripData]);

  const updateTrip = async () => {
    if (savingRef.current || mediaBusy || loading || loadError) return;
    const message = validateExtras(extras, extrasAllowed);
    if (message) return Alert.alert('Check extra entries', message);
    try {
      const date = parseTripDate(tripData.date);
      const vehicleNo = tripData.vehicleNo.trim().toUpperCase();
      const locations = tripData.locations.map(location => ({
        from: location.from?.trim() || '',
        to: location.to?.trim() || '',
      }));
      const amount = tripData.amount.trim() ? Number(tripData.amount) : null;
      if (
        !date ||
        !vehicleNo ||
        !tripData.driverName.trim() ||
        !locations.length ||
        locations.some(location => !location.from || !location.to) ||
        (amount !== null && (!Number.isFinite(amount) || amount < 0))
      ) {
        Alert.alert(
          'Check trip',
          'Enter a valid date (DD-MM-YYYY), vehicle, driver, locations, and amount.',
        );
        return;
      }
      savingRef.current = true;
      setSaving(true);
      await tripService.updateTrip(tripId, {
        date: tripData.date,
        dateTimestamp: Timestamp.fromDate(date),
        vehicleNo,
        driverName: tripData.driverName.trim(),
        amount,
        locations,
      }, {
        workspaceId: scope, expectedRevision: revision.current,
        ...(extrasAllowed && Object.keys(extras).length ? { extras } : {}),
      });

      if (navigation.isFocused()) navigation.goBack();
    } catch (error) {
      console.error('Error updating trip:', error);
      if (navigation.isFocused()) Alert.alert('Unable to save trip', error.message || 'Please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const updateLocation = (index, field, value) => {
    const newLocations = [...tripData.locations];
    newLocations[index] = { ...newLocations[index], [field]: value };
    setTripData({ ...tripData, locations: newLocations });
  };

  const addLocation = () => {
    const newLocations = [...tripData.locations, { from: '', to: '', localId: ++nextLocationId.current }];
    setTripData({ ...tripData, locations: newLocations });
  };

  const removeLocation = index => {
    const newLocations = tripData.locations.filter((_, i) => i !== index);
    setTripData({ ...tripData, locations: newLocations });
  };

  if (loading || loadError) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <StatusBar barStyle="light-content" backgroundColor={colors.primary} />
        <View style={[styles.header, { backgroundColor: colors.primary, paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back" style={styles.backButton}>
            <Icon name="chevron-left" size={28} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Edit Trip</Text>
        </View>
        {loading ? <ActivityIndicator
          size="large"
          color={colors.primary}
          style={{ marginTop: 40 }}
        /> : <View style={{ padding: 24, gap: 16 }}>
          <Text style={{ color: colors.text, lineHeight: 24 }}>{loadError}</Text>
          <TouchableOpacity onPress={fetchTripData} accessibilityRole="button" style={[styles.retryButton, { backgroundColor: colors.primary }]}>
            <Text style={styles.saveButtonText}>Try again</Text>
          </TouchableOpacity>
        </View>}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar barStyle="light-content" backgroundColor={colors.primary} />
      <View style={[styles.header, { backgroundColor: colors.primary, paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Icon name="chevron-left" size={28} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Edit Trip</Text>
        <TouchableOpacity
          onPress={updateTrip}
          style={[styles.saveButton, { backgroundColor: colors.primary }]}
          disabled={saving || !!mediaBusy}
          accessibilityRole="button"
          accessibilityLabel="Save trip"
        >
          <Text style={styles.saveButtonText}>
            {saving ? 'Saving...' : 'Save'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.text }]}>Date</Text>
          <TouchableOpacity
            style={[
              styles.input,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={() => setShowDatePicker(true)}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Choose trip date"
          >
            <Text style={[styles.dateValue, { color: colors.text }]}>
              {tripData.date || 'Choose date'}
            </Text>
          </TouchableOpacity>
          {showDatePicker && (
            <DateTimePicker
              value={parseTripDate(tripData.date) || new Date()}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={(_event, selectedDate) => {
                setShowDatePicker(false);
                if (selectedDate)
                  setTripData(previous => ({
                    ...previous,
                    date: formatTripDate(selectedDate),
                  }));
              }}
            />
          )}
        </View>

        {extrasAllowed && savedLines?.unavailable && (
          <Text style={{ color: colors.danger }}>Could not check saved extras. Reopen this trip to retry.</Text>
        )}
        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.text }]}>Vehicle No</Text>
          <ExtraField
            key={tripId + '-repair'}
            slot="repair"
            allowed={extrasAllowed}
            extras={extras}
            line={extras.repair}
            entity={tripData.vehicleNo}
            busy={mediaBusy}
            onBusy={setMediaBusy}
            onChange={value => changeExtra('repair', value)}
            disabled={saving || !savedLines || savedLines.unavailable}
            saved={savedLines?.repair}
          >
            <TextInput
              editable={!saving}
              style={[
                styles.input,
                {
                  backgroundColor: colors.surface,
                  color: colors.text,
                  borderColor: colors.border,
                },
              ]}
              value={tripData.vehicleNo}
              onChangeText={text => setTripData({ ...tripData, vehicleNo: text })}
              placeholder="Enter vehicle number"
              placeholderTextColor="#888"
            />
          </ExtraField>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.text }]}>
            Driver Name
          </Text>
          <ExtraField
            key={tripId + '-driver'}
            slot="driver"
            allowed={extrasAllowed}
            extras={extras}
            line={extras.driver}
            entity={tripData.driverName}
            busy={mediaBusy}
            onBusy={setMediaBusy}
            onChange={value => changeExtra('driver', value)}
            disabled={saving || !savedLines || savedLines.unavailable}
            saved={savedLines?.driver}
          >
            <TextInput
              editable={!saving}
              style={[
                styles.input,
                {
                  backgroundColor: colors.surface,
                  color: colors.text,
                  borderColor: colors.border,
                },
              ]}
              multiline
              submitBehavior="newline"
              blurOnSubmit={false}
              value={tripData.driverName}
              onChangeText={text =>
                setTripData({ ...tripData, driverName: text })
              }
              placeholder="Enter driver name"
              placeholderTextColor="#888"
            />
          </ExtraField>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.text }]}>Amount</Text>
          <TextInput
            editable={!saving}
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                color: colors.text,
                borderColor: colors.border,
              },
            ]}
            value={tripData.amount}
            onChangeText={text => setTripData({ ...tripData, amount: text })}
            placeholder="Enter amount (optional)"
            placeholderTextColor="#888"
            keyboardType="numeric"
          />
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.label, { color: colors.text }]}>
              Locations
            </Text>
            <TouchableOpacity
              onPress={addLocation}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel="Add location"
              style={[styles.addButton, { backgroundColor: colors.primary }]}
            >
              <Text style={styles.addButtonText}>+ Add Location</Text>
            </TouchableOpacity>
          </View>

          {tripData.locations &&
            tripData.locations.map((location, index) => (
              <View
                key={location.localId}
                style={[
                  styles.pairContainer,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.pairLabel, { color: colors.primary }]}>
                  Location {index + 1}
                </Text>
                <View style={styles.pairInputs}>
                  <TextInput
                    editable={!saving}
                    accessibilityLabel={`From, location ${index + 1}`}
                    style={[
                      styles.input,
                      styles.pairInput,
                      {
                        backgroundColor: colors.background,
                        color: colors.text,
                        borderColor: colors.border,
                      },
                    ]}
                    multiline
                    submitBehavior="newline"
                    blurOnSubmit={false}
                    textAlignVertical="top"
                    value={location.from}
                    onChangeText={text => updateLocation(index, 'from', text)}
                    placeholder="From"
                    placeholderTextColor="#888"
                  />
                  <TextInput
                    editable={!saving}
                    accessibilityLabel={`To, location ${index + 1}`}
                    style={[
                      styles.input,
                      styles.pairInput,
                      {
                        backgroundColor: colors.background,
                        color: colors.text,
                        borderColor: colors.border,
                      },
                    ]}
                    multiline
                    submitBehavior="newline"
                    blurOnSubmit={false}
                    textAlignVertical="top"
                    value={location.to}
                    onChangeText={text => updateLocation(index, 'to', text)}
                    placeholder="To"
                    placeholderTextColor="#888"
                  />
                  {tripData.locations.length > 1 && (
                    <TouchableOpacity
                      onPress={() => removeLocation(index)}
                      disabled={saving}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove location ${index + 1}`}
                      style={styles.removeButton}
                    >
                      <Text style={styles.removeButtonText}>×</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ))}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default EditTrip;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    padding: 20,
    paddingTop: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
    flex: 1,
    textAlign: 'center',
  },
  backButton: {
    width: 60,
    minHeight: 44,
    justifyContent: 'center',
  },
  backButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  saveButton: {
    backgroundColor: '#4CAF50',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 4,
    minHeight: 44,
    justifyContent: 'center',
  },
  retryButton: { alignSelf: 'flex-start', padding: 14, borderRadius: 8 },
  saveButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },
  content: {
    flex: 1,
    padding: 20,
  },
  section: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  label: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  input: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    fontSize: 16,
  },
  dateValue: { fontSize: 16 },
  pairContainer: {
    marginBottom: 15,
    padding: 15,
    borderRadius: 8,
    borderWidth: 1,
  },
  pairLabel: {
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 10,
  },
  pairInputs: {
    gap: 12,
  },
  pairInput: {
    minHeight: 68,
  },
  addButton: {
    backgroundColor: '#4CAF50',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
    minHeight: 44,
    justifyContent: 'center',
  },
  addButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  removeButton: {
    backgroundColor: '#f44336',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-end',
  },
  removeButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
});
