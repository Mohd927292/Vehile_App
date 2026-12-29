import Text from '../../components/AppText';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { StatusBar, ActivityIndicator, FlatList, StyleSheet, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { vehicleTripService } from '../../config/firebase';
import { useTheme } from '../../hooks/useTheme';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const monthLabel = key => {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
};

export default function PartyMonthScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { colors } = useTheme();
  const { partyId, to, vehicleNo, initialSummary } = route.params || {};
  const [summary, setSummary] = useState(initialSummary || null);
  const request = useRef(0);
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError('');
    try {
      const result = await (vehicleNo
        ? vehicleTripService.getVehicleSummary(vehicleNo)
        : vehicleTripService.getPartySummary(partyId));
      if (id !== request.current) return;
      if (!result) throw new Error('History was not found.');
      setSummary(result);
    } catch (failure) {
      if (id === request.current) setError(failure.message || 'Unable to load months.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [partyId, vehicleNo]);
  useWorkspaceRefresh('trips', reload, error, () => setSummary(null));
  useFocusEffect(
    useCallback(() => {
      reload();
      return () => { request.current++; };
    }, [reload]),
  );

  const months = useMemo(() => Object.entries(summary?.monthCounts || {})
    .filter(
      ([key, count]) =>
        /^\d{4}-(0[1-9]|1[0-2])$/.test(key) && Number(count) > 0,
    )
    .sort(([a], [b]) => b.localeCompare(a)), [summary]);
  const open = month =>
    navigation.navigate(vehicleNo ? 'VehicleDetails' : 'PartyDetails', {
      vehicleNo,
      partyId,
      to: summary?.to || to,
      month,
    });

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.hero, { backgroundColor: colors.primary, paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          accessibilityLabel="Back"
          style={styles.back}
        >
          <Icon name="chevron-left" size={28} color="#fff" />
        </TouchableOpacity>
        <View style={styles.heroText}>
          <Text style={styles.eyebrow}>
            {vehicleNo ? 'VEHICLE HISTORY' : 'PARTY HISTORY'}
          </Text>
          <Text style={styles.title} numberOfLines={2}>
            {summary?.vehicleNo || vehicleNo || summary?.to || to}
          </Text>
          <Text style={styles.subtitle}>
            {summary?.loadCount || 0} {vehicleNo ? 'trips' : 'loads'} across{' '}
            {months.length} {months.length === 1 ? 'month' : 'months'}
          </Text>
        </View>
      </View>
      {!!error && <TouchableOpacity accessibilityRole="button" style={{ padding: 16 }} onPress={reload}>
        <Text style={{ color: colors.danger }}>{error} Tap to retry.</Text>
      </TouchableOpacity>}
      {loading && !summary ? (
        <ActivityIndicator
          style={styles.center}
          size="large"
          color={colors.primary}
        />
      ) : (
        <FlatList
          data={months}
          keyExtractor={item => item[0]}
          refreshing={loading}
          onRefresh={reload}
          ListHeaderComponent={
            <TouchableOpacity
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              onPress={() => open(null)}
            >
              <Icon name="view-list-outline" size={24} color={colors.primary} />
              <View style={styles.cardText}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  All history
                </Text>
                <Text style={{ color: colors.textSecondary }}>
                  Browse every trip in pages
                </Text>
              </View>
              <Icon
                name="chevron-right"
                size={23}
                color={colors.textSecondary}
              />
            </TouchableOpacity>
          }
          renderItem={({ item: [key, count] }) => (
            <TouchableOpacity
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              onPress={() => open(key)}
            >
              <Icon
                name="calendar-month-outline"
                size={24}
                color={colors.primary}
              />
              <View style={styles.cardText}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  {monthLabel(key)}
                </Text>
                <Text style={{ color: colors.textSecondary }}>
                  {count} {vehicleNo ? 'trip' : 'load'}
                  {count === 1 ? '' : 's'}
                </Text>
              </View>
              <Icon
                name="chevron-right"
                size={23}
                color={colors.textSecondary}
              />
            </TouchableOpacity>
          )}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={5}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  hero: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    paddingTop: 50,
    paddingBottom: 24,
    alignItems: 'flex-start',
  },
  back: { marginRight: 12, paddingTop: 2 },
  heroText: { flex: 1 },
  eyebrow: {
    color: '#d9eaff',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  title: { color: '#fff', fontSize: 25, fontWeight: '700', marginTop: 4 },
  subtitle: { color: '#e5efff', fontSize: 13, marginTop: 6 },
  list: { padding: 16, paddingBottom: 40 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
  },
  cardText: { flex: 1, marginHorizontal: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 3 },
  center: { flex: 1, justifyContent: 'center', alignSelf: 'center' },
});
