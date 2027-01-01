import React, {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  useEffect,
} from 'react';
import {
  useWindowDimensions,
  FlatList,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import FleetAttachments, { createPreviewQueue } from './FleetAttachments';
import Text from '../../components/AppText';
import TextInput from '../../components/AppTextInput';
import { useTheme } from '../../hooks/useTheme';
import FleetPicker from './FleetPicker';
import { choices, monthsOf, rupees } from './ledger';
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
const vehicle = ['vehicleNo', 'Vehicle', 118];
const driver = ['driverName', 'Driver', 118];
const note = ['note', 'Note', 225];
const photo = ['photo', 'Photo', 114];
const voiceColumn = ['audio', 'Voice', 208];
const columns = {
  repairs: [
    vehicle,
    ['entryDate', 'Repair date', 112],
    common[0],
    photo,
    voiceColumn,
    note,
    common[1],
    driver,
    ['billNumber', 'Bill / Trip', 136],
    ...common.slice(3),
  ],
  drivers: [
    driver,
    ['entryDate', 'Entry date', 112],
    common[0],
    ['kind', 'Type', 112],
    photo,
    voiceColumn,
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

const DataRow = memo(function DataRow({
  item,
  page,
  index,
  onDenied,
  previews,
  layout,
  visible,
  active,
}) {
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
      {layout.map(([field, label, width]) => {
        const money = field === 'amount';
        const attachment = field === 'photo' || field === 'audio';
        if (row && attachment)
          return (
            <View
              key={field}
              style={[styles.cell, styles.mediaCell, { width, borderColor }]}
            >
              {row[field] ? (
                <FleetAttachments
                  kind={field}
                  row={row}
                  active={active}
                  tint={tint}
                  onDenied={onDenied}
                  borderColor={borderColor}
                  previews={previews}
                  visible={field === 'photo' && visible}
                />
              ) : (
                <Text style={[styles.center, { color: colors.textSecondary }]}>
                  {'\u2014'}
                </Text>
              )}
            </View>
          );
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
            <Text
              selectable={!!row}
              style={[
                row ? styles.value : styles.heading,
                money && styles.money,
                attachment && styles.center,
                row && { color: money ? amountColor : colors.text },
              ]}
            >
              {value}
            </Text>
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
  query,
  matches,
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
  const voice = useRef(null);
  const [previews] = useState(createPreviewQueue);
  const horizontal = useRef(null);
  const { width: viewport } = useWindowDimensions();
  // A single jump frames both media cells even on narrow phones.
  const layout = useMemo(() => {
    if (page === 'bills') return columns.bills;
    const photoWidth = Math.min(
      150,
      Math.max(108, Math.round(viewport * 0.35)),
    );
    const audioWidth = Math.min(300, Math.max(190, viewport - photoWidth));
    return columns[page].map(c =>
      c === photo
        ? [c[0], c[1], photoWidth]
        : c === voiceColumn
        ? [c[0], c[1], audioWidth]
        : c,
    );
  }, [page, viewport]);
  const start =
    page === 'bills'
      ? -1
      : columns[page]
          .slice(0, columns[page].indexOf(photo))
          .reduce((n, c) => n + c[2], 0);
  const photoWidth = layout.find(c => c[0] === 'photo')?.[2] || 0;
  const voiceWidth = layout.find(c => c[0] === 'audio')?.[2] || 0;
  const region = useCallback(
    x => ({
      mediaVisible:
        start >= 0 && x + viewport > start + 18 && x < start + photoWidth - 8,
      atMedia:
        start >= 0 && x >= start - 15 && x < start + photoWidth + voiceWidth,
    }),
    [viewport, start, photoWidth, voiceWidth],
  );
  const [{ atMedia, mediaVisible }, setRegion] = useState(() =>
    region(position.x),
  );
  useEffect(() => {
    setRegion(region(position.x));
  }, [position, region]);
  const [visible, setVisible] = useState(() => new Set());
  const viewChanged = useRef(({ viewableItems }) => {
    setVisible(new Set(viewableItems.map(i => i.item.id)));
  }).current;
  const viewConfig = useRef({ viewAreaCoveragePercentThreshold: 1 }).current;
  const jump = () => {
    const x = atMedia ? 0 : start;
    setRegion(region(x));
    horizontal.current?.scrollTo({ x, animated: true });
  };
  const list = useRef(null);
  const [origin] = useState(() => ({
    horizontal: { x: position.x, y: 0 },
    vertical: { x: 0, y: position.y },
  }));
  const filtersAtMount = useRef({ query, month, facets });
  const rememberX = useCallback(
    ({ nativeEvent: { contentOffset } }) => {
      position.x = Math.max(0, contentOffset.x);
      if (page !== 'bills') {
        const next = region(position.x);
        setRegion(prev =>
          prev.atMedia === next.atMedia &&
          prev.mediaVisible === next.mediaVisible
            ? prev
            : next,
        );
      }
    },
    [position, page, region],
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
  const reset = () => {
    setSearch('');
    setFacets({});
    onMonth('');
  };
  const active = !!search || !!month || Object.values(facets).some(Boolean);
  const width = layout.reduce((sum, column) => sum + column[2], 0);
  const renderItem = useCallback(
    ({ item, index }) => (
      <DataRow
        item={item}
        layout={layout}
        page={page}
        index={index}
        onDenied={onDenied}
        active={voice}
        previews={previews}
        visible={mediaVisible && visible.has(item.id)}
      />
    ),
    [page, onDenied, previews, mediaVisible, visible, layout],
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
    voice.current?.stop();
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
        <View style={styles.tools}>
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
                page === 'bills' ? 'Search bills or routes' : 'Search entries'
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
                <Icon name="close-circle" size={20} color={clearColor} />
              </TouchableOpacity>
            )}
          </View>
          {page !== 'bills' && matches.length > 0 && (
            <TouchableOpacity
              style={[styles.jump, { backgroundColor: clearColor + '12' }]}
              onPress={jump}
              accessibilityRole="button"
              accessibilityLabel={
                atMedia ? 'Show entry details' : 'Show photo and voice columns'
              }
            >
              <Icon
                color={clearColor}
                name={atMedia ? 'arrow-left' : 'image-multiple-outline'}
                size={17}
              />
              <Text style={[styles.jumpLabel, { color: clearColor }]}>
                {atMedia ? 'Details' : 'Media'}
              </Text>
              {!atMedia && (
                <Icon color={clearColor} name="chevron-right" size={17} />
              )}
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.tools}>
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
        </View>
        {page === 'bills' && !!facets.to && (
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            Exact destination · Check the Rank party filter
          </Text>
        )}
      </View>
      {!matches.length ? (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>
          {active
            ? 'No matches. Clear filters to see all entries.'
            : 'No entries yet.'}
        </Text>
      ) : (
        <ScrollView
          ref={horizontal}
          horizontal
          directionalLockEnabled
          contentOffset={origin.horizontal}
          onScroll={rememberX}
          onMomentumScrollEnd={rememberX}
          onScrollEndDrag={rememberX}
          scrollEventThrottle={32}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          style={styles.fill}
        >
          <View style={[styles.fill, { width }]}>
            <DataRow page={page} layout={layout} />
            <FlatList
              ref={list}
              viewabilityConfig={viewConfig}
              onViewableItemsChanged={
                page === 'bills' ? undefined : viewChanged
              }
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
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  hint: { fontSize: 11 },
  filters: { gap: 6 },
  filterBar: { flexGrow: 1, flexShrink: 1 },
  tools: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  jump: {
    minWidth: 94,
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: 9,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  jumpLabel: { fontWeight: '700', fontSize: 12 },
  center: { textAlign: 'center' },
  mediaCell: { paddingHorizontal: 5, paddingVertical: 5, minHeight: 56 },
  search: {
    flex: 1,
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
  action: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
