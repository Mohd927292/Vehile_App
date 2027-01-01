import React, {
  memo,
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  useEffect,
} from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import Alert from '../../components/AppAlert';
import Text from '../../components/AppText';
import TextInput from '../../components/AppTextInput';
import { useTheme } from '../../hooks/useTheme';
import { openFleetMedia } from '../../services/fleet';
import FleetPicker from './FleetPicker';
import { choices, filtered, monthsOf, rupees } from './ledger';
import { sections } from './FleetLinks';

const facetsByPage = {
  repairs: ['vehicleNo'],
  drivers: ['driverName'],
  bills: ['vehicleNo', 'to', 'partyKey', 'driverName', 'status'],
};
const filters = {
  vehicleNo: ['Vehicle number', 'All vehicles', 'truck-outline'],
  driverName: ['Driver name', 'All drivers', 'account-outline'],
  partyKey: ['Party', 'All parties', 'domain'],
  to: ['Destination', 'All destinations', 'map-marker-outline'],
  status: ['Bill status', 'All statuses', 'cash-check'],
};
const common = [
  ['amount', 'Amount', 124],
  ['dispatchDate', 'Dispatch', 116],
  ['billNumber', 'Bill no.', 130],
  ['partyName', 'Party', 190],
  ['from', 'From', 170],
  ['to', 'To', 170],
];
const vehicle = ['vehicleNo', 'Vehicle', 132];
const driver = ['driverName', 'Driver', 144];
const media = ['media', 'Attachments', 162];
const note = ['note', 'Note', 225];
const columns = {
  repairs: [
    vehicle,
    ['entryDate', 'Repair date', 124],
    common[0],
    media,
    note,
    common[1],
    driver,
    ['billNumber', 'Bill / Trip', 136],
    ...common.slice(3),
  ],
  drivers: [
    driver,
    ['entryDate', 'Entry date', 124],
    common[0],
    ['kind', 'Type', 112],
    media,
    note,
    common[1],
    vehicle,
    ['billNumber', 'Bill / Trip', 136],
    ...common.slice(3),
  ],
  bills: [
    common[2],
    common[0],
    ['status', 'Status', 108],
    ['remainingPaise', 'Outstanding', 138],
    common[1],
    vehicle,
    driver,
    ...common.slice(3),
  ],
};
const keyFor = item => item.id;

function Attachments({ row, tint, text, onDenied }) {
  const [busy, setBusy] = useState('');
  const lock = useRef(false);
  const open = async (kind, save) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(kind);
    try {
      await openFleetMedia(row, kind, save);
    } catch (error) {
      if (error.status === 403 || error.status === 401) {
        onDenied(error);
        return;
      }
      Alert.alert(
        'File unavailable',
        error.message || 'Check your connection and try again.',
      );
    } finally {
      setBusy('');
      lock.current = false;
    }
  };
  if (!row.photo && !row.audio) return <Text style={{ color: text }}>—</Text>;
  return ['photo', 'audio']
    .filter(key => row[key])
    .map(key => {
      const label = key === 'photo' ? 'Receipt' : 'Voice';
      return (
        <View key={key} style={styles.media}>
          <TouchableOpacity
            accessibilityLabel={
              (key === 'photo' ? 'View receipt' : 'Play recording') +
              ' ' +
              row.billNumber
            }
            accessibilityRole="button"
            onPress={() => open(key, false)}
            disabled={!!busy}
            style={styles.open}
          >
            {busy === key ? (
              <ActivityIndicator size="small" color={tint} />
            ) : (
              <Icon
                name={
                  key === 'photo' ? 'file-image-outline' : 'play-circle-outline'
                }
                size={20}
                color={tint}
              />
            )}
            <Text style={[styles.buttonLabel, { color: tint }]}>{label}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={'Save ' + label + ' ' + row.billNumber}
            onPress={() => open(key, true)}
            disabled={!!busy}
            style={styles.action}
          >
            <Icon name="download-outline" size={22} color={tint} />
          </TouchableOpacity>
        </View>
      );
    });
}

