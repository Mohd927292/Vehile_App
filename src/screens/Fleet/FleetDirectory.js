import React, {
  memo,
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  FlatList,
  Keyboard,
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
import { sections } from './FleetLinks';
import { monthLabel } from './ledger';

const countLabel = n => n + (n === 1 ? ' entry' : ' entries');
const entityKey = item => item.entity;
const monthKey = item => item[0];
const searchable = value => value.trim().toUpperCase().replace(/\s+/g, ' ');

// prepareFleet has already validated and sorted the full snapshot, newest first.
// Only search folds case and whitespace. A blank ID must never match all rows.
function directory(rows, field) {
  const byId = new Map();
  const labels = new Set();
  const ambiguous = new Set();
  let missing = 0;
  for (const { row, date, month } of rows) {
    const entity = row[field];
    if (typeof entity !== 'string' || !entity.trim()) {
      missing++;
      continue;
    }
    let item = byId.get(entity);
    if (!item) {
      const label = searchable(entity);
      if (labels.has(label)) ambiguous.add(label);
      labels.add(label);
      item = {
        entity,
        label,
        lastDate: date ? date.split('-').reverse().join('-') : '',
        bill: row.billNumber || row.billId,
        months: new Map(),
        count: 0,
      };
      byId.set(entity, item);
    }
    item.count++;
    item.months.set(month, (item.months.get(month) || 0) + 1);
  }
  const cards = Array.from(byId.values()).sort((a, b) =>
    a.entity.localeCompare(b.entity),
  );
  return { cards, byId, missing, ambiguous };
}

const Card = memo(function Card({
  item,
  section,
  ambiguous,
  onOpen,
  onBrowse,
}) {
  const { colors, isDark } = useTheme();
  const { color, icon } = sections[section];
  const tint = isDark ? colors.text : color;
  const { entity, lastDate, count } = item;
  const kind = section === 'repairs' ? 'vehicle' : 'driver';
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={'Open ' + kind + ' ' + entity}
        onPress={() => onOpen(entity)}
        style={styles.row}
      >
        <Icon name={icon} color={tint} size={24} />
        <View style={styles.fill}>
          <Text style={[styles.title, { color: colors.text }]}>{entity}</Text>
          <Text style={[styles.detail, { color: colors.textSecondary }]}>
            {countLabel(count)}
            {lastDate ? ' · Last ' + lastDate : ''}
          </Text>
          {ambiguous && (
            <Text style={[styles.detail, { color: colors.textSecondary }]}>
              Last reference {item.bill}
            </Text>
          )}
        </View>
        <Icon name="chevron-right" color={colors.textSecondary} size={22} />
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={'Browse months for ' + entity}
        onPress={() => {
          Keyboard.dismiss();
          onBrowse(entity);
        }}
        style={[styles.browse, { borderTopColor: colors.border }]}
      >
        <Icon name="calendar-month-outline" size={19} color={tint} />
        <Text style={[styles.link, { color: tint }]}>Browse by month</Text>
      </TouchableOpacity>
    </View>
  );
});

function Months({ item, onClose, onOpen }) {
  const { colors } = useTheme();
  const edges = useSafeAreaInsets();
  const months = useMemo(() => [['', item.count], ...item.months], [item]);
  const renderMonth = ({ item: [value, count] }) => {
    const label = value ? monthLabel(value) : 'All history';
    return (
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={'Select ' + label}
        onPress={() => onOpen(item.entity, value)}
        style={[styles.row, styles.month, { borderColor: colors.border }]}
      >
        <Icon
          name={value ? 'calendar-month-outline' : 'table-large'}
          color={colors.textSecondary}
          size={20}
        />
        <Text style={[styles.fill, styles.link, { color: colors.text }]}>
          {label}
        </Text>
        <Text style={[styles.count, { color: colors.textSecondary }]}>
          {countLabel(count)}
        </Text>
        <Icon name="chevron-right" size={20} color={colors.textSecondary} />
      </TouchableOpacity>
    );
  };
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { paddingTop: edges.top + 16 }]}>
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
            <View style={styles.fill}>
              <Text
                style={[styles.title, { color: colors.text }]}
                numberOfLines={2}
              >
                {item.entity}
              </Text>
              <Text style={[styles.detail, { color: colors.textSecondary }]}>
                Browse by month
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close months"
              onPress={onClose}
              style={styles.close}
            >
              <Icon name="close" color={colors.text} size={24} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={months}
            keyExtractor={monthKey}
            renderItem={renderMonth}
          />
        </View>
      </View>
    </Modal>
  );
}

