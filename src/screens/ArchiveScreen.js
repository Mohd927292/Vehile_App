import Alert from '../components/AppAlert';
import Text from '../components/AppText';
import React, { useCallback, useRef, useState } from 'react';
import { StatusBar, ActivityIndicator, FlatList, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { tripService } from '../config/firebase';
import { useTheme } from '../hooks/useTheme';
import { getWorkspaceId } from '../services/workspace';
import { tripRevision } from '../utils/tripRevision';
import { useWorkspaceRefresh } from '../hooks/useWorkspaceRefresh';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ArchiveScreen() {
  const { colors, isDark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const request = useRef(0);
  const scope = useRef(getWorkspaceId()).current;
  const loaded = useRef(false);
  const focused = useRef(false);
  const restoringRef = useRef(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState(null);
  const [error, setError] = useState('');
  const cursor = useRef(null);
  const busy = useRef(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const reload = useCallback(async () => {
    const id = ++request.current;
    busy.current = false;
    setLoadingMore(false);
    setLoading(true); setError('');
    try {
      const page = await tripService.getArchivedTrips();
      if (id !== request.current) return;
      loaded.current = true;
      setRows(page.trips); cursor.current = page.cursor; setHasMore(page.hasMore);
    }
    catch (failure) { if (id === request.current) setError(failure.message || 'Unable to load archive.'); }
    finally { if (id === request.current) setLoading(false); }
  }, []);
  useWorkspaceRefresh('archive', reload, error, () => setRows([]));
  useFocusEffect(useCallback(() => {
    focused.current = true;
    if (!restoringRef.current) setRestoring(null);
    reload();
    return () => { focused.current = false; request.current++; };
  }, [reload]));
  const loadMore = async () => {
    if (loading || busy.current || !hasMore) return;
    const id = request.current;
    busy.current = true; setLoadingMore(true); setError('');
    try {
      const page = await tripService.getArchivedTrips({ cursor: cursor.current });
      if (id !== request.current) return;
      setRows(current => {
        const known = new Set(current.map(row => row.id));
        return [...current, ...page.trips.filter(row => !known.has(row.id))];
      });
      cursor.current = page.cursor; setHasMore(page.hasMore);
    }
    catch (failure) { if (id === request.current) setError(failure.message || 'Unable to load more trips.'); }
    finally { if (id === request.current) { busy.current = false; setLoadingMore(false); } }
  };
  const restore = async item => {
    const id = item.id;
    if (restoringRef.current) return;
    restoringRef.current = true;
    setRestoring(id);
    try {
      await tripService.restoreTrip(id, { workspaceId: scope, expectedRevision: tripRevision(item) });
      if (focused.current) {
        request.current++;
        busy.current = false;
        setLoadingMore(false);
        setLoading(false);
        // Preserve the loaded archive pages and scroll position after restore.
        setRows(current => current.filter(row => row.id !== id));
      }
    }
    catch (failure) { if (focused.current) Alert.alert('Restore failed', failure.message); }
    finally { restoringRef.current = false; if (focused.current) setRestoring(null); }
  };
  return <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 8 }}>
    <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
    <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" style={{ padding: 16 }}><Text style={{ color: colors.primary }}>‹ Back</Text></TouchableOpacity>
    <Text style={{ color: colors.text, fontSize: 26, fontWeight: '700', paddingHorizontal: 16 }}>Archived trips</Text>
    <Text style={{ color: colors.textSecondary, padding: 16 }}>Restore removed trips with their route and totals. Use “Load older trips” to see more records.</Text>
    {!!error && <TouchableOpacity onPress={reload}><Text style={{ color: colors.danger, padding: 16 }}>{error} Tap to retry.</Text></TouchableOpacity>}
    {loading && !loaded.current ? <ActivityIndicator color={colors.primary} /> : <FlatList data={rows} keyExtractor={item => item.id}
      contentContainerStyle={{ paddingBottom: insets.bottom + 16, flexGrow: 1 }} initialNumToRender={8} maxToRenderPerBatch={8} windowSize={5}
      onRefresh={reload} refreshing={loading} ListFooterComponent={hasMore ? <TouchableOpacity disabled={loadingMore} onPress={loadMore} style={{ padding: 20 }}><Text style={{ color: colors.primary }}>{loadingMore ? 'Loading…' : 'Load older trips'}</Text></TouchableOpacity> : null} ListEmptyComponent={<Text style={{ color: colors.textSecondary, padding: 16 }}>No archived trips.</Text>}
      renderItem={({ item }) => <View style={{ padding: 16, margin: 12, borderRadius: 12, backgroundColor: colors.surface }}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>{item.vehicleNo} · {item.date}</Text>
        <Text style={{ color: colors.textSecondary, marginVertical: 8 }}>{item.locations?.length || 0} routes · {item.driverName}</Text>
        <TouchableOpacity disabled={!!restoring || loading} onPress={() => restore(item)} accessibilityRole="button" style={{ paddingVertical: 12 }}>
          <Text style={{ color: colors.primary }}>{restoring === item.id ? 'Restoring…' : 'Restore trip'}</Text>
        </TouchableOpacity>
      </View>} />}
  </View>;
}
