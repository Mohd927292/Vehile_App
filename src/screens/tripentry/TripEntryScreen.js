import { validateExtras } from '../../services/tripExtras';
import { storeMedia, restoreMedia, clearMedia } from '../../services/extraDraft';
import ExtraField from '../Fleet/ExtraField';
import { canOpenRank } from '../Fleet/FleetLinks';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uppercaseTripData } from '../../utils/uppercase';
import Alert from '../../components/AppAlert';
import { TextInput, Button, Title, Appbar, Dialog, Paragraph } from '../../components/AppPaper';
import { workspaceCollection, getWorkspaceId } from '../../services/workspace';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { StatusBar, View, StyleSheet, ScrollView, Platform, KeyboardAvoidingView, Keyboard, AppState, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useNavigation } from '@react-navigation/native';
import { Card, Provider as PaperProvider, MD3LightTheme, MD3DarkTheme, Portal } from 'react-native-paper';
import DateTimePicker from '../../components/AppDatePicker';

import { auth, tripService } from '../../config/firebase';
import AutoSuggestInput from '../../components/AutoSuggestInput';
import {
  getVehicleSuggestions,
  getCustomerSuggestions,
  getDriverSuggestions,
  getFromLocationSuggestions,
} from '../../services/firestoreService';
import {
  query,
  where,
  limit,
  getDocs,
  Timestamp,
} from '@react-native-firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../../hooks/useTheme';
import { createDraftWriter } from '../../utils/draftWriter';
import { exportTripReport } from '../../services/reportExport';

const uppercaseDraft = data => ({ ...data, trips: (data.trips || []).map(uppercaseTripData) });

const draftKey = scope => `tripEntryDraft:${scope}`;

export const saveDraft = async (data, workspaceId) => {
  try {
    await AsyncStorage.setItem(draftKey(workspaceId), JSON.stringify(await storeMedia(uppercaseDraft(data), workspaceId)));
  } catch (e) {
    console.warn('Failed to save trip draft:', e);
    throw e;
  }
};

export const loadDraft = async workspaceId => {
  try {
    let value = await AsyncStorage.getItem(draftKey(workspaceId));
    const [actor, owner] = workspaceId.split(':');
    if (!value && actor === owner)
      value = await AsyncStorage.getItem(draftKey(actor));
    if (value) {
      return await restoreMedia(uppercaseDraft(JSON.parse(value)), workspaceId);
    }
  } catch (e) {
    console.warn('Failed to load trip draft:', e);
  }
  return null;
};

export const clearDraft = async workspaceId => {
  try {
    // Clear an owner's original pre-workspace key first. Otherwise the next
    // launch can reopen a previously saved or archived draft from that key.
    const [actor, owner] = workspaceId.split(':');
    if (actor && actor === owner)
      await AsyncStorage.removeItem(draftKey(actor));
    await AsyncStorage.removeItem(draftKey(workspaceId));
    await clearMedia(workspaceId);
  } catch (e) {
    console.warn('Failed to clear trip draft:', e);
  }
};

