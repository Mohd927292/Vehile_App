import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  NativeModules,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import Text from '../../components/AppText';
import Alert from '../../components/AppAlert';
import { openFleetMedia } from '../../services/fleet';

let serial = 0;
const clock = milliseconds => {
  const seconds = Math.floor(milliseconds / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
};

const idle = { position: 0, duration: 0, playing: false };

function fail(error, onDenied) {
  if (error.status === 403 || error.status === 401) onDenied(error);
  else Alert.alert('File unavailable', error.message || 'Try again.');
}

// The active row owns the poll and player. Other cells never render for ticks.
// A token per tap prevents a late download or poll from replacing a newer tap.
function VoiceLine({ row, active, tint, onDenied, trackColor, children }) {
  const [state, setState] = useState(idle);
  const [width, setWidth] = useState(0);
  const mine = useRef(null);
  useEffect(() => () => mine.current?.stop(false), [row]);
  const toggle = async () => {
    const prior = mine.current;
    if (prior) {
      if (state.loading) return prior.stop();
      return prior.control(state.playing ? 'pause' : 'resume');
    }
    active.current?.stop();
    let timer;
    let sequence = 0;
    const id = 'voice-' + ++serial;
    const current = () => mine.current === ticket && active.current === ticket;
    const stop = (update = true) => {
      if (!current()) return;
      clearTimeout(timer);
      active.current = null;
      mine.current = null;
      NativeModules.FleetFiles?.controlVoice?.(id, 'stop', 0)?.catch(() => {});
      if (update) setState(old => ({ ...idle, duration: old.duration }));
    };
    const apply = value => {
      if (!current()) return;
      if (!value) return stop();
      setState(value);
      if (value.playing) timer = setTimeout(() => control('progress'), 225);
    };
    const control = async (action, position = 0) => {
      clearTimeout(timer);
      const request = ++sequence;
      try {
        const value = await NativeModules.FleetFiles.controlVoice(
          id,
          action,
          position,
        );
        if (current() && request === sequence) {
          if (action === 'seek' && value) apply({ ...value, position });
          else apply(value);
        }
      } catch (error) {
        if (current() && request === sequence) {
          stop();
          fail(error, onDenied);
        }
      }
    };
    const ticket = { id, current, stop, control };
    active.current = mine.current = ticket;
    setState(old => ({ ...old, loading: true }));
    try {
      apply(await openFleetMedia(row, 'audio', false, { id, current }));
    } catch (error) {
      if (current()) {
        stop();
        fail(error, onDenied);
      }
    }
  };
  const { position, duration, playing, loading, finished } = state;
  const canSeek = !loading && !!mine.current && duration > 0;
  const percent = duration ? Math.min(100, (100 * position) / duration) : 0;
  const seek = target => {
    if (canSeek)
      mine.current?.control(
        'seek',
        Math.max(0, Math.min(target, duration - 1)),
      );
  };
  const label = loading
    ? 'Cancel'
    : playing
    ? 'Pause'
    : finished
    ? 'Replay'
    : 'Play';
  return (
    <View
      style={[styles.line, styles.player, { backgroundColor: tint + '0D' }]}
    >
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={label + ' recording ' + row.billNumber}
        onPress={toggle}
        style={styles.action}
      >
        {loading ? (
          <ActivityIndicator size="small" color={tint} />
        ) : (
          <Icon
            name={
              playing ? 'pause-circle' : finished ? 'replay' : 'play-circle'
            }
            size={32}
            color={tint}
          />
        )}
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.progress}
        onLayout={e => setWidth(e.nativeEvent.layout.width)}
        onPress={e => {
          if (width)
            seek(Math.round((e.nativeEvent.locationX / width) * duration));
        }}
        accessibilityLabel={'Recording position ' + row.billNumber}
        accessibilityRole="adjustable"
        disabled={!canSeek}
        accessibilityValue={{
          min: 0,
          max: duration,
          now: Math.min(position, duration),
          text: clock(position),
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e =>
          seek(
            position +
              (e.nativeEvent.actionName === 'increment' ? 5000 : -5000),
          )
        }
      >
        <View
          pointerEvents="none"
          style={[styles.track, { backgroundColor: trackColor }]}
        >
          <View
            style={[
              styles.played,
              { width: percent + '%', backgroundColor: tint },
            ]}
          />
          <View
            style={[
              styles.thumb,
              { left: percent + '%', backgroundColor: tint },
            ]}
          />
        </View>
        <Text
          pointerEvents="none"
          style={[styles.timer, { color: tint }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {clock(position)}
          {duration ? ' / ' + clock(duration) : ''}
        </Text>
      </TouchableOpacity>
      {children}
    </View>
  );
}

// Thumbnails live only as long as this table. Queue two visible photos
// at a time, skipping cells scrolled away while a read was in progress.
export function createPreviewQueue() {
  const cache = new Map();
  const pending = new Set();
  let running = 0;
  const pump = () => {
    while (running < 2 && pending.size) {
      const job = pending.values().next().value;
      pending.delete(job);
      running++;
      job().finally(() => {
        running--;
        pump();
      });
    }
  };
  return (row, receive, onDenied) => {
    if (cache.has(row)) {
      receive(cache.get(row));
      return;
    }
    let live = true;
    const run = async () => {
      try {
        const uri = await openFleetMedia(row, 'photo', false, {
          thumbnail: true,
          current: () => live,
        });
        if (
          live &&
          typeof uri === 'string' &&
          uri.startsWith('data:image/jpeg;base64,')
        ) {
          if (cache.size >= 40) cache.delete(cache.keys().next().value);
          cache.set(row, uri);
          receive(uri);
        }
      } catch (error) {
        if (error.status === 403 || error.status === 401) onDenied(error);
      }
    };
    const timer = setTimeout(() => {
      pending.add(run);
      pump();
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
      pending.delete(run);
    };
  };
}

function FleetAttachments({
  row,
  active,
  kind: field,
  tint,
  onDenied,
  borderColor,
  previews,
  visible,
}) {
  const [image, setImage] = useState(null);
  useEffect(() => {
    if (field !== 'photo' || !visible || image?.row === row) return;
    return previews(row, uri => setImage({ row, uri }), onDenied);
  }, [field, visible, image, row, previews, onDenied]);
  const lock = useRef(false);
  const [busy, setBusy] = useState('');
  const open = async (kind, save) => {
    if (lock.current) return;
    lock.current = true;
    active.current?.stop();
    setBusy(save ? kind : 'preview');
    try {
      await openFleetMedia(row, kind, save);
    } catch (error) {
      fail(error, onDenied);
    } finally {
      setBusy('');
      lock.current = false;
    }
  };
  const download = (kind, label) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={'Save ' + label + ' ' + row.billNumber}
      onPress={() => open(kind, true)}
      style={styles.action}
      disabled={!!busy}
    >
      {busy === kind ? (
        <ActivityIndicator color={tint} />
      ) : (
        <Icon name="download-outline" color={tint} size={21} />
      )}
    </TouchableOpacity>
  );
  if (field === 'audio')
    return (
      <VoiceLine
        row={row}
        active={active}
        tint={tint}
        trackColor={borderColor}
        onDenied={onDenied}
      >
        {download('audio', 'Voice')}
      </VoiceLine>
    );
  return (
    <View style={styles.line}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={'View receipt ' + row.billNumber}
        style={[styles.preview, { borderColor, backgroundColor: tint + '10' }]}
        onPress={() => open('photo', false)}
        disabled={!!busy}
      >
        {busy === 'preview' ? (
          <ActivityIndicator color={tint} />
        ) : image?.row === row ? (
          <>
            <Image
              style={styles.image}
              source={{ uri: image.uri }}
              resizeMode="cover"
              fadeDuration={90}
            />
            <View style={styles.badge}>
              <Icon name="magnify-plus-outline" color="#FFFFFF" size={15} />
            </View>
          </>
        ) : (
          <Icon name="image-search-outline" size={24} color={tint} />
        )}
      </TouchableOpacity>
      {download('photo', 'Receipt')}
    </View>
  );
}
export default memo(FleetAttachments);

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  player: { borderRadius: 12 },
  action: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  preview: {
    flex: 1,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    overflow: 'hidden',
  },
  image: { width: '100%', height: '100%' },
  badge: {
    backgroundColor: '#102630B8',
    borderTopLeftRadius: 8,
    position: 'absolute',
    bottom: 0,
    right: 0,
    padding: 2,
  },
  progress: {
    justifyContent: 'center',
    flex: 1,
    minHeight: 44,
    marginHorizontal: 6,
    gap: 5,
  },
  track: { height: 4, borderRadius: 3 },
  played: { height: 4, borderRadius: 3 },
  thumb: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginLeft: -5,
    position: 'absolute',
    top: -3,
  },
  timer: {
    fontWeight: '600',
    fontSize: 11,
    alignSelf: 'center',
    fontVariant: ['tabular-nums'],
  },
});