const DataRow = memo(function DataRow({ item, page, index, onDenied }) {
  const { colors, isDark } = useTheme();
  const tint = isDark ? '#A9DDFD' : sections[page].color;
  const row = item?.row;
  const deductionColor = isDark ? '#FFBBAF' : '#A02A13';
  const amountColor =
    item?.category === 'deduction' ? deductionColor : colors.text;
  const borderColor = isDark ? '#535B61' : '#CFD7DF';
  const backgroundColor = !row
    ? sections[page].color
    : index % 2
    ? colors.background
    : colors.surface;
  return (
    <View style={[styles.row, { backgroundColor, borderColor }]}>
      {columns[page].map(([field, label, width]) => {
        const money = field === 'amount';
        const value = !row
          ? label
          : field === 'remainingPaise'
          ? rupees(row.remainingPaise)
          : money
          ? rupees(item.paise)
          : field === 'entryDate'
          ? item.date || '—'
          : row[field] || '—';
        return (
          <View key={field} style={[styles.cell, { width, borderColor }]}>
            {row && field === 'media' ? (
              <Attachments
                row={row}
                tint={tint}
                text={colors.text}
                onDenied={onDenied}
              />
            ) : (
              <Text
                selectable={!!row}
                style={[
                  row ? styles.value : styles.heading,
                  money && styles.money,
                  row && { color: money ? amountColor : colors.text },
                ]}
              >
                {value}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
});

export default function FleetTable({
  page,
  scoped,
  position,
  onDenied,
  rows,
  month,
  onMonth,
  search,
  setSearch,
  facets,
  setFacets,
  syncLabel,
}) {
  const { colors, isDark } = useTheme();
  const color = sections[page].color;
  const clearColor = isDark ? '#A9DDFD' : color;
  const query = useDeferredValue(search);
  const list = useRef(null);
  const [origin] = useState(() => ({
    horizontal: { x: position.x, y: 0 },
    vertical: { x: 0, y: position.y },
  }));
  const filtersAtMount = useRef({ query, month, facets });
  const rememberX = useCallback(
    ({ nativeEvent: { contentOffset } }) => {
      position.x = Math.max(0, contentOffset.x);
    },
    [position],
  );
  const rememberY = useCallback(
    ({ nativeEvent: { contentOffset } }) => {
      position.y = Math.max(0, contentOffset.y);
    },
    [position],
  );
  const options = useMemo(
    () =>
      (scoped ? [] : facetsByPage[page]).map(field => ({
        field,
        options: choices(rows, field),
      })),
    [rows, page, scoped],
  );
  const months = useMemo(() => monthsOf(rows), [rows]);
  const matches = useMemo(
    () => filtered(rows, { month, query, facets }),
    [rows, month, query, facets],
  );
  const reset = () => {
    setSearch('');
    setFacets({});
    onMonth('');
  };
  const active = !!search || !!month || Object.values(facets).some(Boolean);
  const width = columns[page].reduce((sum, column) => sum + column[2], 0);
  const renderItem = useCallback(
    ({ item, index }) => (
      <DataRow item={item} page={page} index={index} onDenied={onDenied} />
    ),
    [page, onDenied],
  );
  useEffect(() => {
    const previous = filtersAtMount.current;
    if (
      previous.query === query &&
      previous.month === month &&
      previous.facets === facets
    ) {
      return;
    }
    filtersAtMount.current = { query, month, facets };
    position.y = 0;
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [query, facets, month, position]);
  return (
    <>
      <View style={[styles.line, { backgroundColor: colors.surface }]}>
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          {syncLabel}
        </Text>
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          {matches.length}{' '}
          {page === 'bills'
            ? matches.length === 1
              ? 'Bill'
              : 'Bills'
            : matches.length === 1
            ? 'Entry'
            : 'Entries'}
        </Text>
      </View>
      <View style={styles.controls}>
        <View
          style={[
            styles.search,
            { borderColor: colors.border, backgroundColor: colors.surface },
          ]}
        >
          <Icon name="magnify" size={20} color={colors.textSecondary} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={
              page === 'bills'
                ? 'Search bills or routes'
                : 'Search entries or notes'
            }
            placeholderTextColor={colors.textSecondary}
            style={[styles.input, { color: colors.text }]}
            accessibilityLabel="Search Rank table"
            returnKeyType="search"
          />
          {active && (
            <TouchableOpacity
              accessibilityLabel="Clear all filters"
              accessibilityRole="button"
              style={styles.action}
              onPress={reset}
            >
              <Text style={[styles.buttonLabel, { color: clearColor }]}>
                Clear all
              </Text>
            </TouchableOpacity>
          )}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.filters}
          style={styles.filterBar}
        >
          <FleetPicker
            title={page === 'bills' ? 'Dispatch month' : 'Entry month'}
            all="All months"
            icon="calendar-month-outline"
            options={months}
            value={month}
            onChange={onMonth}
            color={color}
          />
          {options
            .slice()
            .sort(
              (a, b) => Number(!!facets[b.field]) - Number(!!facets[a.field]),
            )
            .map(({ field, options: values }) =>
              !values.length && !facets[field] ? null : (
                <FleetPicker
                  key={field}
                  title={filters[field][0]}
                  all={filters[field][1]}
                  icon={filters[field][2]}
                  value={facets[field] || ''}
                  options={values}
                  onChange={value =>
                    setFacets(current => ({ ...current, [field]: value }))
                  }
                  color={color}
                />
              ),
            )}
        </ScrollView>
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          {page === 'drivers'
            ? 'Grouped by exact driver name · '
            : facets.to
            ? 'Exact destination · Check the Rank party filter · '
            : ''}
          Swipe sideways for more
        </Text>
      </View>
      {!matches.length ? (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>
          {active
            ? 'No matches. Clear filters to see all entries.'
            : 'No entries yet.'}
        </Text>
      ) : (
        <ScrollView
          horizontal
          directionalLockEnabled
          contentOffset={origin.horizontal}
          onScroll={rememberX}
          scrollEventThrottle={32}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          style={styles.fill}
        >
          <View style={[styles.fill, { width }]}>
            <DataRow page={page} />
            <FlatList
              ref={list}
              contentOffset={origin.vertical}
              onScroll={rememberY}
              scrollEventThrottle={32}
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              data={matches}
              renderItem={renderItem}
              keyExtractor={keyFor}
              initialNumToRender={10}
              maxToRenderPerBatch={8}
              windowSize={5}
            />
          </View>
        </ScrollView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  controls: { paddingHorizontal: 12, gap: 7, paddingVertical: 8 },
  heading: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    color: '#FFFFFF',
  },
  line: {
    paddingHorizontal: 14,
    paddingTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  hint: { fontSize: 11 },
  filters: { gap: 6 },
  filterBar: { flexGrow: 0 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
    gap: 6,
  },
  input: { flex: 1, fontSize: 14, minHeight: 44, paddingVertical: 6 },
  row: { flexDirection: 'row', borderBottomWidth: 1 },
  cell: {
    borderRightWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 9,
    justifyContent: 'center',
    minHeight: 40,
  },
  value: { fontSize: 14, lineHeight: 20 },
  money: {
    textAlign: 'right',
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  empty: { padding: 24, textAlign: 'center' },
  open: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
  },
  buttonLabel: { fontWeight: '700', fontSize: 12 },
  media: { flexDirection: 'row', alignItems: 'center' },
  action: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
