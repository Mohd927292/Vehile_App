import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { loadFleet, loadRankBills } from '../../services/fleet';
import { observeExtras } from '../../services/tripExtras';
import { prepareFleet, prepareRows } from './ledger';

const interval = 45000;
const empty = { progress: 0, message: '', data: null };

export default function useRankData(navigation, owner, bills) {
  const [state, setState] = useState(empty);
  const refresh = useRef(null);
  const invalidate = useRef(null);
  const reload = useCallback(() => refresh.current?.(), []);
  const onDenied = useCallback(error => invalidate.current?.(error), []);
  useEffect(() => {
    if (!owner) {
      setState(empty);
      return;
    }
    let focused = navigation.isFocused?.() ?? true;
    let foreground = (AppState.currentState ?? 'active') === 'active';
    let disposed = false;
    let timer;
    let active;
    let last;
    let data;
    let combined;
    let localRows;
    let stopExtras;
    let latestLabel;
    const visible = () => !disposed && focused && foreground;
    const clear = () => {
      clearTimeout(timer);
      active?.abort();
      active = undefined;
    };
    const hide = () => {
      clear();
      stopExtras?.();
      stopExtras = null;
      localRows = undefined;
      latestLabel = undefined;
      setState(empty);
    };
    function publish() {
      if (!visible() || !latestLabel || !data || (!bills && !localRows)) return;
      if (!combined) {
        combined =
          bills || !localRows.length
            ? data
            : prepareFleet({ ...last, rows: [...last.rows, ...localRows] });
      }
      setState({ ...empty, owner, bills, data: combined, label: latestLabel });
    }
    function watchExtras() {
      if (bills || stopExtras) return;
      let live = true;
      const stop = observeExtras(
        owner,
        rows => {
          if (!live || !visible()) return;
          localRows = rows;
          combined = undefined;
          try {
            publish();
          } catch {
            invalidate.current?.(
              new Error('Check the saved extra entries and retry.'),
            );
          }
        },
        () => {
          if (live && visible())
            invalidate.current?.(
              new Error(
                'Unable to read trip extras. Check administrator access and retry.',
              ),
            );
        },
      );
      stopExtras = () => {
        live = false;
        stop();
      };
    }
    // Only schedule the next check after the entire previous request settles.
    // An unchanged version keeps both the row references and scroll position.
    const check = async (force = false) => {
      if (!visible() || active) return;
      clearTimeout(timer);
      const controller = new AbortController();
      active = controller;
      const valid = () => visible() && active === controller;
      const onProgress = count => {
        if (valid() && !last) {
          setState({ ...empty, owner, bills, progress: count });
        }
      };
      if (force) {
        setState(prev => ({ ...prev, message: '', label: 'Refreshing…' }));
      }
      try {
        watchExtras();
        const read = bills ? loadRankBills : loadFleet;
        const response = await read({
          onProgress,
          signal: controller.signal,
          force,
        });
        if (!valid()) return;
        if (last !== response) {
          combined = undefined;
          data = bills
            ? prepareRows(response.rows, true)
            : prepareFleet(response);
          last = response;
        }
        const label = response.version
          ? 'Checked ' +
            new Date().toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
            })
          : 'Refresh for changes';
        latestLabel = label;
        publish();
        if (response.version) timer = setTimeout(() => check(), interval);
      } catch (error) {
        if (!valid()) return;
        hide();
        last = undefined;
        data = undefined;
        setState({
          ...empty,
          owner,
          bills,
          message: error.message || 'Unable to read Rank Billing.',
        });
        // Never leave unauthorized data on screen. Retry transient failures
        // while visible, but let the user resolve sign-in and access errors.
        if (error.status >= 500 || error.status === 429 || error.offline) {
          timer = setTimeout(() => check(), interval);
        }
      } finally {
        if (active === controller) active = undefined;
      }
    };
    refresh.current = () => {
      clear();
      return check(true);
    };
    invalidate.current = error => {
      hide();
      last = undefined;
      data = undefined;
      setState({ ...empty, owner, bills, message: error.message });
    };
    const blur = navigation.addListener?.('blur', () => {
      focused = false;
      hide();
    });
    const focus = navigation.addListener?.('focus', () => {
      if (!focused) {
        focused = true;
        check();
      }
    });
    const app = AppState.addEventListener('change', next => {
      if (foreground === (next === 'active')) return;
      foreground = next === 'active';
      if (foreground) check();
      else hide();
    });
    setState(empty);
    check();
    return () => {
      disposed = true;
      clear();
      stopExtras?.();
      refresh.current = null;
      invalidate.current = null;
      blur?.();
      focus?.();
      app.remove();
    };
  }, [navigation, owner, bills]);
  const current =
    state.owner === owner && state.bills === bills ? state : empty;
  return { ...current, reload, onDenied };
}