export default function FleetDirectory({
  section,
  rows,
  onOpen,
  position,
  onRefresh,
  loading = false,
}) {
  const { colors } = useTheme();
  const vehicles = section === 'repairs';
  const plural = vehicles ? 'vehicles' : 'drivers';
  const field = vehicles ? 'vehicleNo' : 'driverName';
  const [search, setSearch] = useState(() => position?.query ?? '');
  const [origin] = useState(() => ({ x: 0, y: position?.y ?? 0 }));
  const [browsing, setBrowsing] = useState(null);
  const list = useRef(null);
  const query = useDeferredValue(searchable(search));
  const { cards, byId, missing, ambiguous } = useMemo(
    () => directory(rows, field),
    [rows, field],
  );
  const matches = useMemo(
    () => (query ? cards.filter(card => card.label.includes(query)) : cards),
    [cards, query],
  );
  // Resolve the open picker against the current snapshot after a live refresh.
  const selected = byId.get(browsing);
  const changeSearch = text => {
    if (position) {
      position.query = text;
      position.y = 0;
    }
    setSearch(text);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const remember = useCallback(
    ({ nativeEvent: { contentOffset } }) => {
      if (position) position.y = Math.max(0, contentOffset.y);
    },
    [position],
  );
  const open = useCallback(
    (entity, month = '') => {
      Keyboard.dismiss();
      setBrowsing(null);
      onOpen({ entity, month });
    },
    [onOpen],
  );
  const renderItem = useCallback(
    ({ item }) => (
      <Card
        item={item}
        section={section}
        ambiguous={ambiguous.has(item.label)}
        onOpen={open}
        onBrowse={setBrowsing}
      />
    ),
    [section, ambiguous, open],
  );
  return (
    <View style={styles.fill}>
      <TouchableOpacity
        style={[
          styles.row,
          styles.all,
          { backgroundColor: sections[section].color },
        ]}
        accessibilityRole="button"
        accessibilityLabel={'All ' + plural + ' — complete table'}
        onPress={() => open('')}
      >
        <Icon name="table-large" color="#FFFFFF" size={23} />
        <View style={styles.fill}>
          <Text style={[styles.title, styles.white]}>All {plural}</Text>
          <Text style={[styles.detail, styles.white]}>
            Complete table · {countLabel(rows.length)}
          </Text>
        </View>
        <Icon name="chevron-right" color="#FFFFFF" size={22} />
      </TouchableOpacity>
      <View
        style={[
          styles.search,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Icon name="magnify" size={21} color={colors.textSecondary} />
        <TextInput
          style={[styles.input, { color: colors.text }]}
          value={search}
          onChangeText={changeSearch}
          accessibilityLabel={'Search ' + plural}
          placeholder={
            vehicles ? 'Search vehicle number' : 'Search driver name'
          }
          placeholderTextColor={colors.textSecondary}
          returnKeyType="search"
        />
        {!!search && (
          <TouchableOpacity
            onPress={() => changeSearch('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            style={styles.close}
          >
            <Icon name="close" size={21} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
      {!!missing && (
        <Text style={[styles.warning, { color: colors.textSecondary }]}>
          {countLabel(missing)} without a{' '}
          {vehicles ? 'vehicle number' : 'driver name'} in the complete table
        </Text>
      )}
      <FlatList
        ref={list}
        contentOffset={origin}
        onScroll={remember}
        scrollEventThrottle={64}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={matches}
        keyExtractor={entityKey}
        onRefresh={onRefresh}
        refreshing={loading}
        initialNumToRender={8}
        windowSize={5}
        maxToRenderPerBatch={8}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.textSecondary }]}>
            No {plural} found
          </Text>
        }
      />
      {!!selected && (
        <Months
          item={selected}
          onClose={() => setBrowsing(null)}
          onOpen={open}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  all: { marginHorizontal: 14, marginTop: 12, borderRadius: 14 },
  white: { color: '#FFFFFF' },
  title: { fontSize: 16, fontWeight: '800' },
  detail: { fontSize: 12, fontWeight: '500', marginTop: 4 },
  link: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  search: {
    marginVertical: 10,
    marginHorizontal: 14,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
  },
  input: { flex: 1, minHeight: 46, paddingHorizontal: 10, fontSize: 14 },
  close: {
    height: 46,
    width: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warning: { fontSize: 12, marginHorizontal: 16, marginBottom: 10 },
  list: { paddingHorizontal: 14, paddingBottom: 20 },
  card: { borderWidth: 1, borderRadius: 14, marginBottom: 10 },
  browse: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 46,
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  empty: { textAlign: 'center', paddingVertical: 32, fontSize: 15 },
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
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  month: { borderTopWidth: StyleSheet.hairlineWidth, minHeight: 54 },
  count: { fontSize: 12, flexShrink: 1, textAlign: 'right' },
});
