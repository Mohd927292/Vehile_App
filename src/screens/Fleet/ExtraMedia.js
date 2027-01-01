import React, { useEffect, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  NativeModules,
  PermissionsAndroid,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import Text from '../../components/AppText';
import Alert from '../../components/AppAlert';
import { useTheme } from '../../hooks/useTheme';

const { FleetCapture, FleetFiles } = NativeModules;
let serial = 0;
const maxSeconds = 240;
// Firestore uses a single atomic write per trip and 8,400,000 base64
// characters for all its media. Allow both receipts and two full voice notes.
const tripChars = 8400000;
const photoChars = 1400000;
const voiceChars = 2800000;
const size = file => file?.data?.length ?? file?.chars ?? 0;

export function photoBudget(extras, slot) {
  const sibling = extras?.[slot === 'repair' ? 'driver' : 'repair']?.media;
  const own = extras?.[slot]?.media;
  const otherPhoto = size(sibling?.photo);
  const ownVoice = size(own?.audio);
  const otherVoice = size(sibling?.audio);
  const free = tripChars - otherPhoto - ownVoice - otherVoice;
  const reserved =
    (otherPhoto ? 0 : photoChars) +
    (ownVoice ? 0 : voiceChars) +
    (otherVoice ? 0 : voiceChars);
  // Older drafts can exceed the new per-file targets. Let them use the
  // remaining space without modifying any already attached media.
  const available = free - reserved >= 64000 ? free - reserved : free;
  return Math.floor(Math.max(0, Math.min(available, photoChars)) / 4) * 3;
}

function Action({ label, icon, color, disabled, children, ...handlers }) {
  return (
    <Pressable
      {...handlers}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.button,
        { borderColor: color, opacity: disabled ? 0.5 : pressed ? 0.74 : 1 },
      ]}
    >
      <Icon name={icon} color={color} size={21} />
      <Text style={[styles.caption, { color }]}>{children || label}</Text>
    </Pressable>
  );
}

