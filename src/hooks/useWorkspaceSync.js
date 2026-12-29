import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { observeWorkspace } from '../services/workspaceSync';

export function useWorkspaceSync(actor, owner) {
  const history = useRef(new Map());
  useEffect(() => {
    if (!actor || !owner) return;
    const cache = history.current;
    const key = JSON.stringify([actor, owner]);
    const last = cache.get(key) || new Map();
    cache.delete(key);
    cache.set(key, last);
    if (cache.size > 16) cache.delete(cache.keys().next().value);
    let stop;
    function activate(state) {
      if (state === 'active') {
        if (!stop) stop = observeWorkspace(owner, last);
      } else {
        stop?.();
        stop = undefined;
      }
    }
    const subscription = AppState.addEventListener('change', activate);
    activate(AppState.currentState || 'active');
    return () => {
      subscription.remove();
      stop?.();
    };
  }, [actor, owner]);
}
