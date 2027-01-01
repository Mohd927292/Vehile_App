import Text from '../../components/AppText';
import TextInput from '../../components/AppTextInput';
import React, { useState, useCallback, useMemo, useRef } from 'react';
import { View, TouchableOpacity, Pressable, StyleSheet, FlatList, ActivityIndicator, Modal, StatusBar } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { customerService } from '../../config/firebase';
import { useTheme } from '../../hooks/useTheme';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

const CustomerList = () => {
  const { colors, isDark } = useTheme();
  const { readOnly } = useWorkspace();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const request = useRef(0);
  const loaded = useRef(false);
  const [customers, setCustomers] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [menuVisible, setMenuVisible] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  const loadCustomers = useCallback(async () => {
    const id = ++request.current;
    try {
      setLoading(true);
      setError('');
      const customerData = await customerService.getCustomers();
      if (id !== request.current) return;
      loaded.current = true;
      setCustomers(customerData);
    } catch (error) {
      console.error('Error loading customers:', error);
      if (id === request.current) setError(error.message || 'Unable to load customers.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);

  useWorkspaceRefresh('customers', loadCustomers, error, () => {
    setCustomers([]); setSelectedCustomer(null); setMenuVisible(false);
  });
  useFocusEffect(useCallback(() => {
    loadCustomers();
    return () => { request.current++; };
  }, [loadCustomers]));

  const filteredCustomers = useMemo(() => {
    const queryText = searchQuery.trim().toLowerCase();
    if (!queryText) return customers;
    return customers.filter(customer =>
      [customer.msName, customer.phoneNo, customer.gstin]
        .some(value => String(value || '').toLowerCase().includes(queryText))
    );
  }, [customers, searchQuery]);

  const handleSearch = (query) => {
    setSearchQuery(query);
  };

  const openMenu = (customer) => {
    if (readOnly) return;
    setSelectedCustomer(customer);
    setMenuVisible(true);
  };

  const closeMenu = () => {
    setMenuVisible(false);
    setSelectedCustomer(null);
  };

  const handleEditCustomer = () => {
    closeMenu();
    navigation.navigate('EditCustomer', { customer: selectedCustomer });
  };

  const renderCustomer = ({ item }) => (
    <TouchableOpacity 
      style={[styles.customerCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
      activeOpacity={0.7}
      accessibilityRole={readOnly ? undefined : 'button'}
      accessibilityLabel={readOnly ? undefined : `Edit ${item.msName}`}
      onPress={() => openMenu(item)}
    >
      <View style={styles.customerHeader}>
        <View style={[styles.avatarContainer, { backgroundColor: colors.primary }]}>
          <Text style={styles.avatarText}>{item.msName?.charAt(0)?.toUpperCase()}</Text>
        </View>
        <View style={styles.customerInfo}>
          <Text style={[styles.customerName, { color: colors.text }]} numberOfLines={1}>{item.msName}</Text>
          {!!item.phoneNo && <Text style={[styles.customerPhone, { color: colors.textSecondary }]}>{item.phoneNo}</Text>}
        </View>
        {!readOnly && <Icon name="dots-vertical" size={24} color={colors.textSecondary} />}
      </View>
      {(!!item.gstin || !!item.address1) && <View style={[styles.customerDetails, { borderTopColor: colors.border }]}>
        {!!item.gstin && <Text style={[styles.customerGstin, { color: colors.textSecondary }]} numberOfLines={1}>GSTIN: {item.gstin}</Text>}
        {!!item.address1 && <Text style={[styles.customerAddress, { color: colors.textSecondary }]} numberOfLines={2}>{item.address1}</Text>}
      </View>}
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.surface} />
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top + 12 }]}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back" style={{ padding: 12 }}><Text style={{ color: colors.primary }}>‹ Back</Text></TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Customers</Text>
          </View>
          <View style={[styles.customerCountBadge, { backgroundColor: colors.background, borderColor: colors.border }]}>
            <Text style={[styles.customerCountBadgeText, { color: colors.text }]}>{filteredCustomers.length}</Text>
          </View>
        </View>
      </View>

      {/* Search Bar */}
      <View style={[styles.searchContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Icon name="magnify" size={22} color={colors.textSecondary} style={styles.searchIcon} />
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          placeholder="Search by name, phone, or GSTIN..."
          value={searchQuery}
          onChangeText={handleSearch}
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel="Search customers"
        />
      </View>

      {/* Customer List */}
      {!!error && <TouchableOpacity onPress={loadCustomers}><Text style={{ color: colors.danger, padding: 16 }}>{error} Tap to retry.</Text></TouchableOpacity>}
      {loading && !loaded.current ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading customers...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredCustomers}
          renderItem={renderCustomer}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.listContainer, { flexGrow: 1, paddingBottom: insets.bottom + 100 }]}
          showsVerticalScrollIndicator={false}
          refreshing={loading}
          onRefresh={loadCustomers}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          ListEmptyComponent={<View style={styles.emptyContainer}>
            <Icon name="account-group-outline" size={48} color={colors.textSecondary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No customers found</Text>
            <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
              {searchQuery ? 'Try adjusting your search' : readOnly ? 'No customers in this account' : 'Add your first customer to get started'}
            </Text>
          </View>}
        />
      )}

      {/* Floating Action Button */}
      {!readOnly && <TouchableOpacity
        style={[styles.fab, { backgroundColor: colors.primary, bottom: insets.bottom + 20 }]}
        onPress={() => navigation.navigate('AddCustomer')}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Add customer"
      >
        <Icon name="plus" size={28} color="#fff" />
      </TouchableOpacity>}

      {/* Menu Modal */}
      <Modal
        visible={menuVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={closeMenu}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeMenu} accessibilityLabel="Close customer menu" />
          <View style={[styles.menuContainer, { backgroundColor: colors.surface }]}>
            <TouchableOpacity 
              style={styles.menuItem}
              onPress={handleEditCustomer}
            >
              <Icon name="pencil-outline" size={22} color={colors.primary} style={styles.menuItemIcon} />
              <Text style={[styles.menuText, { color: colors.primary }]}>Edit Customer</Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={styles.menuItem}
              onPress={closeMenu}
            >
              <Icon name="close" size={22} color={colors.textSecondary} style={styles.menuItemIcon} />
              <Text style={[styles.menuText, { color: colors.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 50,
    paddingBottom: 20,
    borderBottomWidth: 1,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
    zIndex: 2,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  customerCount: {
    marginTop: 4,
    fontSize: 13,
    color: '#64748b',
    fontWeight: '500',
  },
  customerCountBadge: {
    minWidth: 44,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customerCountBadgeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  searchIcon: {
    fontSize: 18,
    marginRight: 12,
    color: '#64748b',
  },
  searchInput: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 16,
  },
  listContainer: {
    paddingHorizontal: 16,
    paddingBottom: 100,
  },
  customerCard: {
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  customerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  avatarContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
  },
  customerInfo: {
    flex: 1,
  },
  customerName: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 2,
  },
  customerPhone: {
    fontSize: 14,
    fontWeight: '500',
  },
  menuButton: {
    padding: 8,
  },
  menuIcon: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  customerDetails: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  customerGstin: {
    fontSize: 13,
    marginBottom: 4,
    fontWeight: '500',
  },
  customerAddress: {
    fontSize: 13,
    lineHeight: 18,
  },
  fab: {
    position: 'absolute',
    bottom: 50,
    right: 40,
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  fabIcon: {
    fontSize: 24,
    color: '#fff',
    fontWeight: '300',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    fontWeight: '500',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  emptyIcon: {
    fontSize: 64,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuContainer: {
    borderRadius: 16,
    minWidth: 200,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  menuItemIcon: {
    fontSize: 16,
    marginRight: 12,
  },
  menuText: {
    fontSize: 16,
    fontWeight: '500',
  },
});

export default CustomerList;
