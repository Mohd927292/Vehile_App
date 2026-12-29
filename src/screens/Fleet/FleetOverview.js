import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import Text from '../../components/AppText';
import { useTheme } from '../../hooks/useTheme';
import { billBalances, filtered, monthsOf, rupees, totalRows } from './ledger';
import FleetPicker from './FleetPicker';
import { sections } from './FleetLinks';

function Line({ title, value, strong }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.line,
        strong && styles.emphasis,
        { borderColor: colors.border },
      ]}
    >
      <Text
        style={[
          strong ? styles.title : styles.label,
          { color: strong ? colors.text : colors.textSecondary },
        ]}
      >
        {title}
      </Text>
      <Text style={[styles.figure, { color: colors.text }]}>
        {rupees(value)}
      </Text>
    </View>
  );
}

export default function FleetOverview({
  fleet,
  bills,
  month,
  onMonth,
  onCompare,
}) {
  const { colors } = useTheme();
  const { rows } = fleet;
  const card = [
    styles.card,
    { backgroundColor: colors.surface, borderColor: colors.border },
  ];
  const hint = [styles.hint, { color: colors.textSecondary }];
  const monthly = useMemo(() => filtered(rows, { month }), [rows, month]);
  const costs = useMemo(() => totalRows(monthly), [monthly]);
  const months = useMemo(() => monthsOf(rows, bills || []), [rows, bills]);
  const gross = useMemo(
    () => bills && filtered(bills, { month }),
    [bills, month],
  );
  const totals = useMemo(() => gross && totalRows(gross), [gross]);
  const balances = useMemo(() => gross && billBalances(gross), [gross]);
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.line}>
        <Text style={[styles.title, { color: colors.text }]}>
          Dispatch month
        </Text>
        <FleetPicker
          title="Dispatch month"
          all="All months"
          icon="calendar-month-outline"
          color={sections.overview.color}
          value={month}
          options={months}
          onChange={onMonth}
        />
      </View>
      <View style={card}>
        <Text style={[styles.title, { color: colors.text }]}>
          Costs · {monthly.length} entries
        </Text>
        <Line title="Vehicle repairs" value={costs.repair} />
        <Line title="Driver advances" value={costs.advance} />
        <Line title="Driver payments" value={costs.payment} />
        <Line title="Less deductions" value={-costs.deduction} />
        <Line title="Net recorded costs" value={costs.net} strong />
      </View>
      {totals ? (
        <View style={card}>
          <Text style={[styles.title, { color: colors.text }]}>
            Billed and spent
          </Text>
          <Line
            title={'Gross billed · ' + gross.length}
            value={totals.billed}
          />
          <Line title="Net recorded costs" value={costs.net} />
          <Line
            title="Billed less recorded costs"
            value={totals.billed - costs.net}
            strong
          />
          <Line
            title={'Outstanding · ' + balances.activeCount + ' active'}
            value={balances.remaining}
          />
          <Line
            title={'Paid bills · ' + balances.paidCount + ' face value'}
            value={balances.paidFace}
          />
          <Text style={hint}>
            Gross includes active and paid bills by dispatch date. Advances and
            payments are separate entries. Deductions reduce the driver total.
            Paid bill values are invoice amounts. This comparison excludes other
            costs and is not a cash balance.
          </Text>
        </View>
      ) : (
        <TouchableOpacity
          style={styles.compare}
          accessibilityRole="button"
          accessibilityLabel="Load bills to compare costs"
          onPress={onCompare}
        >
          <Icon name="file-chart-outline" size={23} color="#FFFFFF" />
          <Text style={styles.compareTitle}>Load bills to compare costs</Text>
        </TouchableOpacity>
      )}
      <Text style={hint}>
        Company records are read directly from Rank Billing. TripTrack trips and
        customer records stay separate.
      </Text>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 16,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  card: { padding: 16, gap: 12, borderRadius: 16, borderWidth: 1 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  title: { fontWeight: '800', fontSize: 14 },
  label: { fontWeight: '500', fontSize: 13 },
  figure: { fontWeight: '700', fontSize: 16, fontVariant: ['tabular-nums'] },
  emphasis: { borderTopWidth: 1, paddingTop: 12 },
  hint: { fontSize: 12, lineHeight: 18 },
  compare: {
    minHeight: 50,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: sections.overview.color,
  },
  compareTitle: { color: '#FFFFFF', fontWeight: '700', flexShrink: 1 },
});
