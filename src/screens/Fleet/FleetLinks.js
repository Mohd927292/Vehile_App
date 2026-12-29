import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import Text from '../../components/AppText';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useTheme } from '../../hooks/useTheme';

export const sections = {
  overview: { label: 'Overview', icon: 'chart-box-outline', color: '#274C82' },
  repairs: { label: 'Vehicle repairs', icon: 'car-wrench', color: '#006D64' },
  drivers: {
    label: 'Driver payments',
    icon: 'account-cash-outline',
    color: '#934600',
  },
  bills: { label: 'Bills', icon: 'file-chart-outline', color: '#424692' },
};

export function canOpenRank({ isAdmin, readOnly, member, workspace, user }) {
  return !!(
    isAdmin &&
    !readOnly &&
    member?.active === true &&
    member.role === 'admin' &&
    user?.uid &&
    member.id === user.uid &&
    workspace?.id === user.uid
  );
}

export default function FleetLinks() {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const session = useWorkspace();
  if (!canOpenRank(session)) return null;
  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Text style={[styles.title, { color: colors.text }]}>Rank Billing</Text>
        <Text style={[styles.kicker, { color: colors.textSecondary }]}>
          Company · Read only
        </Text>
      </View>
      <View style={styles.grid}>
        {Object.entries(sections).map(([page, { label, icon, color }]) => (
          <TouchableOpacity
            key={page}
            accessibilityRole="button"
            accessibilityLabel={`Rank ${label}`}
            onPress={() => navigation.navigate('Fleet', { page })}
            style={[
              styles.link,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={[styles.badge, { backgroundColor: color }]}>
              <Icon name={icon} size={23} color="#FFFFFF" />
            </View>
            <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12, marginTop: 8 },
  heading: {
    alignItems: 'center',
    justifyContent: 'space-between',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  title: { fontSize: 18, fontWeight: '800' },
  kicker: { fontSize: 11, letterSpacing: 0.4, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  link: {
    flexGrow: 1,
    flexBasis: '45%',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
  },
  label: { fontWeight: '700', fontSize: 15 },
  badge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
