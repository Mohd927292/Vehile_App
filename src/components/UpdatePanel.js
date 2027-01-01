import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  NativeModules,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { latestRelease } from '../services/tripRelease';
import { useTheme } from '../hooks/useTheme';
import Text from './AppText';

const updater = NativeModules.TripUpdates;

export default function UpdatePanel() {
  return updater?.enabled ? <ReleasePanel /> : null;
}

function ReleasePanel() {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const [release, setRelease] = useState(null);
  const [state, setState] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(false);
  const run = useCallback(async (action, item) => {
    if (running.current) return;
    running.current = true;
    if (action !== 'poll') setBusy(true);
    try {
      if (!item) {
        item = await latestRelease(updater.code, action === 'manual');
        if (!mounted.current) return;
        setRelease(item);
        if (!item) {
          await updater.update('cleanup', 0, '', 0);
          if (mounted.current) setState(action === 'manual' ? 'current' : '');
          return;
        }
        action = 'auto';
      }
      const result = await updater.update(
        action,
        item.build,
        item.sha256,
        item.bytes,
      );
      if (mounted.current) setState(result);
    } catch {
      if (mounted.current)
        setState(item ? 'failed' : action === 'manual' ? 'offline' : '');
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    const sub = AppState.addEventListener('change', value =>
      setActive(value === 'active'),
    );
    return () => {
      mounted.current = false;
      sub.remove();
    };
  }, []);
  useEffect(() => {
    if (active && focused) run('auto');
  }, [active, focused, run]);
  const downloading =
    state.startsWith('progress:') || state === 'wifi' || state === 'paused';
  useEffect(() => {
    if (!focused || !active || !release || !downloading) return;
    const timer = setInterval(
      () => run('poll', release),
      state.startsWith('progress:') ? 1800 : 6000,
    );
    return () => clearInterval(timer);
  }, [active, focused, release, downloading, state, run]);
  const button = (label, action) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={() => run(action, action === 'manual' ? null : release)}
      style={styles.button}
    >
      <Text style={{ fontWeight: '700', color: colors.primary }}>{label}</Text>
    </Pressable>
  );
  const install = state === 'ready' || state === 'permission';
  const status =
    {
      ready: 'Ready to install. Save any open work first.',
      permission: 'Allow updates from TripTrack, then tap Install again.',
      wifi: 'Waiting for an unmetered connection',
      paused: 'Waiting for network',
      failed: 'Update could not be verified or downloaded.',
      later: 'Update postponed. Choose a network to download.',
    }[state] ||
    (state.startsWith('progress:')
      ? 'Downloading ' + state.slice(9) + '%'
      : 'Checking update');
  return release ? (
    <View
      style={[
        styles.panel,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={{ color: colors.text, fontWeight: '700' }}>
        TripTrack {release.version} · {Math.ceil(release.bytes / 1048576)} MB
      </Text>
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: colors.textSecondary }}
      >
        {busy ? 'Please wait…' : status}
      </Text>
      <View style={styles.row}>
        {install && button('Install', 'install')}
        {(state === 'later' || state === 'failed') &&
          button('Download on Wi-Fi', 'retry')}
        {(state === 'wifi' || state === 'failed' || state === 'later') &&
          button('Use mobile data', 'mobile')}
        {state !== 'later' && button('Later', 'later')}
      </View>
    </View>
  ) : (
    <View style={styles.row}>
      <Text style={{ color: colors.textSecondary }}>
        v{updater.version}
        {state === 'current'
          ? ' · Up to date'
          : state === 'offline'
          ? ' · Check failed'
          : ''}
      </Text>
      {button(busy ? 'Checking…' : 'Check for updates', 'manual')}
    </View>
  );
}
const styles = StyleSheet.create({
  panel: {
    borderWidth: 1,
    padding: 14,
    borderRadius: 16,
    gap: 6,
    marginVertical: 10,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  button: { minHeight: 44, paddingHorizontal: 4, justifyContent: 'center' },
});
