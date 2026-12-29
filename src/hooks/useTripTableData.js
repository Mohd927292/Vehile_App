import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { tablePreviewCache } from '../services/tablePreviewCache';
import { listenForChanges } from '../services/workspaceEvents';

const FRESH_FOR = 30000;
const PAGE_CACHE_LIMIT = 5;

// A navigation return reuses the mounted list and its scroll position. Only a
// changed query or an explicit refresh starts a new cursor chain.
export function useTripTableData({
  queryKey,
  fetchPage,
  workspaceId,
  holdRefresh = false,
  onReset,
  onPageChanged,
}) {
  const [state, setState] = useState({
    rows: [],
    loading: true,
    preview: false,
    more: false,
    error: '',
    pageNumber: 0,
  });
  const generation = useRef(0);
  const [pendingRefresh, setPending] = useState(false);
  const visibleState = useRef();
  visibleState.current = { holdRefresh, ...state };
  const session = useRef(null);
  const reset = useRef(onReset);
  const changed = useRef(onPageChanged);
  reset.current = onReset;
  changed.current = onPageChanged;

  const load = useCallback(
    async ({ target, force = false, navigate = false } = {}) => {
      const token = ++generation.current;
      const revision = tablePreviewCache.getRevision();
      let current = session.current;
      const newQuery = current?.key !== queryKey;
      if (newQuery || current?.revision !== revision || force) {
        setPending(false);
        current = {
          key: queryKey,
          revision,
          pageNumber: 0,
          starts: [null],
          pages: new Map(),
        };
        session.current = current;
        target = 0;
        reset.current?.();
        if (newQuery) {
          setState({
            rows: [],
            loading: true,
            preview: false,
            more: false,
            error: '',
            pageNumber: 0,
          });
          // Disk hydration never delays the authoritative server request.
          tablePreviewCache.read(queryKey).then(saved => {
            if (saved && token === generation.current && !current.pages.has(0))
              setState(value => ({
                ...value,
                rows: saved.rows,
                preview: true,
              }));
          });
        }
      }
      target = target ?? current.pageNumber;
      const cached = current.pages.get(target);
      if (cached && Date.now() - cached.time < FRESH_FOR) {
        current.pageNumber = target;
        setState({
          rows: cached.result.trips,
          loading: false,
          preview: false,
          more: cached.result.hasMore,
          error: '',
          pageNumber: target,
        });
        if (navigate) changed.current?.();
        return;
      }
      // Preserve visible rows during an in-place refresh; they cannot be edited
      // until the server confirms them. Page changes keep the old page on failure.
      setState(value => ({ ...value, loading: true, error: '' }));
      try {
        const start = current.starts[target];
        if (target > 0 && !start)
          throw new Error('Refresh the table before opening this page.');
        const result = await fetchPage(start);
        if (token !== generation.current) return;
        if (revision !== tablePreviewCache.getRevision())
          return load({ force: true });
        // A renewed page defines a new forward boundary. Never combine later
        // cached pages with its new cursor after inserts, edits, or deletions.
        for (const key of current.pages.keys())
          if (key >= target) current.pages.delete(key);
        current.starts.length = target + 1;
        current.starts[target + 1] = result.cursor;
        current.pages.set(target, { result, time: Date.now() });
        while (current.pages.size > PAGE_CACHE_LIMIT)
          current.pages.delete(current.pages.keys().next().value);
        current.pageNumber = target;
        if (target === 0)
          tablePreviewCache.write(queryKey, result.trips, revision);
        setState({
          rows: result.trips,
          loading: false,
          preview: false,
          more: result.hasMore,
          error: '',
          pageNumber: target,
        });
        if (navigate) changed.current?.();
      } catch (failure) {
        if (token !== generation.current) return;
        const denied = /(?:permission-denied|unauthenticated)$/.test(
          failure.code || '',
        );
        if (denied) {
          // A disk read can finish after the server has denied access.
          generation.current++;
          tablePreviewCache.forget(queryKey);
          current.pages.clear();
          reset.current?.();
        }
        setState(value => ({
          ...value,
          ...(denied ? { rows: [], more: false } : {}),
          loading: false,
          preview: true,
          error: denied
            ? 'This account cannot access these entries. Sign in again or ask your administrator.'
            : /(?:unavailable|deadline-exceeded)$/.test(failure.code || '')
            ? 'Connection unavailable. Reconnect and refresh.'
            : 'Unable to update entries. Please refresh and try again.',
        }));
      }
    },
    [queryKey, fetchPage],
  );

  useFocusEffect(
    useCallback(() => {
      load();
      const stop = listenForChanges(event => {
        if (event.owner !== workspaceId) return;
        const view = visibleState.current;
        if (event.denied) {
          generation.current++;
          reset.current?.();
          session.current = null;
          load({ force: true });
        } else if (event.trips) {
          // Never silently drop a selection or pull a reader back from page N.
          if (view.holdRefresh || view.pageNumber > 0) setPending(true);
          else load({ force: true });
        } else if (event.connected && view.error) load({ force: true });
      });
      return () => {
        stop();
        generation.current++;
      };
    }, [load, workspaceId]),
  );

  const reload = useCallback(() => load({ force: true }), [load]);
  const goToPage = useCallback(
    target => {
      if (
        state.loading ||
        pendingRefresh ||
        target < 0 ||
        (target > state.pageNumber && !state.more)
      )
        return;
      return load({ target, navigate: true });
    },
    [state.loading, state.more, state.pageNumber, pendingRefresh, load],
  );
  // Effects run after render. Do not paint a previous account/filter for even
  // one frame while a new query is being installed.
  const visible =
    session.current?.key === queryKey
      ? state
      : {
          rows: [],
          loading: true,
          preview: false,
          more: false,
          error: '',
          pageNumber: 0,
        };
  return { ...visible, reload, goToPage, pendingRefresh };
}
