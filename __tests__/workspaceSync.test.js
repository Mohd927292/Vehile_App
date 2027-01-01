import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState } from 'react-native';
import { onSnapshot } from '@react-native-firebase/firestore';
import { useWorkspaceSync } from '../src/hooks/useWorkspaceSync';
import { listenForChanges } from '../src/services/workspaceEvents';
import { tablePreviewCache } from '../src/services/tablePreviewCache';
import { referenceCache } from '../src/services/referenceCache';

jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: () => ({}),
  collection: (_db, ...path) => path.join('/'),
  query: (collection, orderBy, limit) => ({ collection, orderBy, limit }),
  orderBy: field => field,
  limit: count => count,
  onSnapshot: jest.fn(),
}));

function Harness({ actor, owner }) {
  useWorkspaceSync(actor, owner);
  return null;
}

const snapshot = (nanoseconds, metadata = {}) => ({
  metadata,
  docs: [
    {
      id: 'same-id',
      data: () => ({ updatedAt: { seconds: 22, nanoseconds } }),
    },
  ],
});

test('foreground-only listeners survive reconnect, ignore cache and late events, and coalesce revisions', async () => {
  jest.useFakeTimers();
  const handlers = [];
  const notify = jest.fn();
  const unsubscribe = listenForChanges(notify);
  const invalidate = jest.spyOn(referenceCache, 'invalidate');
  const revision = tablePreviewCache.getRevision();
  let appState;
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, fn) => {
    appState = fn;
    return { remove };
  });
  onSnapshot.mockImplementation((target, options, next, fail) => {
    const stop = jest.fn();
    handlers.push({ target, options, next, fail, stop });
    return stop;
  });
  const flush = () => jest.advanceTimersByTime(300);
  let tree;
  try {
    await act(async () => {
      tree = renderer.create(<Harness actor="admin" owner="alice" />);
    });
    appState('active');
    expect(handlers).toHaveLength(5);
    for (const { target, options, next } of handlers) {
      expect(target.collection).toMatch(/^workspaces\/alice\//);
      expect(target.limit).toBe(1);
      expect(options.includeMetadataChanges).toBe(true);
      next(snapshot(1));
    }
    flush();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({
        connected: true,
        trips: false,
        owner: 'alice',
      }),
    );
    handlers[1].next(snapshot(2, { fromCache: true }));
    handlers[2].next(snapshot(2, { hasPendingWrites: true }));
    flush();
    expect(invalidate).not.toHaveBeenCalled();
    handlers[1].next(snapshot(2));
    handlers[3].next(snapshot(2));
    flush();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(tablePreviewCache.getRevision()).toBe(revision + 1);
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ trips: true, archive: true }),
    );
    handlers[1].next(snapshot(3));
    appState('background');
    handlers[1].next(snapshot(4));
    flush();
    expect(invalidate).toHaveBeenCalledTimes(1);
    handlers.forEach(handler => expect(handler.stop).toHaveBeenCalledTimes(1));
    appState('active');
    handlers[6].next(snapshot(3));
    flush();
    expect(invalidate).toHaveBeenCalledTimes(2);
    await act(async () => tree.update(<Harness actor="admin" owner="bob" />));
    appState('active');
    handlers[6].next(snapshot(5));
    handlers[11].next(snapshot(5));
    flush();
    expect(invalidate).toHaveBeenCalledTimes(2);
    handlers[11].fail({ code: 'firestore/permission-denied' });
    flush();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ denied: true, owner: 'bob' }),
    );
    await act(async () => tree.update(<Harness actor={null} owner={null} />));
    expect(handlers).toHaveLength(15);
    handlers.forEach(handler => expect(handler.stop).toHaveBeenCalledTimes(1));
    expect(remove).toHaveBeenCalledTimes(2);
  } finally {
    if (tree) await act(async () => tree.unmount());
    unsubscribe();
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
});
