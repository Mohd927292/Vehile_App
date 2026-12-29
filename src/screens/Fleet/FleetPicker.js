import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../../components/AppText';
import TextInput from '../../components/AppTextInput';
import { useTheme } from '../../hooks/useTheme';

export default function FleetPicker({
  title,
  all,
  icon,
  value,
  options,
  onChange,
  color,
}) {
  const { colors, isDark } = useTheme();
  const edges = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const label = useMemo(
    () =>
      value
        ? options.find(option => option.value === value)?.label || 'Unavailable'
        : all,
    [options, value, all],
  );
  const data = useMemo(() => {
    if (!open) return [];
    const query = search.trim().toUpperCase();
    return query
      ? options.filter(option => option.label.toUpperCase().includes(query))
      : options;
  }, [search, open, options]);
  const tint = isDark ? colors.text : color;
  const select = next => {
    onChange(next);
    setOpen(false);
  };
  const renderItem = ({ item }) => (
    <TouchableOpacity
      onPress={() => select(item.value)}
      accessibilityRole="button"
      accessibilityLabel={'Select ' + item.label}
      accessibilityState={{ selected: item.value === value }}
      style={[styles.item, { borderColor: colors.border }]}
    >
      <Text style={[styles.option, { color: colors.text }]}>{item.label}</Text>
      {item.value === value && <Icon color={tint} name="check" size={22} />}
    </TouchableOpacity>
  );
  return (
    <>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={title + ' · ' + label}
        onPress={() => {
          setSearch('');
          setOpen(true);
        }}
        style={[
          styles.chip,
          {
            backgroundColor: value ? color : colors.surface,
            borderColor: value ? color : colors.border,
          },
        ]}
      >
        <Icon name={icon} size={18} color={value ? '#FFFFFF' : tint} />
        <Text
          numberOfLines={1}
          style={[styles.chipLabel, { color: value ? '#FFFFFF' : colors.text }]}
        >
          {label}
        </Text>
        <Icon
          name="chevron-down"
          size={16}
          color={value ? '#FFFFFF' : colors.textSecondary}
        />
      </TouchableOpacity>
      {open && (
        <Modal
          visible
          transparent
          animationType="slide"
          onRequestClose={() => setOpen(false)}
        >
          <View style={[styles.backdrop, { paddingTop: edges.top + 24 }]}>
            <View
              style={[
                styles.sheet,
                {
                  backgroundColor: colors.surface,
                  paddingBottom: edges.bottom + 8,
                },
              ]}
            >
              <View style={styles.row}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {title}
                </Text>
                <TouchableOpacity
                  accessibilityLabel="Close filter"
                  accessibilityRole="button"
                  style={styles.close}
                  onPress={() => setOpen(false)}
                >
                  <Icon name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>
              <TextInput
                value={search}
                onChangeText={setSearch}
                style={[
                  styles.search,
                  { borderColor: colors.border, color: colors.text },
                ]}
                placeholder="Search options"
                placeholderTextColor={colors.textSecondary}
                accessibilityLabel="Search options"
              />
              <FlatList
                data={data}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                keyExtractor={option => option.value}
                ListHeaderComponent={renderItem({
                  item: { label: all, value: '' },
                })}
                renderItem={renderItem}
                ListEmptyComponent={
                  <Text style={[styles.item, { color: colors.textSecondary }]}>
                    No matching entries
                  </Text>
                }
              />
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}
const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    maxHeight: '92%',
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: 16,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  title: { fontSize: 18, fontWeight: '800', flex: 1 },
  close: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    paddingHorizontal: 14,
    minHeight: 46,
    fontSize: 14,
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: 6,
  },
  item: {
    minHeight: 52,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
  },
  option: { fontWeight: '600', fontSize: 14, flex: 1 },
  chip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    maxWidth: 270,
  },
  chipLabel: { fontWeight: '700', fontSize: 12, flexShrink: 1 },
});
