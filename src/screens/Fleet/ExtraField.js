import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Keyboard } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useNavigation } from '@react-navigation/native';
import Text from '../../components/AppText';
import TextInput from '../../components/AppTextInput';
import Alert from '../../components/AppAlert';
import Calendar from '../../components/AppDatePicker';
import { useTheme } from '../../hooks/useTheme';
import { localDay, hasValue } from '../../services/tripExtras';
import { parseTripDate } from '../../utils/tripData';
import { rupees } from './ledger';
import { sections } from './FleetLinks';
import ExtraMedia from './ExtraMedia';

export default function ExtraField({
  children,
  slot,
  allowed,
  extras,
  line,
  entity,
  saved,
  disabled,
  busy,
  onBusy,
  onChange,
  onDismiss,
}) {
  const { colors, isDark } = useTheme();
  const navigation = useNavigation();
  const [open, setOpen] = useState(() => !!line);
  const [calendar, setCalendar] = useState(false);
  if (!allowed) return children;
  const repair = slot === 'repair';
  const page = repair ? 'repairs' : 'drivers';
  const label = repair ? 'Repair' : 'Pay';
  const title = repair ? 'Vehicle repair' : 'Driver payment';
  const historyName = saved
    ? repair
      ? saved.vehicleNo
      : saved.driverName
    : entity;
  const { color } = sections[page];
  const tint = isDark ? (repair ? '#65E4D3' : '#FFB67A') : color;
  const dismiss = () => {
    Keyboard.dismiss();
    onDismiss?.();
  };
  const toggle = () => {
    dismiss();
    if (!open && !line && !saved)
      onChange({
        kind: repair ? 'repair' : 'advance',
        amount: '',
        entryDate: localDay(),
        note: '',
      });
    setOpen(!open);
  };
  const change = patch => onChange({ ...line, ...patch });
  const clear = () => {
    const remove = () => {
      onChange(null);
      setOpen(false);
      setCalendar(false);
    };
    if (!hasValue(line)) return remove();
    Alert.alert(
      'Remove ' + title + '?',
      'Only this unsaved extra will be removed.',
      [
        { text: 'Keep', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: remove },
      ],
    );
  };
  const fieldStyle = [
    styles.input,
    {
      borderColor: colors.border,
      color: colors.text,
      backgroundColor: colors.surface,
    },
  ];
  const lock = disabled || !!busy;
  const filled = !!saved || hasValue(line);
  return (
    <>
      <View style={styles.row}>
        <View style={styles.flex}>{children}</View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={title + ' extra entry'}
          accessibilityState={{ expanded: open, disabled: lock }}
          disabled={lock}
          onPress={toggle}
          style={[styles.button, { backgroundColor: color }]}
        >
          <Icon
            name={repair ? 'car-wrench' : 'currency-inr'}
            size={24}
            color="#FFFFFF"
          />
          <Text style={styles.buttonText}>{label}</Text>
          {filled && (
            <View style={styles.badge}>
              <Icon name="check-circle" size={16} color="#FFFFFF" />
            </View>
          )}
        </TouchableOpacity>
      </View>
      {open && (
        <View
          style={[
            styles.panel,
            {
              borderColor: tint,
              backgroundColor: isDark
                ? colors.background
                : repair
                ? '#EFFAF7'
                : '#FFF6ED',
            },
          ]}
        >
          <View style={styles.row}>
            <Text style={[styles.title, styles.flex, { color: tint }]}>
              {title}
            </Text>
            <TouchableOpacity
              disabled={lock}
              accessibilityRole="button"
              accessibilityLabel={title + ' history'}
              onPress={() => {
                dismiss();
                navigation.navigate('Fleet', {
                  page,
                  entity: historyName?.trim().toUpperCase() || null,
                });
              }}
              style={styles.history}
            >
              <Icon name="history" size={18} color={tint} />
              <Text style={[styles.caption, { color: tint }]}>History</Text>
            </TouchableOpacity>
          </View>
          {saved ? (
            <View style={styles.saved}>
              <Text style={[styles.title, { color: colors.text }]}>
                {saved.kind} · {rupees(saved.amountPaise)}
              </Text>
              <Text style={{ color: colors.text }}>
                {saved.entryDate} ·{' '}
                {repair ? saved.vehicleNo : saved.driverName}
              </Text>
              {!!saved.note && (
                <Text style={{ color: colors.text }}>{saved.note}</Text>
              )}
              <Text style={[styles.caption, { color: tint }]}>
                Saved · Original entry kept in history
              </Text>
            </View>
          ) : (
            line && (
              <>
                {!repair && (
                  <View style={styles.chips}>
                    {['advance', 'payment', 'deduction'].map(kind => (
                      <TouchableOpacity
                        key={kind}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: line.kind === kind }}
                        accessibilityLabel={kind}
                        disabled={lock}
                        onPress={() => change({ kind })}
                        style={[
                          styles.chip,
                          { borderColor: tint },
                          line.kind === kind && { backgroundColor: color },
                        ]}
                      >
                        <Text
                          style={[
                            styles.caption,
                            { color: line.kind === kind ? '#FFFFFF' : tint },
                          ]}
                        >
                          {kind}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
                <View style={styles.split}>
                  <View style={styles.half}>
                    <Text style={[styles.caption, { color: tint }]}>
                      Amount (₹)
                    </Text>
                    <TextInput
                      accessibilityLabel={title + ' amount'}
                      editable={!lock}
                      style={fieldStyle}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={colors.textSecondary}
                      value={line.amount}
                      onChangeText={amount => change({ amount })}
                    />
                  </View>
                  <View style={styles.half}>
                    <Text style={[styles.caption, { color: tint }]}>
                      Entry date
                    </Text>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={title + ' date'}
                      disabled={lock}
                      style={[...fieldStyle, styles.date]}
                      onPress={() => {
                        dismiss();
                        setCalendar(true);
                      }}
                    >
                      <Icon
                        name="calendar-month-outline"
                        size={18}
                        color={tint}
                      />
                      <Text style={[styles.day, { color: colors.text }]}>
                        {line.entryDate.split('-').reverse().join('/')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
                {calendar && (
                  <Calendar
                    value={parseTripDate(line.entryDate)}
                    onChange={(_, date) => {
                      setCalendar(false);
                      if (date) change({ entryDate: localDay(date) });
                    }}
                  />
                )}
                <TextInput
                  accessibilityLabel={title + ' note'}
                  style={[...fieldStyle, styles.note]}
                  editable={!lock}
                  multiline
                  maxLength={1500}
                  value={line.note}
                  onChangeText={note => change({ note })}
                  placeholder={
                    repair ? 'What was repaired?' : 'Payment note (optional)'
                  }
                  placeholderTextColor={colors.textSecondary}
                />
                <ExtraMedia
                  slot={slot}
                  extras={extras}
                  value={line.media}
                  color={color}
                  onBusy={state => onBusy(state ? slot : null)}
                  disabled={disabled || (!!busy && busy !== slot)}
                  onChange={media => change({ media })}
                />
                <View style={styles.row}>
                  <Text
                    style={[
                      styles.caption,
                      styles.flex,
                      { color: colors.textSecondary },
                    ]}
                  >
                    Saves with trip
                  </Text>
                  <TouchableOpacity
                    disabled={lock}
                    accessibilityRole="button"
                    accessibilityLabel={'Remove ' + title}
                    onPress={clear}
                    style={styles.history}
                  >
                    <Icon
                      name="trash-can-outline"
                      size={18}
                      color={colors.danger}
                    />
                    <Text style={[styles.caption, { color: colors.danger }]}>
                      Remove
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )
          )}
        </View>
      )}
    </>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  flex: { flex: 1, minWidth: 0 },
  button: {
    width: 64,
    minHeight: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 6,
  },
  buttonText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
    color: '#FFFFFF',
  },
  badge: { position: 'absolute', right: 3, top: 2 },
  panel: {
    marginTop: 6,
    marginBottom: 9,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 9,
    borderWidth: 1,
    borderRadius: 14,
  },
  title: { fontWeight: '800', fontSize: 14 },
  history: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  caption: { fontSize: 11, fontWeight: '700' },
  saved: { gap: 9, paddingBottom: 10 },
  chips: { flexDirection: 'row', gap: 5, flexWrap: 'wrap' },
  chip: {
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 6,
    minHeight: 39,
    justifyContent: 'center',
    alignItems: 'center',
  },
  split: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  half: { flexGrow: 1, flexBasis: 116, minWidth: 116, gap: 5 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 9,
    minHeight: 48,
    fontSize: 15,
  },
  date: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
  },
  day: { fontWeight: '600', fontSize: 13, flexShrink: 1 },
  note: { minHeight: 62, textAlignVertical: 'top', paddingVertical: 10 },
});
