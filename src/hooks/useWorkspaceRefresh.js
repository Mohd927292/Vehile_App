import { useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { listenForChanges } from '../services/workspaceEvents';
import { getWorkspaceId } from '../services/workspace';

export function useWorkspaceRefresh(group, reload, error, clear) {
  const current = useRef();
  current.current = { reload, error, clear };
  useFocusEffect(
    useCallback(() => {
      const owner = getWorkspaceId();
      return listenForChanges(event => {
        if (event.owner !== owner) return;
        if (event.denied) current.current.clear();
        if (event[group] || (event.connected && current.current.error))
          current.current.reload();
      });
    }, [group]),
  );
}
