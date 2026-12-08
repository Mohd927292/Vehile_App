import React, { useState } from 'react';
import { Modal, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './AppText';
import { useTheme } from '../hooks/useTheme';

const day = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const monthNames = Array.from({ length: 12 }, (_, index) =>
  new Date(2026, index, 1).toLocaleDateString('en-GB', { month: 'long' }).toUpperCase());
const withMonth = (date, year, month) =>
  new Date(year, month, Math.min(date.getDate(), new Date(year, month + 1, 0).getDate()));

// App-owned calendar keeps every label uppercase; its selection/dismiss events
// match the native DateTimePicker calls used by the existing screens.
export default function AppDatePicker({ value, onChange, minimumDate, maximumDate }) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState(() => day(value || new Date()));
  const [view, setView] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  const [mode, setMode] = useState('days');
  const [yearStart, setYearStart] = useState(selected.getFullYear() - 5);
  const min = minimumDate && day(minimumDate), max = maximumDate && day(maximumDate);
  const valid = date => (!min || date >= min) && (!max || date <= max);
  const clamp = date => min && date < min ? min : max && date > max ? max : date;
  const dismiss = () => onChange?.({ type: 'dismissed', nativeEvent: {} });
  const chooseMonth = (year, month) => {
    setSelected(clamp(withMonth(selected, year, month)));
    setView(new Date(year, month, 1));
    setMode('days');
  };
  const move = direction => {
    if (mode === 'years') setYearStart(start => start + direction * 12);
    else setView(current => new Date(current.getFullYear() + (mode === 'months' ? direction : 0), current.getMonth() + (mode === 'days' ? direction : 0), 1));
  };
  const first = new Date(view.getFullYear(), view.getMonth(), 1).getDay();
  const count = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const button = (label, onPress, disabled = false, chosen = false, wide = false) => (
    <TouchableOpacity key={label} onPress={onPress} disabled={disabled}
      accessibilityRole="button" accessibilityLabel={String(label)} accessibilityState={{ disabled, selected: chosen }}
      style={[styles.cell, wide && styles.wide, chosen && { backgroundColor: colors.primary }, disabled && styles.disabled]}>
      <Text style={{ color: chosen ? '#fff' : colors.text, fontWeight: chosen ? '700' : '500', textAlign: 'center' }}>{label}</Text>
    </TouchableOpacity>
  );
  return <Modal transparent visible animationType="fade" onRequestClose={dismiss}>
    <View style={styles.overlay}>
      <View accessibilityViewIsModal style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>SELECT DATE</Text>
        <Text style={{ color: colors.text, fontSize: 21, fontWeight: '700', marginVertical: 12 }}>
          {selected.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
        </Text>
        <View style={styles.navigation}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={mode === 'years' ? 'PREVIOUS YEARS' : mode === 'months' ? 'PREVIOUS YEAR' : 'PREVIOUS MONTH'} onPress={() => move(-1)} style={styles.arrow}><Text style={{ color: colors.primary, fontSize: 24 }}>‹</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="CHOOSE MONTH" onPress={() => setMode(current => current === 'months' ? 'days' : 'months')} style={styles.heading}><Text style={{ color: colors.primary, fontWeight: '700' }}>{monthNames[view.getMonth()]}</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="CHOOSE YEAR" onPress={() => { setYearStart(view.getFullYear() - 5); setMode(current => current === 'years' ? 'days' : 'years'); }} style={styles.heading}><Text style={{ color: colors.primary, fontWeight: '700' }}>{view.getFullYear()}</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={mode === 'years' ? 'NEXT YEARS' : mode === 'months' ? 'NEXT YEAR' : 'NEXT MONTH'} onPress={() => move(1)} style={styles.arrow}><Text style={{ color: colors.primary, fontSize: 24 }}>›</Text></TouchableOpacity>
        </View>
        {mode === 'days' ? <>
          <View style={styles.grid}>{['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map(label => <View key={label} style={styles.cell}><Text style={{ color: colors.textSecondary, fontSize: 11 }}>{label}</Text></View>)}</View>
          <View style={styles.grid}>{Array.from({ length: 42 }, (_, index) => {
            const number = index - first + 1;
            if (number < 1 || number > count) return <View key={`blank-${index}`} style={styles.cell} />;
            const date = new Date(view.getFullYear(), view.getMonth(), number);
            return button(number, () => setSelected(date), !valid(date), date.getTime() === selected.getTime());
          })}</View>
        </> : <View style={styles.grid}>{mode === 'months'
          ? monthNames.map((label, month) => button(label, () => chooseMonth(view.getFullYear(), month), (min && new Date(view.getFullYear(), month + 1, 0) < min) || (max && new Date(view.getFullYear(), month, 1) > max), month === selected.getMonth() && view.getFullYear() === selected.getFullYear(), true))
          : Array.from({ length: 12 }, (_, index) => yearStart + index).map(year => button(year, () => chooseMonth(year, view.getMonth()), (min && year < min.getFullYear()) || (max && year > max.getFullYear()), year === selected.getFullYear(), true))}</View>}
        <View style={styles.actions}>
          <TouchableOpacity accessibilityRole="button" onPress={dismiss} style={styles.action}><Text style={{ color: colors.primary, fontWeight: '700' }}>CANCEL</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" onPress={() => onChange?.({ type: 'set', nativeEvent: { timestamp: selected.getTime() } }, selected)} style={styles.action}><Text style={{ color: colors.primary, fontWeight: '700' }}>OK</Text></TouchableOpacity>
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0008', padding: 16 },
  card: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: 20, padding: 16 },
  navigation: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  heading: { paddingHorizontal: 4, minHeight: 44, justifyContent: 'center' },
  arrow: { minWidth: 40, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', minHeight: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 22 },
  wide: { width: '33.3333%', paddingHorizontal: 4, minHeight: 52 },
  disabled: { opacity: 0.3 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10 },
  action: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 18 },
});
