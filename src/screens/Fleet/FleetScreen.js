import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Keyboard,
  StatusBar,
  BackHandler,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../../components/AppText';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useTheme } from '../../hooks/useTheme';
import { canOpenRank, sections } from './FleetLinks';
import useRankData from './useRankData';
import FleetTable from './FleetTable';
import FleetDirectory from './FleetDirectory';
import { filtered, tableTotal, tripBillFilters } from './ledger';

const totalLabels = {
  repairs: 'Total',
  drivers: 'Net paid',
  bills: 'Bill total',
};

function Action({ icon, label, onPress, disabled }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={[styles.action, disabled && styles.disabled]}
    >
      <Icon name={icon} size={24} color="#FFFFFF" />
    </TouchableOpacity>
  );
}

function RankWorkspace({ navigation, route, owner, page }) {
  const { colors } = useTheme();
  const edges = useSafeAreaInsets();
  // null shows the card list. An empty string opens the universal table.
  const [entity, setEntity] = useState(() =>
    page !== 'bills' && typeof route?.params?.entity === 'string'
      ? route.params.entity || null
      : null,
  );
  const directory = useRef({ query: '', y: 0 });
  const [month, setMonth] = useState(
    () => tripBillFilters(route?.params).month,
  );
  const [search, setSearch] = useState('');
  const [facets, setFacets] = useState(
    () => tripBillFilters(route?.params).facets,
  );
  const color = sections[page].color;
  const needsBills = page === 'bills';
  // Android's document picker backgrounds the app. Keep only offsets while
  // the table is unmounted and access is checked again on return.
  const position = useRef({ x: 0, y: 0 });
  const { data, progress, message, label, reload, onDenied } = useRankData(
    navigation,
    owner,
    needsBills,
  );
  const listing = !needsBills && entity === null;
  const loading = !message && !data;
  const rows = useMemo(() => {
    if (!data || needsBills) return data;
    const source = data[page];
    if (!entity) return source;
    const field = page === 'repairs' ? 'vehicleNo' : 'driverName';
    // Scope before applying search/month. Clearing filters and live refreshes
    // must never broaden an individual vehicle or driver into the full log.
    return source.filter(item => item.row[field] === entity);
  }, [data, page, entity, needsBills]);
  // The header and the table always use the same filter snapshot, even while
  // the list defers a search or a live update changes the available entries.
  const query = useDeferredValue(search);
  const matches = useMemo(
    () => (listing || !rows ? null : filtered(rows, { month, query, facets })),
    [listing, rows, month, query, facets],
  );
  const total = useMemo(() => matches && tableTotal(matches), [matches]);
  const select = useCallback(({ entity: next, month: selectedMonth }) => {
    Keyboard.dismiss();
    position.current = { x: 0, y: 0 };
    setEntity(next);
    setMonth(selectedMonth);
    setSearch('');
    setFacets({});
  }, []);
  const closeTable = useCallback(() => {
    if (needsBills || entity === null) return false;
    if (route?.params?.entity === entity && route.params.page === page)
      return false;
    select({ entity: null, month: '' });
    return true;
  }, [entity, needsBills, page, route, select]);
  useEffect(() => {
    if (listing || needsBills) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (navigation.isFocused?.() === false) return false;
      return closeTable();
    });
    return () => sub.remove();
  }, [closeTable, listing, navigation, needsBills]);
  const title = needsBills
    ? 'Rank bills'
    : (data && entity) || sections[page].label;
  return (
    <View
      style={[
        styles.fill,
        { backgroundColor: colors.background, paddingBottom: edges.bottom },
      ]}
    >
      <StatusBar barStyle="light-content" />
      <View
        style={[
          styles.header,
          { backgroundColor: color, paddingTop: edges.top + 6 },
        ]}
      >
        <Action
          icon="chevron-left"
          label="Back"
          onPress={() => {
            if (!closeTable()) navigation.goBack();
          }}
        />
        <View style={styles.fill}>
          <Text
            accessibilityRole="header"
            style={styles.title}
            numberOfLines={2}
          >
            {title}
          </Text>
          {matches && !needsBills && (
            <Text style={styles.account} numberOfLines={1}>
              {entity
                ? sections[page].label
                : page === 'repairs'
                ? 'All vehicles'
                : 'All drivers'}
            </Text>
          )}
        </View>
        {total && (
          <View style={styles.total}>
            <Text style={styles.totalLabel}>{totalLabels[page]}</Text>
            <Text
              testID="fleet-total"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={styles.amount}
            >
              {total}
            </Text>
          </View>
        )}
        <Action
          icon="refresh"
          label="Refresh Rank"
          onPress={reload}
          disabled={loading}
        />
      </View>
      {message ? (
        <View style={styles.center}>
          <Text
            accessibilityRole="alert"
            style={[styles.info, { color: colors.text }]}
          >
            {message}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={reload}
            style={styles.button}
          >
            <Text style={styles.buttonText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[styles.info, { color: colors.textSecondary }]}>
            Reading {needsBills ? 'Rank bills' : 'entries'}
            {progress ? ' · ' + progress : ''}…
          </Text>
        </View>
      ) : listing ? (
        <FleetDirectory
          key={page}
          section={page}
          rows={rows}
          onOpen={select}
          position={directory.current}
          onRefresh={reload}
          loading={label === 'Refreshing…'}
        />
      ) : (
        <FleetTable
          key={page}
          position={position.current}
          onDenied={onDenied}
          page={page}
          rows={rows}
          matches={matches}
          query={query}
          scoped={!!entity}
          syncLabel={label}
          month={month}
          onMonth={setMonth}
          search={search}
          setSearch={setSearch}
          facets={facets}
          setFacets={setFacets}
        />
      )}
    </View>
  );
}

export default function FleetScreen(props) {
  const workspace = useWorkspace();
  const params = props.route?.params;
  const page = Object.keys(sections).includes(params?.page)
    ? params.page
    : 'repairs';
  // A new deep link into the same screen must start from its own filters.
  const scope =
    page === 'bills'
      ? [params?.vehicleNo, params?.destination, params?.month]
      : params?.entity;
  return canOpenRank(workspace) ? (
    <RankWorkspace
      key={JSON.stringify([workspace.user.uid, page, scope])}
      {...props}
      page={page}
      owner={workspace.user.uid}
    />
  ) : null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingBottom: 7,
  },
  title: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
  account: { fontSize: 11, fontWeight: '500', color: '#FFFFFF', marginTop: 3 },
  action: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  disabled: { opacity: 0.55 },
  info: { fontSize: 14, lineHeight: 21 },
  button: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#274C82',
  },
  buttonText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  total: { maxWidth: '52%', alignItems: 'flex-end', gap: 2 },
  totalLabel: { color: '#FFFFFF', fontSize: 11, fontWeight: '600' },
  amount: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
    gap: 16,
  },
});
