import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  StatusBar,
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Text from './AppText';
import TextInput from './AppTextInput';
import Alert from './AppAlert';
import DateTimePicker from './AppDatePicker';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { tripService } from '../config/firebase';
import { useTheme } from '../hooks/useTheme';
import { useWorkspace } from '../context/WorkspaceContext';
import { canOpenRank } from '../screens/Fleet/FleetLinks';
import { useDebounce } from '../hooks/useDebounce';
import { useTripTableData } from '../hooks/useTripTableData';
import {
  tablePreviewCache,
  tableQueryKey,
} from '../services/tablePreviewCache';
import { getWorkspaceId, LEGACY_WORKSPACE } from '../services/workspace';
import { exportTripReport } from '../services/reportExport';
import { reportAmount } from '../utils/tripReport';
import { loadRecords } from '../utils/loadRecords';
import { selectedExportRows } from '../utils/selectedExportRows';

tablePreviewCache.configureStorage(AsyncStorage);

const imageIcons = {
  pdf: Icon.getImageSourceSync('file-pdf-box', 32, '#c62828'),
  excel: Icon.getImageSourceSync('microsoft-excel', 32, '#217346'),
};
export default function TripTable({ title, vehicleNo, partyId, month }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const gridColor = isDark ? '#60666F' : '#C6CDD4';
  const workspace = useWorkspace();
  const { readOnly, user } = workspace;
  const scope = useRef(getWorkspaceId()).current;
  const [busy, setBusy] = useState(false),
    [search, setSearch] = useState(''),
    [direction, setDirection] = useState('desc'),
    [sortField, setSortField] = useState('dateTimestamp');
  const [fromDate, setFrom] = useState(null),
    [toDate, setTo] = useState(null),
    [datePick, setDatePick] = useState(null),
    [sortOpen, setSortOpen] = useState(false);
  const [selected, setSelected] = useState(new Set()),
    [exportCount, setExportCount] = useState(0);
  const selectedRecords = useRef(new Map()),
    tableList = useRef(null),
    exportBusy = useRef(false);
  const queryText = useDebounce(search, 300);
  const options = useMemo(
    () => ({
      vehicleNo,
      partyId,
      month,
      direction,
      sortField,
      search: queryText,
      fromDate,
      toDate,
      workspaceId: scope,
    }),
    [
      vehicleNo,
      partyId,
      month,
      direction,
      sortField,
      queryText,
      fromDate,
      toDate,
      scope,
    ],
  );
  const page = useCallback(
    async nextCursor => {
      if (scope === LEGACY_WORKSPACE) {
        const result = await tripService.getTripPage({
          vehicleNo,
          direction,
          cursor: nextCursor,
          workspaceId: scope,
        });
        return {
          ...result,
          trips: result.trips
            .flatMap(trip => loadRecords(trip.id, trip))
            .filter(
              row =>
                (!partyId || row.partyId === partyId) &&
                (!month ||
                  row.date?.slice(-4) + '-' + row.date?.slice(3, 5) === month),
            ),
        };
      }
      return tripService.getLoadPage({ ...options, cursor: nextCursor });
    },
    [options, scope, vehicleNo, direction, partyId, month],
  );
  const queryKey = tableQueryKey(user?.uid, scope, options);
  const {
    rows,
    loading,
    preview,
    more,
    error,
    pageNumber,
    reload,
    goToPage,
    pendingRefresh,
  } = useTripTableData({
    queryKey,
    fetchPage: page,
    workspaceId: scope,
    holdRefresh: busy || selected.size > 0,
    onReset: () => {
      selectedRecords.current.clear();
      setSelected(new Set());
    },
    onPageChanged: () =>
      tableList.current?.scrollToOffset({ offset: 0, animated: false }),
  });
  const unavailable =
    busy || loading || preview || pendingRefresh || search !== queryText;
  const selectLoaded = () => {
    for (const row of rows) selectedRecords.current.set(row.id, row);
    setSelected(new Set(selectedRecords.current.keys()));
  };
  const clearSelection = () => {
    selectedRecords.current.clear();
    setSelected(new Set());
  };
  const toggle = useCallback(
    id => {
      if (selectedRecords.current.has(id)) selectedRecords.current.delete(id);
      else {
        const row = rows.find(item => item.id === id);
        if (row) selectedRecords.current.set(id, row);
      }
      setSelected(new Set(selectedRecords.current.keys()));
    },
    [rows],
  );
  const exportFile = async format => {
    if (exportBusy.current || unavailable) return;
    const revision = tablePreviewCache.getRevision();
    const checkExport = () => {
      if (
        getWorkspaceId() !== scope ||
        tablePreviewCache.getRevision() !== revision
      )
        throw new Error(
          'Entries or workspace changed. Refresh and review the table before exporting.',
        );
    };
    exportBusy.current = true;
    setBusy(true);
    setExportCount(selected.size);
    try {
      let data;
      if (selected.size && scope !== LEGACY_WORKSPACE) {
        const selection = [...selectedRecords.current.values()];
        // The preview and selected row objects are never the financial source
        // of truth. Resolve the exact selected IDs from the server again.
        const freshRows = await tripService.getLoadRecordsByIds(
          [...selected],
          scope,
        );
        data = selectedExportRows(freshRows, selection, options);
      } else {
        let nextCursor = null,
          hasMore = true;
        data = [];
        while (hasMore) {
          checkExport();
          const result = await page(nextCursor);
          data.push(
            ...result.trips.filter(
              row => !selected.size || selected.has(row.id),
            ),
          );
          setExportCount(data.length);
          nextCursor = result.cursor;
          hasMore = result.hasMore;
        }
      }
      checkExport();
      await exportTripReport(data, title, format);
    } catch (failure) {
      Alert.alert('Export unavailable', failure.message);
    } finally {
      exportBusy.current = false;
      setBusy(false);
    }
  };
  const remove = useCallback(
    row =>
      Alert.alert(
        'Archive vehicle trip',
        'This archives the vehicle trip and all its pairs. You can restore it from Archive.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Archive',
            onPress: async () => {
              try {
                await tripService.deleteTrip(row.tripId, {
                  workspaceId: scope,
                  selectedRows: [row],
                });
                await reload();
              } catch (failure) {
                Alert.alert('Archive failed', failure.message);
              }
            },
          },
        ],
      ),
    [reload, scope],
  );
  const archiveSelected = () => {
    const byTrip = new Map();
    for (const row of selectedRecords.current.values()) {
      if (!byTrip.has(row.tripId)) byTrip.set(row.tripId, []);
      byTrip.get(row.tripId).push(row);
    }
    Alert.alert(
      'Archive selected vehicle trips',
      `Archive ${byTrip.size} vehicle trip(s), including every pair in those trips? This can include pairs outside the current party filter. Restore them from Archive.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          onPress: async () => {
            setBusy(true);
            let count = 0;
            try {
              for (const [id, selectedRows] of byTrip) {
                await tripService.deleteTrip(id, {
                  workspaceId: scope,
                  selectedRows,
                });
                count++;
              }
            } catch (failure) {
              Alert.alert(
                'Archive stopped',
                `${count} trips archived. ${failure.message}`,
              );
            } finally {
              await reload();
              setBusy(false);
            }
          },
        },
      ],
    );
  };
  const widths = useMemo(
    () => [
      52,
      105,
      150,
      Math.max(
        140,
        ...rows.map(
          row =>
            Math.max(
              ...String(row.driverName || '')
                .split('\n')
                .map(line => line.length),
            ) *
              8 +
            24,
        ),
      ),
      ...['from', 'to'].map(field =>
        Math.max(
          220,
          ...rows.map(
            row =>
              Math.max(
                ...String(row[field] || '')
                  .split('\n')
                  .map(line => line.length),
              ) *
                13 +
              24,
          ),
        ),
      ),
      170,
      100,
    ],
    [rows],
  );
  const totalWidth = widths.reduce((a, b) => a + b, 0);
  const edit = useCallback(
    tripId => navigation.navigate('EditTrip', { tripId }),
    [navigation],
  );
  const renderRow = useCallback(
    ({ item, index }) => (
      <TripTableRow
        item={item}
        index={index}
        checked={selected.has(item.id)}
        selectionMode={selected.size > 0}
        pageNumber={pageNumber}
        widths={widths}
        colors={colors}
        gridColor={gridColor}
        readOnly={readOnly}
        disabled={unavailable}
        toggle={toggle}
        edit={edit}
        remove={remove}
      />
    ),
    [
      selected,
      pageNumber,
      widths,
      colors,
      gridColor,
      readOnly,
      unavailable,
      toggle,
      edit,
      remove,
    ],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar barStyle="light-content" />
      <View
        style={[
          styles.header,
          { backgroundColor: colors.primary, paddingTop: insets.top + 12 },
        ]}
      >
        <TouchableOpacity
          accessibilityLabel="Back"
          onPress={() => navigation.goBack()}
        >
          <Icon name="chevron-left" size={28} color="white" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{title}</Text>
          <Text style={{ color: 'white' }}>
            {month || 'All dates'} · Page {pageNumber + 1} · {rows.length}{' '}
            entries shown
          </Text>
        </View>
        {canOpenRank(workspace) && (!partyId || !!title) && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={
              partyId
                ? 'Rank bills for this exact destination'
                : vehicleNo
                ? 'Rank bills for this exact vehicle'
                : 'All Rank bills'
            }
            onPress={() =>
              navigation.navigate('Fleet', {
                page: 'bills',
                vehicleNo,
                destination: partyId ? title : undefined,
                month,
              })
            }
            style={styles.action}
          >
            <Icon name="file-chart-outline" size={22} color="white" />
            <Text style={{ fontSize: 10, color: 'white' }}>Rank bills</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={[styles.toolbar, { backgroundColor: colors.surface }]}>
        <TextInput
          accessibilityLabel="Search all entries"
          placeholder="Search all entries"
          placeholderTextColor={colors.textSecondary}
          value={search}
          onChangeText={setSearch}
          style={[
            styles.search,
            { color: colors.text, borderColor: colors.border },
          ]}
          editable={scope !== LEGACY_WORKSPACE}
        />
        {['pdf', 'excel'].map(format => (
          <TouchableOpacity
            key={format}
            accessibilityLabel={`Export ${format.toUpperCase()}`}
            disabled={unavailable}
            onPress={() => exportFile(format)}
            style={[styles.action, unavailable && styles.disabled]}
          >
            <Image
              source={imageIcons[format]}
              style={{ width: 30, height: 30 }}
            />
            <Text style={{ fontSize: 10, color: colors.text }}>
              {format.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          accessibilityLabel="Sort entries"
          onPress={() => setSortOpen(true)}
          style={styles.action}
        >
          <Icon name="sort" size={26} color={colors.primary} />
        </TouchableOpacity>
      </View>
      <ScrollView
        horizontal
        style={{ maxHeight: 46 }}
        contentContainerStyle={{
          paddingHorizontal: 12,
          alignItems: 'center',
          gap: 12,
        }}
      >
        <TouchableOpacity
          disabled={scope === LEGACY_WORKSPACE}
          onPress={() => setDatePick('from')}
          style={styles.chip}
        >
          <Text style={{ color: colors.primary }}>
            {fromDate ? fromDate.toLocaleDateString('en-GB') : 'From date'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          disabled={scope === LEGACY_WORKSPACE}
          onPress={() => setDatePick('to')}
          style={styles.chip}
        >
          <Text style={{ color: colors.primary }}>
            {toDate ? toDate.toLocaleDateString('en-GB') : 'To date'}
          </Text>
        </TouchableOpacity>
        {(fromDate || toDate || search) && (
          <TouchableOpacity
            onPress={() => {
              setFrom(null);
              setTo(null);
              setSearch('');
            }}
          >
            <Text style={{ color: colors.primary }}>Clear filters</Text>
          </TouchableOpacity>
        )}
        {!selected.size && rows.length > 0 && (
          <TouchableOpacity disabled={unavailable} onPress={selectLoaded}>
            <Text style={{ color: colors.primary }}>Select loaded rows</Text>
          </TouchableOpacity>
        )}
        {!!selected.size && (
          <>
            <TouchableOpacity disabled={unavailable} onPress={selectLoaded}>
              <Text style={{ color: colors.primary }}>Select loaded</Text>
            </TouchableOpacity>
            {!readOnly && (
              <TouchableOpacity
                disabled={unavailable}
                onPress={archiveSelected}
              >
                <Text style={{ color: colors.primary }}>
                  Archive selected trips
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={clearSelection}>
              <Text style={{ color: colors.primary }}>
                Clear {selected.size} selected
              </Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
      <Text
        style={{
          color: colors.textSecondary,
          fontSize: 11,
          paddingHorizontal: 12,
          paddingBottom: 8,
        }}
      >
        One route per row · Swipe sideways for more · Hold a row to select
      </Text>
      <View style={styles.status} accessibilityLiveRegion="polite">
        {(loading || busy) && (
          <ActivityIndicator size="small" color={colors.primary} />
        )}
        <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
          {exportBusy.current
            ? `Preparing ${exportCount} entries…`
            : loading
            ? preview
              ? 'Saved entries · Updating…'
              : rows.length
              ? 'Updating entries…'
              : 'Loading entries…'
            : pendingRefresh
            ? 'Entries changed · Refresh to review'
            : preview
            ? 'Saved entries · Connect to update and edit'
            : `${rows.length} entries on this page`}
        </Text>
        <TouchableOpacity
          disabled={loading || busy}
          onPress={reload}
          accessibilityLabel="Refresh entries"
          style={styles.refresh}
        >
          <Icon name="refresh" size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>
      {!!error && (
        <TouchableOpacity onPress={reload}>
          <Text style={{ color: '#b42318', padding: 12 }}>{error} · Retry</Text>
        </TouchableOpacity>
      )}
      <ScrollView
        horizontal
        directionalLockEnabled
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
      >
        <View style={{ width: totalWidth, flex: 1 }}>
          <View
            style={[
              styles.row,
              styles.gridHeader,
              { backgroundColor: colors.surface, borderColor: gridColor },
            ]}
          >
            {[
              'SL',
              'Date',
              'Vehicle',
              'Driver',
              'From',
              'To',
              'Amount',
              'Actions',
            ].map((label, index) => (
              <View
                key={label}
                style={[
                  styles.cell,
                  index === 0 && styles.firstCell,
                  { width: widths[index], borderColor: gridColor },
                ]}
              >
                <Text
                  style={[
                    styles.cellText,
                    styles.columnLabel,
                    { color: colors.text },
                  ]}
                >
                  {label}
                </Text>
              </View>
            ))}
          </View>
          <FlatList
            ref={tableList}
            data={rows}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            extraData={selected}
            renderItem={renderRow}
            keyExtractor={item => item.id}
            onRefresh={reload}
            refreshing={loading && rows.length > 0}
            initialNumToRender={12}
            maxToRenderPerBatch={12}
            windowSize={5}
            ListEmptyComponent={
              <Text style={{ padding: 24, color: colors.text }}>
                {loading ? 'Loading entries…' : 'No matching entries.'}
              </Text>
            }
          />
        </View>
      </ScrollView>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          padding: 12,
          paddingBottom: insets.bottom + 12,
          backgroundColor: colors.surface,
        }}
      >
        <TouchableOpacity
          disabled={unavailable || pageNumber === 0}
          onPress={() => goToPage(pageNumber - 1)}
          accessibilityLabel="Previous page"
          style={styles.chip}
        >
          <Text
            style={{
              color:
                unavailable || pageNumber === 0
                  ? colors.textSecondary
                  : colors.primary,
            }}
          >
            ← Previous
          </Text>
        </TouchableOpacity>
        <Text style={{ color: colors.text, padding: 12 }}>
          Page {pageNumber + 1}
          {selected.size ? ` · ${selected.size} selected` : ''}
        </Text>
        <TouchableOpacity
          disabled={unavailable || !more}
          onPress={() => goToPage(pageNumber + 1)}
          accessibilityLabel="Next page"
          style={styles.chip}
        >
          <Text
            style={{
              color:
                unavailable || !more ? colors.textSecondary : colors.primary,
            }}
          >
            Next →
          </Text>
        </TouchableOpacity>
      </View>
      {datePick && (
        <DateTimePicker
          value={(datePick === 'from' ? fromDate : toDate) || new Date()}
          mode="date"
          onChange={(_event, value) => {
            const field = datePick;
            setDatePick(null);
            if (value) {
              value.setHours(
                field === 'from' ? 0 : 23,
                field === 'from' ? 0 : 59,
                field === 'from' ? 0 : 59,
                field === 'from' ? 0 : 999,
              );
              if (field === 'from') {
                setFrom(value);
                if (toDate && value > toDate) setTo(null);
              } else {
                setTo(value);
                if (fromDate && value < fromDate) setFrom(null);
              }
              setSortField('dateTimestamp');
            }
          }}
        />
      )}
      <Modal
        visible={sortOpen}
        transparent
        onRequestClose={() => setSortOpen(false)}
      >
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 22, color: colors.text }}>
              Sort entries
            </Text>
            {[
              ['dateTimestamp', 'Trip date'],
              ['createdAt', 'Entry created'],
              ['amount', 'Amount'],
            ].map(([field, label]) => (
              <TouchableOpacity
                key={field}
                disabled={
                  !!(
                    scope === LEGACY_WORKSPACE ||
                    month ||
                    fromDate ||
                    toDate
                  ) && field !== 'dateTimestamp'
                }
                onPress={() => {
                  setSortField(field);
                  setSortOpen(false);
                }}
                style={styles.chip}
              >
                <Text style={{ color: colors.primary }}>
                  {label}
                  {sortField === field ? ' ✓' : ''}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={styles.chip}
              onPress={() => {
                setDirection(value => (value === 'desc' ? 'asc' : 'desc'));
                setSortOpen(false);
              }}
            >
              <Text style={{ color: colors.primary }}>
                {direction === 'desc'
                  ? 'Descending ↓ — change to ascending'
                  : 'Ascending ↑ — change to descending'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setSortOpen(false)}>
              <Text style={{ color: colors.primary }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
const TripTableRow = React.memo(function TripTableRow({
  item,
  index,
  checked,
  selectionMode,
  pageNumber,
  widths,
  colors,
  gridColor,
  readOnly,
  disabled,
  toggle,
  edit,
  remove,
}) {
  const textColor = /\bNO LOAD\b/i.test(item.to || '')
    ? '#c2410c'
    : colors.text;
  return (
    <TouchableOpacity
      accessibilityRole="checkbox"
      accessibilityState={{ checked: checked, disabled }}
      disabled={disabled}
      onLongPress={() => toggle(item.id)}
      onPress={() => selectionMode && toggle(item.id)}
      style={[
        styles.row,
        {
          backgroundColor: checked
            ? colors.primary + '24'
            : index % 2
            ? colors.background
            : colors.surface,
          borderColor: gridColor,
        },
      ]}
    >
      {[
        checked ? '✓' : pageNumber * 40 + index + 1,
        item.date,
        item.vehicleNo,
        item.driverName,
        item.from,
        item.to,
        reportAmount(item),
      ].map((text, column) => (
        <View
          key={column}
          style={[
            styles.cell,
            column === 0 && styles.firstCell,
            { width: widths[column], borderColor: gridColor },
          ]}
        >
          <Text style={[styles.cellText, { color: textColor }]}>{text}</Text>
        </View>
      ))}
      <View
        style={[
          styles.cell,
          styles.actionCell,
          { width: widths[widths.length - 1], borderColor: gridColor },
        ]}
      >
        {!readOnly && (
          <>
            <TouchableOpacity
              accessibilityLabel="Edit vehicle trip"
              disabled={disabled}
              onPress={() => edit(item.tripId)}
              style={styles.action}
            >
              <Icon name="pencil-outline" size={22} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel="Archive vehicle trip"
              disabled={disabled}
              onPress={() => remove(item)}
              style={styles.action}
            >
              <Icon name="archive-outline" size={22} color={colors.primary} />
            </TouchableOpacity>
          </>
        )}
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  header: { flexDirection: 'row', gap: 10, padding: 16 },
  title: { fontSize: 21, color: 'white', fontWeight: '700' },
  toolbar: { flexDirection: 'row', alignItems: 'center', padding: 10, gap: 8 },
  search: { flex: 1, borderWidth: 1, borderRadius: 10, padding: 10 },
  action: {
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  disabled: { opacity: 0.4 },
  status: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  refresh: {
    marginLeft: 'auto',
    minWidth: 44,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    minHeight: 52,
  },
  gridHeader: { borderTopWidth: 1 },
  cell: {
    borderRightWidth: 1,
    justifyContent: 'center',
  },
  firstCell: { borderLeftWidth: 1 },
  actionCell: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  cellText: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 13,
    lineHeight: 20,
  },
  columnLabel: { fontWeight: '700' },
  chip: { paddingVertical: 12, paddingHorizontal: 8 },
  overlay: {
    flex: 1,
    backgroundColor: '#0008',
    justifyContent: 'center',
    padding: 24,
  },
  modal: { borderRadius: 16, padding: 24 },
});