const TripEntryScreen = () => {
  const workspaceId = useRef(getWorkspaceId()).current;
  const draftScope = useRef(`${auth.currentUser.uid}:${workspaceId}`).current;
  const { colors, isDark } = useTheme();
  const paperTheme = useMemo(() => {
    const base = isDark ? MD3DarkTheme : MD3LightTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.primary,
        onPrimary: '#ffffff',
        background: colors.background,
        surface: colors.surface,
        onSurface: colors.text,
        onSurfaceVariant: colors.textSecondary,
        outline: colors.border,
      },
    };
  }, [colors, isDark]);
  const navigation = useNavigation();
  const [hydrated, setHydrated] = useState(false);
  const [trips, setTrips] = useState(() => [
    {
      clientId: tripService.newTripId(),
      vehicleNo: '',
      driverName: '',
      amount: '',
      locations: [{ localId: tripService.newTripId(), from: '', to: '' }],
      date: new Date(),
    },
  ]);
  const [saveAction, setSaveAction] = useState(null);
  const [mediaBusy, setMediaBusy] = useState(null);
  const loading = saveAction !== null || !!mediaBusy;
  const extrasAllowed = canOpenRank(useWorkspace());
  const [datePickerState, setDatePickerState] = useState({
    show: false,
    tripIndex: -1,
  });
  const [currentTripIndex, setCurrentTripIndex] = useState(0);
  const [customerDialog, setCustomerDialog] = useState({
    visible: false,
    field: '',
    tripIndex: -1,
    locationIndex: -1,
  });
  const [dismissSignal, setDismissSignal] = useState(0);
  const formScroll = useRef(null);
  const tabStrip = useRef(null);
  const tabLayouts = useRef(new Map());
  const tabViewport = useRef(0);
  const revealTab = () => {
    const layout = tabLayouts.current.get(trips[currentTripIndex]?.clientId);
    if (layout)
      tabStrip.current?.scrollTo({
        x: Math.max(0, layout.x - (tabViewport.current - layout.width) / 2),
        animated: false,
      });
  };
  useEffect(() => {
    formScroll.current?.scrollTo({ y: 0, animated: false });
    revealTab();
    // Layout callbacks also reveal newly added tabs after their first measurement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTripIndex]);
  const mounted = useRef(true);
  const currentForm = useRef(null);
  currentForm.current = { trips, currentTripIndex };

  // Ordered local draft persistence.
  const submittingRef = useRef(false);
  const completedRef = useRef(false);

  const [draftStatus, setDraftStatus] = useState('');
  const latestDraft = useRef(null);
  const draftWriter = useRef(null);
  if (!draftWriter.current) {
    draftWriter.current = createDraftWriter(data =>
      saveDraft(data, draftScope),
    );
  }
  const persistDraft = () => {
    if (!latestDraft.current || completedRef.current) return Promise.resolve();
    if (mounted.current) setDraftStatus('Saving draft…');
    return draftWriter.current.enqueue(latestDraft.current).then(
      () => {
        if (mounted.current) setDraftStatus('Draft saved on this device');
      },
      () => {
        if (mounted.current)
          setDraftStatus(
            'Draft could not be saved. Keep this screen open and try again.',
          );
      },
    );
  };
  useEffect(() => {
    if (!hydrated || completedRef.current) return;
    latestDraft.current = { trips, currentTripIndex };
    persistDraft();
    // Persist each committed change; no debounce is cancelled on leaving the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trips, currentTripIndex, hydrated]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') persistDraft();
    });
    return () => {
      mounted.current = false;
      persistDraft();
      subscription.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Step 2: Restore draft trips on mount
  useEffect(() => {
    let active = true;
    (async () => {
      const data = await loadDraft(draftScope);
      if (!active) return;
      if (
        data &&
        Array.isArray(data.trips) &&
        data.trips.length > 0 &&
        typeof data.currentTripIndex === 'number'
      ) {
        // Fix: convert date field back to Date (if restored as string)
        const tripsWithDateObjs = data.trips.map(trip => ({
          ...trip,
          clientId: trip.clientId || tripService.newTripId(),
          locations: (trip.locations?.length
            ? trip.locations
            : [{ from: '', to: '' }]
          ).map(location => ({
            ...location,
            localId: location.localId || tripService.newTripId(),
          })),
          date:
            trip.date && !isNaN(new Date(trip.date).getTime())
              ? new Date(trip.date)
              : new Date(),
        }));
        setTrips(tripsWithDateObjs);
        setCurrentTripIndex(
          Math.max(
            0,
            Math.min(Math.floor(data.currentTripIndex), data.trips.length - 1),
          ),
        );
      }
      setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, [draftScope]);

  const formatDate = date => {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${day}-${month}-${year}`; // DD-MM-YYYY format
  };

  const formatDateForDisplay = date => {
    return date.toLocaleDateString('en-GB'); // DD/MM/YYYY for UI display
  };

  const showDatePicker = tripIndex => {
    Keyboard.dismiss();
    setDismissSignal(signal => signal + 1);
    setDatePickerState({ show: true, tripIndex });
  };

  const onDateChange = (event, selectedDate) => {
    setDatePickerState({ show: false, tripIndex: -1 });
    if (selectedDate && datePickerState.tripIndex >= 0) {
      setTrips(previous =>
        previous.map((trip, index) =>
          index === datePickerState.tripIndex
            ? { ...trip, date: selectedDate }
            : trip,
        ),
      );
    }
  };

  const selectTrip = index => {
    if (loading) return;
    Keyboard.dismiss();
    setDismissSignal(signal => signal + 1);
    setCurrentTripIndex(Math.max(0, Math.min(index, trips.length - 1)));
  };

  const addTrip = () => {
    if (loading) return;
    Keyboard.dismiss();
    setDismissSignal(signal => signal + 1);
    const newIndex = trips.length; // index of the trip we are going to add
    setTrips([
      ...trips,
      {
        clientId: tripService.newTripId(),
        vehicleNo: '',
        driverName: '',
        amount: '',
        locations: [{ localId: tripService.newTripId(), from: '', to: '' }],
        date: new Date(),
      },
    ]);
    setCurrentTripIndex(newIndex);
  };

  const removeTrip = tripIndex => {
    if (loading) return;
    Keyboard.dismiss();
    setDismissSignal(signal => signal + 1);
    if (trips.length > 1) {
      const nextIndex =
        currentTripIndex > tripIndex
          ? currentTripIndex - 1
          : Math.min(currentTripIndex, trips.length - 2);
      setTrips(previous => previous.filter((_, i) => i !== tripIndex));
      setCurrentTripIndex(nextIndex);
    }
  };

  const updateTrip = (tripIndex, field, value) => {
    setTrips(previous =>
      previous.map((trip, index) =>
        index === tripIndex ? { ...trip, [field]: value } : trip,
      ),
    );
  };

  const addLocationPair = tripIndex => {
    setTrips(previous =>
      previous.map((trip, index) =>
        index === tripIndex
          ? {
              ...trip,
              locations: [
                ...trip.locations,
                { localId: tripService.newTripId(), from: '', to: '' },
              ],
            }
          : trip,
      ),
    );
  };

  const removeLocationPair = (tripIndex, locationIndex) => {
    Keyboard.dismiss();
    setTrips(previous =>
      previous.map((trip, index) =>
        index === tripIndex && trip.locations.length > 1
          ? {
              ...trip,
              locations: trip.locations.filter((_, i) => i !== locationIndex),
            }
          : trip,
      ),
    );
  };

  const updateLocation = (tripIndex, locationIndex, field, value) => {
    setTrips(previous =>
      previous.map((trip, index) =>
        index === tripIndex
          ? {
              ...trip,
              locations: trip.locations.map((location, i) =>
                i === locationIndex
                  ? { ...location, [field]: value }
                  : location,
              ),
            }
          : trip,
      ),
    );
  };

  const handleDriverSuggestion = (tripIndex, suggestion) => {
    const rawValue = suggestion.driverName || suggestion.label || '';
    const value = rawValue.trim();
    updateTrip(tripIndex, 'driverName', value);
  };

  const handleVehicleSuggestion = (tripIndex, suggestion) => {
    const rawValue =
      suggestion.vehicleNo || suggestion.name || suggestion.label || '';
    const value = rawValue.trim();
    updateTrip(tripIndex, 'vehicleNo', value);
  };

  const handleLocationSuggestion = (
    tripIndex,
    locationIndex,
    field,
    suggestion,
  ) => {
    const rawValue =
      suggestion.label || suggestion.name || suggestion.vehicleNo || '';
    const value = rawValue.trim();
    updateLocation(tripIndex, locationIndex, field, value);
  };

  // Validate customer exists in Firestore
  const validateCustomer = async customerName => {
    try {
      const trimmedName = customerName.replace(/\s+/g, ' ').trim();
      if (!trimmedName) return false;

      const customersRef = workspaceCollection('customers', workspaceId);
      const q = query(
        customersRef,
        where('msnamelower', '==', trimmedName.toLowerCase()),
        limit(1),
      );
      const snapshot = await getDocs(q);
      return !snapshot.empty;
    } catch (error) {
      console.error('Error validating customer:', error);
      throw error;
    }
  };

  // Handle location text change
  const handleLocationChange = (tripIndex, locationIndex, field, value) => {
    updateLocation(tripIndex, locationIndex, field, value);
  };

  // Validate location on blur
  const handleLocationBlur = async (tripIndex, locationIndex, field, value) => {
    if (field !== 'to') return;
    if (submittingRef.current) return;
    const trimmedValue = value.replace(/\s+/g, ' ').trim();
    const formId = currentForm.current.trips[tripIndex]?.clientId;
    const pairId =
      currentForm.current.trips[tripIndex]?.locations[locationIndex]?.localId;
    if (!trimmedValue) return;
    try {
      const isValid = await validateCustomer(trimmedValue);
      const latest = currentForm.current;
      const pair = latest.trips[tripIndex]?.locations[locationIndex];
      if (
        !mounted.current ||
        submittingRef.current ||
        latest.currentTripIndex !== tripIndex ||
        latest.trips[tripIndex]?.clientId !== formId ||
        pair?.localId !== pairId ||
        pair.to.replace(/\s+/g, ' ').trim() !== trimmedValue
      )
        return;
      if (!isValid)
        setCustomerDialog({
          visible: true,
          field,
          tripIndex,
          locationIndex,
          customerName: trimmedValue,
        });
    } catch (_) {
      // A network error is not proof that a destination is unregistered.
      // Submission shows the actionable verification error and retains the draft.
    }
  };

  // Handle customer not found dialog
  const handleCustomerNotFound = () => {
    setCustomerDialog({
      visible: false,
      field: '',
      tripIndex: -1,
      locationIndex: -1,
    });
  };

  const navigateToAddCustomer = () => {
    const { customerName } = customerDialog;
    setCustomerDialog({
      visible: false,
      field: '',
      tripIndex: -1,
      locationIndex: -1,
    });
    navigation.navigate('AddCustomer', { customerName });
  };

  const validateTrip = (trip, tripIndex) => {
    if (!trip.vehicleNo?.trim()) {
      return `Vehicle number is required for trip ${tripIndex + 1}`;
    }
    if (!trip.driverName?.trim()) {
      return `Driver name is required for trip ${tripIndex + 1}`;
    }
    const extraError = validateExtras(trip.extras, extrasAllowed);
    if (extraError) return 'Trip ' + (tripIndex + 1) + ' · ' + extraError;
    const amountText = String(trip.amount ?? '').trim();
    if (
      amountText &&
      (!Number.isFinite(Number(amountText)) || Number(amountText) < 0)
    ) {
      return `Enter a valid amount for trip ${tripIndex + 1}`;
    }
    if (isNaN(new Date(trip.date).getTime())) {
      return `Enter a valid date for trip ${tripIndex + 1}`;
    }
    if (!Array.isArray(trip.locations) || trip.locations.length === 0) {
      return `Add a route for trip ${tripIndex + 1}`;
    }
    for (let i = 0; i < trip.locations.length; i++) {
      if (!trip.locations[i]?.from?.trim()) {
        return `From location is required for trip ${tripIndex + 1}, pair ${
          i + 1
        }`;
      }
      if (!trip.locations[i]?.to?.trim()) {
        return `To location is required for trip ${tripIndex + 1}, pair ${
          i + 1
        }`;
      }
    }
    return null;
  };

  const handleSubmit = async (action) => {
    if (mediaBusy || submittingRef.current || completedRef.current) return;
    submittingRef.current = true;
    Keyboard.dismiss();
    setDismissSignal(signal => signal + 1);
    setSaveAction(action);

    // Validate all trips
    for (let i = 0; i < trips.length; i++) {
      const error = validateTrip(trips[i], i);
      if (error) {
        Alert.alert('Validation Error', error);
        submittingRef.current = false;
        setSaveAction(null);
        return;
      }
    }

    // Check each distinct destination once, even when many vehicle tabs share it.
    const checkedCustomers = new Set();
    try {
      for (let i = 0; i < trips.length; i++) {
        for (let j = 0; j < trips[i].locations.length; j++) {
          const { to } = trips[i].locations[j];
          const trimmedTo = to.replace(/\s+/g, ' ').trim();
          if (trimmedTo && !checkedCustomers.has(trimmedTo.toLowerCase())) {
            const isValid = await validateCustomer(trimmedTo);
            if (!isValid) {
              Alert.alert(
                'Customer Not Found',
                `Customer "${trimmedTo}" in trip ${
                  i + 1
                } not found. Please add customer first.`,
              );
              submittingRef.current = false;
              setSaveAction(null);
              return;
            }
            checkedCustomers.add(trimmedTo.toLowerCase());
          }
        }
      }
    } catch (_) {
      Alert.alert(
        'Unable to verify customers',
        'Check your connection and try again. Your draft is still saved.',
      );
      submittingRef.current = false;
      setSaveAction(null);
      return;
    }
    const savedTrips = [];
    const failedTrips = [];
    const errors = [];

    try {
      for (let i = 0; i < trips.length; i++) {
        try {
          const tripData = {
            clientId: trips[i].clientId,
            vehicleNo: trips[i].vehicleNo.toUpperCase().trim(),
            driverName: trips[i].driverName.trim(),
            amount: String(trips[i].amount ?? '').trim()
              ? Number(trips[i].amount.trim())
              : null,
            locations:
              trips[i].locations?.map(loc => ({
                from: loc?.from?.trim() || '',
                to: loc?.to?.trim() || '',
              })) || [],
            date: formatDate(trips[i].date), // YYYY-MM-DD format
            dateTimestamp: Timestamp.fromDate(trips[i].date), // For optimal sorting
          };

          const saved = await tripService.addTrip(tripData, workspaceId, {
            returnSavedTrip: true,
            extras: extrasAllowed ? trips[i].extras : undefined,
          });
          savedTrips.push(saved);
        } catch (error) {
          console.error(`Trip ${i + 1} failed:`, error);
          failedTrips.push(trips[i]);
          errors.push(`Trip ${i + 1}: ${error.message}`);
        }
      }

      // Finish the draft update before the share sheet takes the app to the background.
      const allSaved = failedTrips.length === 0;
      let draftWarning = '';
      if (allSaved) {
        completedRef.current = true;
        await draftWriter.current.flush().catch(() => {});
        await clearDraft(draftScope);
      } else {
        setTrips(failedTrips);
        setCurrentTripIndex(0);
        latestDraft.current = { trips: failedTrips, currentTripIndex: 0 };
        await draftWriter.current.enqueue(latestDraft.current).catch(() => {
          draftWarning = '\nKeep this screen open to retry the unsaved trips.';
        });
      }
      if (!mounted.current) return;
      const message = allSaved
        ? `All ${savedTrips.length} trips saved successfully.`
        : `${savedTrips.length} trips saved, ${failedTrips.length} failed.\n${errors.join('\n')}${draftWarning}`;
      const done = allSaved ? () => navigation.goBack() : undefined;
      const showResult = () =>
        Alert.alert(allSaved ? 'Trips Saved' : 'Save Results', message, [
          { text: 'OK', onPress: done },
        ]);

      const share = async () => {
        try {
          await exportTripReport(savedTrips, 'Saved Trips', 'pdf');
          if (mounted.current) showResult();
        } catch (error) {
          console.warn('Could not share saved trips:', error);
          if (!mounted.current) return;
          Alert.alert('PDF Share Failed', `${message}\nTry sharing the PDF again.`, [
            { text: allSaved ? 'Done' : 'Continue Editing', onPress: done, style: 'cancel' },
            {
              text: 'Retry PDF',
              onPress: async () => {
                if (submittingRef.current) return;
                submittingRef.current = true;
                setSaveAction('share');
                try {
                  await share();
                } finally {
                  submittingRef.current = false;
                  if (mounted.current) setSaveAction(null);
                }
              },
            },
          ]);
        }
      };
      if (action === 'share' && savedTrips.length > 0) await share();
      else showResult();
    } catch (error) {
      console.error('Submit function error:', error);
      Alert.alert('Error', 'Failed to save trips. Please try again.');
    } finally {
      if (mounted.current) setSaveAction(null);
      submittingRef.current = false;
    }
  };

  const tripIndex = currentTripIndex;
  const trip = trips[tripIndex];
  const changeExtra = (slot, value) => {
    if (!extrasAllowed) return;
    setTrips(previous => previous.map(item => item.clientId === trip.clientId
      ? { ...item, extras: { ...item.extras, [slot]: value } } : item));
  };
  if (!hydrated) return null; // 👈 Wait for hydration before showing anything
  return (
    <PaperProvider theme={paperTheme}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
      >
        <Appbar.Header style={{ backgroundColor: colors.primary }}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            disabled={loading}
            style={styles.backButtonContainer}
          >
            <Icon name="chevron-left" size={28} color="#fff" />
          </TouchableOpacity>
          <Appbar.Content
            title={`Trip ${currentTripIndex + 1} of ${trips.length}`}
            titleStyle={{ color: '#fff' }}
          />
          <View style={styles.headerButtons}>
            <Button
              mode="contained"
              compact
              onPress={addTrip}
              disabled={loading}
              accessibilityLabel="Add vehicle trip"
              buttonColor="#1e40af"
              textColor="#ffffff"
              // contentStyle={styles.headerButtonContent}
              style={styles.headerAddButton}
              labelStyle={styles.headerButtonLabel}
            >
              +
            </Button>
            {trips.length > 1 && (
              <Button
                mode="contained"
                compact
                onPress={() => removeTrip(currentTripIndex)}
                disabled={loading}
                accessibilityLabel="Remove current vehicle trip"
                buttonColor="#dc2626"
                textColor="#ffffff"
                contentStyle={styles.headerButtonContent}
                style={styles.headerRemoveButton}
                labelStyle={styles.headerButtonLabel}
              >
                −
              </Button>
            )}
          </View>
        </Appbar.Header>
        {!!draftStatus && (
          <Paragraph
            style={{
              color: colors.textSecondary,
              backgroundColor: colors.background,
              margin: 0,
              padding: 8,
            }}
          >
            {draftStatus}
          </Paragraph>
        )}

        {trips.length > 1 && (
          <View style={{ backgroundColor: colors.surface }}>
            <ScrollView
              ref={tabStrip}
              onLayout={event => {
                tabViewport.current = event.nativeEvent.layout.width;
                revealTab();
              }}
              onContentSizeChange={revealTab}
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.tabBar}
            >
              {trips.map((item, index) => (
                <Button
                  key={item.clientId}
                  onLayout={event => {
                    tabLayouts.current.set(
                      item.clientId,
                      event.nativeEvent.layout,
                    );
                    if (index === currentTripIndex) revealTab();
                  }}
                  mode={index === currentTripIndex ? 'contained' : 'outlined'}
                  onPress={() => selectTrip(index)}
                  disabled={loading}
                  accessibilityLabel={`Open vehicle trip ${index + 1}`}
                  accessibilityState={{ selected: index === currentTripIndex }}
                  style={styles.tab}
                  buttonColor={
                    index === currentTripIndex ? colors.primary : undefined
                  }
                  textColor={
                    index === currentTripIndex ? '#fff' : colors.primary
                  }
                >
                  {`Trip ${index + 1}${
                    item.vehicleNo ? ' · ' + item.vehicleNo : ''
                  }`}
                </Button>
              ))}
            </ScrollView>
            <View style={styles.pageControls}>
              <Button
                icon="chevron-left"
                disabled={loading || currentTripIndex === 0}
                onPress={() => selectTrip(currentTripIndex - 1)}
              >
                Previous vehicle
              </Button>
              <Button
                icon="chevron-right"
                disabled={loading || currentTripIndex === trips.length - 1}
                onPress={() => selectTrip(currentTripIndex + 1)}
              >
                Next vehicle
              </Button>
            </View>
          </View>
        )}
        <ScrollView
          ref={formScroll}
          style={[styles.container, { backgroundColor: colors.background }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onScrollBeginDrag={() => setDismissSignal(signal => signal + 1)}
          contentContainerStyle={styles.formContent}
        >
          <View pointerEvents={saveAction !== null ? 'none' : 'auto'}>
            <Card
              style={[styles.tripCard, { backgroundColor: colors.surface }]}
            >
              <Card.Content>
                <TextInput
                  label="Date *"
                  value={formatDateForDisplay(trip.date)}
                  mode="outlined"
                  style={[styles.input, { backgroundColor: colors.surface }]}
                  theme={{
                    colors: {
                      onSurfaceVariant: colors.text,
                      color: colors.text,
                      outline: colors.border,
                    },
                  }}
                  editable={false}
                  right={
                    <TextInput.Icon
                      icon="calendar"
                      color={colors.primary}
                      onPress={() => showDatePicker(tripIndex)}
                    />
                  }
                  outlineColor={colors.border}
                  activeOutlineColor={colors.primary}
                  selectionColor={colors.primary}
                  textColor={colors.text}
                  placeholderTextColor={colors.textSecondary}
                />

                <ExtraField
                  key={trip.clientId + '-repair'}
                  slot="repair"
                  allowed={extrasAllowed}
                  extras={trip.extras}
                  line={trip.extras?.repair}
                  entity={trip.vehicleNo}
                  busy={mediaBusy}
                  onBusy={setMediaBusy}
                  onChange={value => changeExtra('repair', value)}
                  disabled={saveAction !== null}
                  onDismiss={() => setDismissSignal(signal => signal + 1)}
                >
                  <AutoSuggestInput
                    dismissSignal={dismissSignal}
                    label="Vehicle Number *"
                    value={trip.vehicleNo}
                    onChangeText={text =>
                      updateTrip(tripIndex, 'vehicleNo', text)
                    }
                    onSuggestionSelect={suggestion =>
                      handleVehicleSuggestion(tripIndex, suggestion)
                    }
                    getSuggestions={getVehicleSuggestions}
                    placeholder="Enter vehicle number"
                    autoCapitalize="characters"
                    style={[
                      styles.input,
                      { zIndex: 30, backgroundColor: colors.surface },
                    ]}
                    theme={{
                      colors: {
                        onSurfaceVariant: colors.text,
                        outline: colors.border,
                      },
                    }}
                    outlineColor={colors.border}
                    activeOutlineColor={colors.primary}
                    selectionColor={colors.primary}
                    textColor={colors.text}
                    placeholderTextColor={colors.textSecondary}
                  />
                </ExtraField>

                <ExtraField
                  key={trip.clientId + '-driver'}
                  slot="driver"
                  allowed={extrasAllowed}
                  extras={trip.extras}
                  line={trip.extras?.driver}
                  entity={trip.driverName}
                  busy={mediaBusy}
                  onBusy={setMediaBusy}
                  onChange={value => changeExtra('driver', value)}
                  disabled={saveAction !== null}
                  onDismiss={() => setDismissSignal(signal => signal + 1)}
                >
                  <AutoSuggestInput
                    dismissSignal={dismissSignal}
                    label="Driver Name *"
                    multiline
                    submitBehavior="newline"
                    blurOnSubmit={false}
                    value={trip.driverName}
                    onChangeText={text =>
                      updateTrip(tripIndex, 'driverName', text)
                    }
                    onSuggestionSelect={suggestion =>
                      handleDriverSuggestion(tripIndex, suggestion)
                    }
                    getSuggestions={getDriverSuggestions}
                    placeholder="Enter driver name"
                    autoCapitalize="characters"
                    style={[
                      styles.input,
                      { zIndex: 20, backgroundColor: colors.surface },
                    ]}
                    theme={{
                      colors: {
                        onSurfaceVariant: colors.text,
                        outline: colors.border,
                      },
                    }}
                    outlineColor={colors.border}
                    activeOutlineColor={colors.primary}
                    selectionColor={colors.primary}
                    textColor={colors.text}
                    placeholderTextColor={colors.textSecondary}
                  />
                </ExtraField>

                <TextInput
                  label="Amount"
                  value={trip.amount}
                  onChangeText={text => updateTrip(tripIndex, 'amount', text)}
                  placeholder="Enter amount (optional)"
                  keyboardType="numeric"
                  mode="outlined"
                  style={[
                    styles.input,
                    { zIndex: 1, backgroundColor: colors.surface },
                  ]}
                  theme={{
                    colors: {
                      onSurfaceVariant: colors.text,
                      outline: colors.border,
                    },
                  }}
                  outlineColor={colors.border}
                  activeOutlineColor={colors.primary}
                  selectionColor={colors.primary}
                  textColor={colors.text}
                  placeholderTextColor={colors.textSecondary}
                />

                {trip.locations.map((location, locationIndex) => (
                  <Card
                    key={location.localId}
                    style={[
                      styles.locationCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Card.Content>
                      <View style={styles.locationHeader}>
                        <Title
                          style={[
                            styles.locationTitle,
                            {
                              color: colors.onPrimary,
                              backgroundColor: colors.primary,
                            },
                          ]}
                        >
                          {locationIndex + 1}
                        </Title>
                        <View style={styles.locationActions}>
                          <Button
                            mode="contained"
                            compact
                            onPress={() => addLocationPair(tripIndex)}
                            buttonColor="#059669"
                            textColor="#ffffff"
                            contentStyle={styles.locationButtonContent}
                            style={styles.addLocationButton}
                            labelStyle={styles.locationButtonLabel}
                          >
                            +
                          </Button>
                          {trip.locations.length > 1 && (
                            <Button
                              mode="contained"
                              compact
                              onPress={() =>
                                removeLocationPair(tripIndex, locationIndex)
                              }
                              buttonColor="#b91c1c"
                              textColor="#ffffff"
                              contentStyle={styles.locationButtonContent}
                              style={styles.removeLocationButton}
                              labelStyle={styles.locationButtonLabel}
                            >
                              -
                            </Button>
                          )}
                        </View>
                      </View>

                      <AutoSuggestInput
                        dismissSignal={dismissSignal}
                        multiline
                        submitBehavior="newline"
                        blurOnSubmit={false}
                        textAlignVertical="top"
                        label="From Location *"
                        value={location.from}
                        onChangeText={text =>
                          handleLocationChange(
                            tripIndex,
                            locationIndex,
                            'from',
                            text,
                          )
                        }
                        onSuggestionSelect={suggestion =>
                          handleLocationSuggestion(
                            tripIndex,
                            locationIndex,
                            'from',
                            suggestion,
                          )
                        }
                        getSuggestions={getFromLocationSuggestions}
                        placeholder="Enter from location"
                        autoCapitalize="characters"
                        style={[
                          styles.input,
                          { zIndex: 20, backgroundColor: colors.surface },
                        ]}
                        theme={{
                          colors: {
                            onSurfaceVariant: colors.text,
                            outline: colors.border,
                          },
                        }}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                        selectionColor={colors.primary}
                        textColor={colors.text}
                        placeholderTextColor={colors.textSecondary}
                      />

                      <AutoSuggestInput
                        dismissSignal={dismissSignal}
                        multiline
                        submitBehavior="newline"
                        blurOnSubmit={false}
                        textAlignVertical="top"
                        label="To Location *"
                        value={location.to}
                        onChangeText={text =>
                          handleLocationChange(
                            tripIndex,
                            locationIndex,
                            'to',
                            text,
                          )
                        }
                        onSuggestionSelect={suggestion =>
                          handleLocationSuggestion(
                            tripIndex,
                            locationIndex,
                            'to',
                            suggestion,
                          )
                        }
                        onBlur={value =>
                          handleLocationBlur(
                            tripIndex,
                            locationIndex,
                            'to',
                            value,
                          )
                        }
                        getSuggestions={getCustomerSuggestions}
                        placeholder="Enter to location"
                        autoCapitalize="characters"
                        style={[
                          styles.input,
                          { zIndex: 10, backgroundColor: colors.surface },
                        ]}
                        theme={{
                          colors: {
                            onSurfaceVariant: colors.text,
                            outline: colors.border,
                          },
                        }}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                        selectionColor={colors.primary}
                        textColor={colors.text}
                        placeholderTextColor={colors.textSecondary}
                      />
                    </Card.Content>
                  </Card>
                ))}
              </Card.Content>
            </Card>
          </View>

          <View
            style={[
              styles.submitContainer,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.border,
              },
            ]}
          >
            <Button
              mode="contained"
              icon="share-variant"
              onPress={() => handleSubmit('share')}
              disabled={loading || completedRef.current}
              style={[styles.submitButton, { backgroundColor: colors.primary }]}
              loading={saveAction === 'share'}
            >
              Save &amp; Share PDF
            </Button>
            <Button
              mode="outlined"
              onPress={() => handleSubmit('save')}
              disabled={loading || completedRef.current}
              loading={saveAction === 'save'}
            >
              Save Trips
            </Button>
          </View>
        </ScrollView>

        {datePickerState.show && (
          <DateTimePicker
            value={trips[datePickerState.tripIndex]?.date || new Date()}
            mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={onDateChange}
          />
        )}

        <Portal>
          <Dialog
            visible={customerDialog.visible}
            onDismiss={handleCustomerNotFound}
          >
            <Dialog.Title>Customer Not Found</Dialog.Title>
            <Dialog.Content>
              <Paragraph>
                Customer "{customerDialog.customerName}" not found. Please add
                customer first.
              </Paragraph>
            </Dialog.Content>
            <Dialog.Actions>
              <Button
                onPress={handleCustomerNotFound}
                textColor="#64748b"
                style={styles.dialogCancelButton}
              >
                Cancel
              </Button>
              <Button
                onPress={navigateToAddCustomer}
                mode="contained"
                buttonColor="#1e40af"
                textColor="#ffffff"
                style={styles.dialogActionButton}
              >
                Add Customer
              </Button>
            </Dialog.Actions>
          </Dialog>
        </Portal>
      </KeyboardAvoidingView>
    </PaperProvider>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  formContent: { padding: 8, paddingBottom: 24 },
  tabBar: { paddingHorizontal: 8, paddingTop: 8, gap: 8 },
  tab: { borderRadius: 8 },
  pageControls: { flexDirection: 'row', justifyContent: 'space-between' },
  tripCard: {
    elevation: 3,
    shadowColor: '#334155',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
  },
  submitContainer: {
    padding: 16,
    paddingBottom: 32,
    gap: 8,
    borderTopWidth: 1,
    elevation: 2,
    shadowColor: '#334155',
    shadowOffset: { width: 0, height: -1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  input: {
    marginVertical: 8,
    position: 'relative',
    zIndex: 10,
  },
  submitButton: {
    paddingVertical: 16,
    borderRadius: 8,
    elevation: 3,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  locationCard: {
    borderColor: '#d1d5db',
    marginBottom: 16,
    borderWidth: 1,
  },
  locationHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  locationTitle: {
    fontSize: 14,
    fontWeight: '700',
    borderRadius: 5,
    textAlign: 'center',
    minWidth: 28,
    overflow: 'hidden',
  },
  locationActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 16,
    gap: 10,
  },
  headerAddButton: {
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#1e40af',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    width: 44,
    height: 32,
  },
  headerRemoveButton: {
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#dc2626',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    width: 44,
    height: 32,
  },
  headerButtonContent: {
    height: 32,
    width: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerButtonLabel: {
    fontSize: 25,
    fontWeight: '600',
    height: 20,
    marginTop: 6,
  },
  backButtonContainer: {
    width: 40,
    height: 40,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    margin: 12,
  },
  addLocationButton: {
    borderRadius: 6,
    elevation: 2,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    width: 32,
    height: 28,
  },
  removeLocationButton: {
    borderRadius: 6,
    elevation: 2,
    shadowColor: '#b91c1c',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    width: 32,
    height: 28,
  },
  locationButtonContent: {
    height: 28,
    width: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  locationButtonLabel: {
    fontSize: 20,
    fontWeight: '600',

    paddingVertical: 0,
    marginVertical: 0,
  },
  dialogCancelButton: {
    borderRadius: 6,
    marginRight: 8,
  },
  dialogActionButton: {
    borderRadius: 6,
    elevation: 2,
    shadowColor: '#1e40af',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
  },
});

export default TripEntryScreen;
