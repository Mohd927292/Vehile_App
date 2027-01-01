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

const PartyListScreen = () => {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const request = useRef(0);
  const insets = useSafeAreaInsets();
  const [error, setError] = useState('');
  const loaded = useRef(false);

  const loadParties = useCallback(async (forceRefresh = false) => {
    const id = ++request.current;
    try {
      setLoading(true);
      setError('');

      const summaries = await vehicleTripService.getPartySummaries({
        forceRefresh,
      });
      if (id !== request.current) return;
      loaded.current = true;
      setParties(
        summaries.map(item => ({
          ...item,
          createdAt: parseTripDate(item.lastTripAt),
        })),
      );
    } catch (error) {
      console.error('Error loading parties:', error);
      if (id !== request.current) return;
      setError('Unable to refresh parties. Check your connection and retry.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);

  useWorkspaceRefresh('trips', loadParties, error, () => setParties([]));
  useFocusEffect(
    useCallback(() => {
      loadParties();
      return () => {
        request.current++;
      };
    }, [loadParties]),
  );

  const filteredParties = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return parties.filter(party =>
      String(party.to || '')
        .toLowerCase()
        .includes(query),
    );
  }, [parties, searchQuery]);

  const renderParty = ({ item }) => (
    <TouchableOpacity
      style={[styles.partyCard, { backgroundColor: colors.surface }]}
      accessibilityRole="button"
      accessibilityLabel={`Open party ${item.to}`}
      onPress={() =>
        navigation.navigate('PartyDetails', { partyId: item.id, to: item.to })
      }
    >
      <View style={styles.partyHeader}>
        <Text style={[styles.partyName, { color: colors.text }]}>
          {item.to || 'N/A'}
        </Text>
      </View>
      <Text style={[styles.partyInfo, { color: colors.textSecondary }]}>
        Load: {item.loadCount}
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Browse months for ${item.to}`}
        onPress={() =>
          navigation.navigate('PartyMonths', { partyId: item.id, to: item.to, initialSummary: { to: item.to, loadCount: item.loadCount, monthCounts: item.monthCounts || {} } })
        }
        style={{ paddingVertical: 12 }}
      >
        <Text style={{ color: colors.primary }}>Browse by month</Text>
      </TouchableOpacity>
      <Text style={[styles.partyInfo, { color: colors.textSecondary }]}>
        Last Trip: {item.createdAt ? item.createdAt.toLocaleDateString() : 'Not recorded'}
      </Text>
    </TouchableOpacity>
  );


  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle="light-content" />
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
            <Icon
              name="briefcase-outline"
              size={24}
              color="#fff"
              style={styles.headerIcon}
            />
            <Text style={styles.headerTitle}>Parties</Text>
          </View>
          <Text style={styles.headerSubtitle}>
            {parties.length} part{parties.length !== 1 ? 'ies' : 'y'} registered
          </Text>
        </View>
        <View style={styles.headerRight} />
      </View>

      <TouchableOpacity
        onPress={() =>
          navigation.navigate('PartyDetails', { to: 'All parties' })
        }
        style={{ padding: 16 }}
        accessibilityRole="button"
      >
        <Text style={{ color: colors.primary, fontWeight: '700' }}>
          All parties — complete table
        </Text>
      </TouchableOpacity>
      <View style={styles.searchContainer}>
        <TextInput
          style={[
            styles.searchInput,
            { backgroundColor: colors.surface, color: colors.text },
          ]}
          placeholder="Search parties..."
          placeholderTextColor={colors.textSecondary}
          value={searchQuery}
          onChangeText={setSearchQuery}
          accessibilityLabel="Search parties"
        />
      </View>

      {!!error && <TouchableOpacity accessibilityRole="button" onPress={() => loadParties(true)} style={{ padding: 16 }}><Text style={{ color: colors.danger }}>{error}</Text></TouchableOpacity>}
      {loading && !loaded.current ? <View style={styles.loadingContainer}><ActivityIndicator size="large" color={colors.primary} /></View> : (
        <FlatList
          data={filteredParties}
          renderItem={renderParty}
          keyExtractor={item => item.id}
          contentContainerStyle={[styles.listContent, { flexGrow: 1, paddingBottom: insets.bottom + 20 }]}
          refreshing={loading}
          onRefresh={() => loadParties(true)}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          initialNumToRender={10}
          windowSize={5}
          maxToRenderPerBatch={8}
          ListEmptyComponent={<View style={styles.emptyContainer}><Text style={[styles.emptyText, { color: colors.textSecondary }]}>No parties found</Text></View>}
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
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.4)',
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
  partyCard: {
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
    elevation: 2,
  },
  partyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  partyName: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  partyInfo: {
    marginBottom: 8,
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

export default PartyListScreen;
