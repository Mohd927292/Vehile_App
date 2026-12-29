import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../../components/AppText';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useTheme } from '../../hooks/useTheme';
import { loadFleet, loadRankBills } from '../../services/fleet';
import { canOpenRank, sections } from './FleetLinks';
import FleetOverview from './FleetOverview';
import FleetTable from './FleetTable';
import { currentRankUser, connectRank, resetRankAccess } from './session';
import {
  prepareFleet,
  prepareRows,
  totalRows,
  tripBillFilters,
} from './ledger';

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

function Login({ onLogin, busy, message }) {
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const second = useRef(null);
  const submit = () => {
    if (!busy && email.trim() && password) {
      Keyboard.dismiss();
      onLogin(email.trim(), password);
    }
  };
  const field = [
    styles.field,
    {
      color: colors.text,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
  ];
  return (
    <ScrollView
      contentContainerStyle={styles.login}
      keyboardShouldPersistTaps="handled"
    >
      <Icon name="database-lock-outline" size={42} color={colors.primary} />
      <Text style={[styles.loginTitle, { color: colors.text }]}>
        Connect Rank Billing
      </Text>
      <Text style={[styles.info, { color: colors.textSecondary }]}>
        Use your authorized Rank company account to view bills and costs. Your
        TripTrack login stays separate.
      </Text>
      <TextInput
        value={email}
        onChangeText={setEmail}
        editable={!busy}
        style={field}
        accessibilityLabel="Rank email"
        placeholder="RANK EMAIL"
        placeholderTextColor={colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        returnKeyType="next"
        onSubmitEditing={() => second.current?.focus()}
      />
      <TextInput
        ref={second}
        value={password}
        onChangeText={setPassword}
        editable={!busy}
        style={field}
        accessibilityLabel="Rank password"
        placeholder="RANK PASSWORD"
        placeholderTextColor={colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="current-password"
        secureTextEntry
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      {!!message && (
        <Text
          accessibilityRole="alert"
          style={[styles.info, { color: colors.text }]}
        >
          {message}
        </Text>
      )}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Connect Rank"
        onPress={submit}
        disabled={busy || !email.trim() || !password}
        style={[
          styles.button,
          (busy || !email.trim() || !password) && styles.disabled,
        ]}
      >
        {busy ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={styles.buttonText}>Sign in to Rank</Text>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
}

function Tabs({ page, onChange }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.tabs, { backgroundColor: colors.surface }]}>
      {Object.entries(sections).map(([id, section]) => {
        const selected = page === id;
        const tint = selected ? '#FFFFFF' : colors.textSecondary;
        return (
          <TouchableOpacity
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={section.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(id)}
            style={[styles.tab, selected && { backgroundColor: section.color }]}
          >
            <Icon name={section.icon} size={21} color={tint} />
            <Text style={[styles.tabText, { color: tint }]}>
              {{ repairs: 'Repairs', drivers: 'Drivers' }[id] || section.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function RankWorkspace({ navigation, route }) {
  const { colors } = useTheme();
  const edges = useSafeAreaInsets();
  const [page, setPage] = useState(() =>
    Object.keys(sections).includes(route?.params?.page)
      ? route.params.page
      : 'overview',
  );
  const [email, setEmail] = useState();
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState('');
  const [fleet, setFleet] = useState(null);
  const [bills, setBills] = useState(null);
  const [compare, setCompare] = useState(false);
  const [month, setMonth] = useState(
    () => tripBillFilters(route?.params).month,
  );
  const [search, setSearch] = useState('');
  const [facets, setFacets] = useState(
    () => tripBillFilters(route?.params).facets,
  );
  const [progress, setProgress] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const sessionChange = useRef(false);
  const color = sections[page].color;
  const needsFleet = true;
  const needsBills = page === 'bills' || (page === 'overview' && compare);
  const loading =
    !!email && !message && ((needsFleet && !fleet) || (needsBills && !bills));
  const reload = useCallback(() => {
    setMessage('');
    setProgress(0);
    setFleet(null);
    setBills(null);
    setRefresh(n => n + 1);
  }, []);
  const authenticate = async (address, password) => {
    if (sessionChange.current) return;
    sessionChange.current = true;
    setConnecting(true);
    setMessage('');
    try {
      setEmail(await connectRank(address, password));
    } catch (error) {
      setMessage(error.message || 'Rank sign-in failed.');
    } finally {
      sessionChange.current = false;
      setConnecting(false);
    }
  };
  const logout = async () => {
    if (sessionChange.current) return;
    sessionChange.current = true;
    setConnecting(true);
    setEmail(null);
    setCompare(false);
    setMonth('');
    setSearch('');
    setFacets({});
    reload();
    try {
      await resetRankAccess();
    } catch {
      setMessage('Unable to clear Rank access. Please reconnect.');
    } finally {
      sessionChange.current = false;
      setConnecting(false);
    }
  };
  useEffect(() => {
    let live = true;
    currentRankUser()
      .then(value => {
        if (live) setEmail(value || null);
      })
      .catch(() => {
        if (live) setEmail(null);
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!email) return;
    let state = AppState.currentState;
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && state !== 'active') reload();
      state = next;
    });
    return () => sub.remove();
  }, [email, reload]);
  useEffect(() => {
    if (!email || message) return;
    let live = true;
    const onProgress = count => {
      if (live) setProgress(count);
    };
    async function read() {
      if (needsFleet && !fleet) {
        const result = prepareFleet(await loadFleet({ onProgress }));
        if (!live) return;
        totalRows(result.rows);
        setFleet(result);
      } else if (needsBills && !bills) {
        const result = prepareRows(
          await loadRankBills({ onProgress, billsCursor: fleet.billsCursor }),
          true,
        );
        if (!live) return;
        totalRows(result);
        setBills(result);
      }
    }
    read().catch(error => {
      if (live) setMessage(error.message || 'Unable to read Rank Billing.');
    });
    return () => {
      live = false;
    };
  }, [email, message, needsFleet, needsBills, fleet, bills, refresh]);
  const changePage = id => {
    if (id === page) return;
    Keyboard.dismiss();
    setPage(id);
    setMonth('');
    setSearch('');
    setFacets({});
    setProgress(0);
    if (message) reload();
  };
  return (
    <View
      style={[
        styles.fill,
        { backgroundColor: colors.background, paddingBottom: edges.bottom },
      ]}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: color, paddingTop: edges.top + 6 },
        ]}
      >
        <Action
          icon="chevron-left"
          label="Back"
          onPress={() => navigation.goBack()}
        />
        <View style={styles.fill}>
          <Text style={styles.title}>{sections[page].label}</Text>
          <Text style={styles.account} numberOfLines={1}>
            Rank · {email || 'Company'}
          </Text>
        </View>
        {!!email && (
          <>
            <Action
              icon="refresh"
              label="Refresh Rank"
              onPress={reload}
              disabled={loading}
            />
            <Action icon="logout" label="Disconnect Rank" onPress={logout} />
          </>
        )}
      </View>
      {email === undefined ? (
        <ActivityIndicator style={styles.fill} color={colors.primary} />
      ) : !email ? (
        <Login onLogin={authenticate} busy={connecting} message={message} />
      ) : (
        <>
          <Tabs page={page} onChange={changePage} />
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
              <TouchableOpacity
                accessibilityRole="button"
                onPress={logout}
                style={styles.action}
              >
                <Text style={{ color: colors.text }}>
                  Use another Rank account
                </Text>
              </TouchableOpacity>
            </View>
          ) : loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.info, { color: colors.textSecondary }]}>
                Reading Rank {needsFleet && !fleet ? 'entries' : 'bills'}
                {progress ? ' · ' + progress : ''}…
              </Text>
            </View>
          ) : page === 'overview' ? (
            <FleetOverview
              fleet={fleet}
              bills={bills}
              month={month}
              onMonth={setMonth}
              onCompare={() => setCompare(true)}
            />
          ) : (
            <FleetTable
              key={page}
              page={page}
              rows={page === 'bills' ? bills : fleet[page]}
              month={month}
              onMonth={setMonth}
              search={search}
              setSearch={setSearch}
              facets={facets}
              setFacets={setFacets}
            />
          )}
        </>
      )}
    </View>
  );
}

export default function FleetScreen(props) {
  return canOpenRank(useWorkspace()) ? <RankWorkspace {...props} /> : null;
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
  login: {
    maxWidth: 470,
    alignSelf: 'center',
    width: '100%',
    padding: 24,
    gap: 16,
    flexGrow: 1,
    justifyContent: 'center',
  },
  loginTitle: { fontSize: 24, fontWeight: '800' },
  info: { fontSize: 14, lineHeight: 21 },
  field: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  button: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: sections.overview.color,
  },
  buttonText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  tabs: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  tab: {
    flex: 1,
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 10,
  },
  tabText: { fontSize: 11, fontWeight: '700' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
    gap: 16,
  },
});
