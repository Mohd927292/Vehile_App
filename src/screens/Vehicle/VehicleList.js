import Text from '../../components/AppText';
import TextInput from '../../components/AppTextInput';
import React, { useState, useCallback, useMemo, useRef } from 'react';
import { StatusBar, View, TouchableOpacity, StyleSheet, FlatList, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { vehicleTripService } from '../../config/firebase';
import { useTheme } from '../../hooks/useTheme';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
import { parseTripDate } from '../../utils/tripData';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const VehicleList = () => {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const request = useRef(0);
  const insets = useSafeAreaInsets();
  const [error, setError] = useState('');
  const loaded = useRef(false);

  const loadVehicles = useCallback(async (forceRefresh = false) => {
    const id = ++request.current;
    try {
      setLoading(true);
      setError('');
      const summaries = await vehicleTripService.getVehicleSummaries({
        forceRefresh,
      });
      if (id !== request.current) return;
      loaded.current = true;
      setVehicles(
        summaries.map(item => ({
          ...item,
          createdAt: parseTripDate(item.lastTripAt),
        })),
      );
    } catch (error) {
      console.error('Error loading vehicles:', error);
      if (id !== request.current) return;
      setError('Unable to refresh vehicles. Check your connection and retry.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);

  useWorkspaceRefresh('trips', loadVehicles, error, () => setVehicles([]));
  useFocusEffect(
    useCallback(() => {
      loadVehicles();
      return () => {
        request.current++;
      };
    }, [loadVehicles]),
  );

  const filteredVehicles = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return vehicles.filter(vehicle =>
      String(vehicle.vehicleNo || '')
        .toLowerCase()
        .includes(query),
    );
  }, [vehicles, searchQuery]);

  const renderVehicle = ({ item }) => (
    <TouchableOpacity
      style={[styles.vehicleCard, { backgroundColor: colors.surface }]}
      accessibilityRole="button"
      accessibilityLabel={`Open vehicle ${item.vehicleNo}`}
      onPress={() =>
        navigation.navigate('VehicleDetails', { vehicleNo: item.vehicleNo })
      }
    >
      <View style={styles.vehicleHeader}>
        <Text style={[styles.vehicleNumber, { color: colors.text }]}>
          {item.vehicleNo || 'N/A'}
        </Text>
      </View>

      <Text style={[styles.vehicleInfo, { color: colors.textSecondary }]}>
        Trip Count: {item.loadCount}
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Browse months for ${item.vehicleNo}`}
        onPress={() =>
          navigation.navigate('PartyMonths', { vehicleNo: item.vehicleNo, initialSummary: { vehicleNo: item.vehicleNo, loadCount: item.loadCount, monthCounts: item.monthCounts || {} } })
        }
        style={{ paddingVertical: 12 }}
      >
        <Text style={{ color: colors.primary }}>Browse by month</Text>
      </TouchableOpacity>
      <Text style={[styles.vehicleInfo, { color: colors.textSecondary }]}>
        Last Trip: {item.createdAt ? item.createdAt.toLocaleDateString() : 'Not recorded'}
      </Text>
    </TouchableOpacity>
  );


  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle="light-content" />
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.primary, paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backButtonContainer}
        >
          <Icon name="chevron-left" size={28} color="#fff" />
        </TouchableOpacity>
        <View style={styles.headerContent}>
          <View style={styles.titleContainer}>
            <Icon name="car" size={24} color="#fff" style={styles.headerIcon} />
            <Text style={styles.headerTitle}>Vehicles</Text>
          </View>
          <Text style={styles.headerSubtitle}>
            {vehicles.length} vehicle{vehicles.length !== 1 ? 's' : ''}{' '}
            registered
          </Text>
        </View>
        <View style={styles.headerRight} />
      </View>

      <TouchableOpacity
        onPress={() => navigation.navigate('TripList')}
        style={{ padding: 16 }}
        accessibilityRole="button"
      >
        <Text style={{ color: colors.primary, fontWeight: '700' }}>
          All vehicles — complete table
        </Text>
      </TouchableOpacity>
      <View style={styles.searchContainer}>
        <TextInput
          style={[
            styles.searchInput,
            { backgroundColor: colors.surface, color: colors.text },
          ]}
          placeholder="Search vehicles..."
          placeholderTextColor={colors.textSecondary}
          value={searchQuery}
          onChangeText={setSearchQuery}
          accessibilityLabel="Search vehicles"
        />
      </View>

      {!!error && <TouchableOpacity accessibilityRole="button" onPress={() => loadVehicles(true)} style={{ padding: 16 }}><Text style={{ color: colors.danger }}>{error}</Text></TouchableOpacity>}
      {loading && !loaded.current ? <View style={styles.loadingContainer}><ActivityIndicator size="large" color={colors.primary} /></View> : (
        <FlatList
          data={filteredVehicles}
          renderItem={renderVehicle}
          keyExtractor={item => item.vehicleNo}
          contentContainerStyle={[styles.listContent, { flexGrow: 1, paddingBottom: insets.bottom + 20 }]}
          refreshing={loading}
          onRefresh={() => loadVehicles(true)}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          initialNumToRender={10}
          windowSize={5}
          maxToRenderPerBatch={8}
          ListEmptyComponent={<View style={styles.emptyContainer}><Text style={[styles.emptyText, { color: colors.textSecondary }]}>No vehicles found</Text></View>}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
    padding: 16,
    paddingTop: 50,
    paddingBottom: 20,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  backButtonContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  headerContent: {
    flex: 1,
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerIcon: {
    marginRight: 10,
  },
  headerRight: {
    width: 44,
  },
  headerTitle: {
    color: 'white',
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  headerSubtitle: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 4,
    letterSpacing: 0.3,
  },
  searchContainer: {
    padding: 16,
    paddingBottom: 8,
  },
  searchInput: {
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    elevation: 2,
  },
  listContent: {
    padding: 16,
  },
  vehicleCard: {
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
    elevation: 2,
  },
  vehicleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  vehicleNumber: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  vehicleInfo: {
    marginBottom: 8,
  },
  routesContainer: {
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    paddingTop: 8,
  },
  routesTitle: {
    fontWeight: 'bold',
    marginBottom: 4,
    color: '#444',
  },
  routeItem: {
    marginBottom: 4,
  },
  routeText: {
    color: '#666',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 16,
  },
});

export default VehicleList;