export default function ExtraMedia({
  extras,
  slot,
  value,
  onChange,
  disabled,
  color,
  onBusy,
}) {
  const { colors, isDark } = useTheme();
  const tint = isDark ? colors.text : color;
  const active = useRef(null);
  const current = useRef();
  current.current = { value, onBusy, onChange };
  const [busy, setBusy] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [hint, setHint] = useState('');

  const begin = kind => {
    if (active.current || disabled) return;
    Keyboard.dismiss();
    const op = { id: String(++serial), kind };
    active.current = op;
    setBusy(kind);
    setHint('');
    onBusy?.(true);
    return op;
  };
  const done = op => {
    if (active.current !== op) return;
    clearInterval(op.timer);
    active.current = null;
    setBusy('');
    current.current.onBusy?.(false);
  };
  const cancel = op => {
    if (!op || active.current !== op) return;
    FleetCapture?.cancel(op.id);
    done(op);
  };
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      const op = active.current;
      if (state !== 'active' && op?.kind === 'voice' && !op.requesting) {
        FleetCapture?.cancel(op.id);
        clearInterval(op.timer);
        active.current = null;
        setBusy('');
        current.current.onBusy?.(false);
        setHint('Recording cancelled');
      }
    });
    return () => {
      sub.remove();
      const op = active.current;
      if (op) {
        active.current = null;
        clearInterval(op.timer);
        FleetCapture?.cancel(op.id);
        current.current.onBusy?.(false);
      }
    };
  }, []);

  const replace = (key, file) => {
    const next = { ...current.current.value };
    if (file) next[key] = file;
    else delete next[key];
    current.current.onChange(next);
  };
  const pick = async () => {
    const op = begin('photo');
    if (!op) return;
    try {
      const budget = photoBudget(extras, slot);
      if (budget < 12000) {
        Alert.alert(
          'Trip attachments full',
          'Remove or replace an earlier attachment on this trip to make room.',
        );
        return;
      }
      const photo = await FleetCapture.choosePhoto(op.id, budget);
      if (active.current === op && photo) replace('photo', photo);
    } catch (error) {
      if (active.current === op) {
        Alert.alert(
          'Photo unavailable',
          error?.message || 'Try choosing another copy of the image.',
        );
      }
    } finally {
      done(op);
    }
  };
  const preview = async key => {
    const op = begin('preview');
    if (!op) return;
    try {
      const { data, mime } = value[key];
      await FleetFiles.openLocal(data, mime, key, false);
    } catch {
      if (active.current === op) {
        Alert.alert('Preview unavailable', 'Try attaching this file again.');
      }
    } finally {
      done(op);
    }
  };
  const stop = async op => {
    if (!op || op.kind !== 'voice' || op !== active.current || op.ending)
      return;
    op.released = true;
    if (!op.started) return;
    op.ending = true;
    clearInterval(op.timer);
    setBusy('finishing');
    try {
      const audio = await FleetCapture.stopVoice(op.id);
      if (active.current === op && audio) replace('audio', audio);
    } catch {
      if (active.current === op)
        setHint('Hold for at least one second and try again');
    } finally {
      done(op);
    }
  };
  const start = async event => {
    const op = begin('voice');
    if (!op) return;
    op.x = event.nativeEvent.pageX;
    setSeconds(0);
    try {
      const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
      const granted = await PermissionsAndroid.check(permission);
      if (op !== active.current) return;
      if (!granted) {
        op.requesting = true;
        const result = await PermissionsAndroid.request(permission);
        if (op !== active.current) return;
        setHint(
          result === PermissionsAndroid.RESULTS.GRANTED
            ? 'Microphone ready. Hold to record.'
            : 'Allow microphone access in Android settings to record.',
        );
        done(op);
        return;
      }
      if (op.released) {
        setHint('Hold for at least one second');
        done(op);
        return;
      }
      await FleetCapture.startVoice(op.id);
      if (active.current !== op) {
        FleetCapture.cancel(op.id);
        return;
      }
      op.started = Date.now();
      if (op.released) {
        await stop(op);
        return;
      }
      setBusy('recording');
      op.timer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - op.started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= maxSeconds) stop(op);
      }, 500);
    } catch {
      if (op === active.current) {
        cancel(op);
        setHint('Cannot start microphone. Check Android permissions.');
      }
    }
  };
  const move = event => {
    const op = active.current;
    if (
      op?.kind === 'voice' &&
      !op.ending &&
      op.x - event.nativeEvent.pageX >= 48
    ) {
      cancel(op);
      setHint('Recording cancelled');
    }
  };
  const locked = !!disabled || !!busy;
  const holding = busy === 'voice' || busy === 'recording';
  const audio = value?.audio;
  const photo = value?.photo;
  const remove = key => {
    if (locked) return;
    setHint('');
    replace(key, null);
  };
  return (
    <View style={styles.group}>
      <View style={styles.row}>
        <Action
          icon={photo ? 'image-outline' : 'image-plus'}
          color={tint}
          label={
            busy === 'photo'
              ? 'Preparing photo…'
              : photo
              ? 'View photo'
              : 'Add photo'
          }
          disabled={locked}
          onPress={() => (photo ? preview('photo') : pick())}
        />
        {photo && (
          <Action
            icon="close"
            color={colors.danger}
            label="Remove photo"
            disabled={locked}
            onPress={() => remove('photo')}
          />
        )}
      </View>
      <View style={styles.row}>
        {audio ? (
          <>
            <Action
              icon="play-circle-outline"
              color={tint}
              label="Play voice"
              disabled={locked}
              onPress={() => preview('audio')}
            />
            <Action
              icon="close"
              color={colors.danger}
              label="Remove voice"
              disabled={locked}
              onPress={() => remove('audio')}
            />
          </>
        ) : (
          <Action
            icon={holding ? 'record-circle' : 'microphone'}
            color={holding ? colors.danger : tint}
            label="Hold to record"
            accessibilityHint="Release to keep. Slide left to cancel."
            disabled={!holding && locked}
            onPressIn={start}
            onPressOut={() => stop(active.current)}
            pressRetentionOffset={{ left: 100, right: 24, top: 24, bottom: 24 }}
            onPressMove={move}
          >
            {busy === 'recording'
              ? 'Recording · ' + seconds + ' s · slide left to cancel'
              : busy === 'finishing'
              ? 'Finishing…'
              : 'Hold to record'}
          </Action>
        )}
      </View>
      {!!hint && (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: colors.textSecondary }}
        >
          {hint}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  button: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    flexGrow: 1,
    flexBasis: 120,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 10,
  },
  caption: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
});
