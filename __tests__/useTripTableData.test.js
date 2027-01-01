import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { useTripTableData } from '../src/hooks/useTripTableData';
import { tablePreviewCache } from '../src/services/tablePreviewCache';
import { notifyChanges } from '../src/services/workspaceEvents';

let mockFocus, mockCleanup, tree, state;
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: callback => {
    const R = require('react');
    R.useEffect(() => {
      mockFocus = callback;
      mockCleanup = callback();
      return () => mockCleanup?.();
    }, [callback]);
  },
}));
const page = (id, more = true) => ({
  trips: [{ id }],
  cursor: `cursor-${id}`,
  hasMore: more,
});
function Harness(props) {
  state = useTripTableData(props);
  return null;
}
const mount = async props => {
  await act(async () => {
    tree = renderer.create(<Harness {...props} />);
  });
};
const refocus = async () => {
  await act(async () => {
    mockCleanup();
    mockCleanup = mockFocus();
  });
};
beforeEach(() => {
  tablePreviewCache.invalidate();
  jest.spyOn(Date, 'now').mockReturnValue(1000);
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.restoreAllMocks();
});

test('returning to the table and visiting a recent page reuse rows and preserve page and scroll', async () => {
  const fetch = jest
    .fn()
    .mockResolvedValueOnce(page('first'))
    .mockResolvedValueOnce(page('second', false));
  const moved = jest.fn(),
    reset = jest.fn();
  await mount({
    queryKey: 'alice:table',
    fetchPage: fetch,
    onPageChanged: moved,
    onReset: reset,
  });
  await act(async () => state.goToPage(1));
  const rows = state.rows;
  expect(state.pageNumber).toBe(1);
  await refocus();
  expect(state.rows).toBe(rows);
  expect(state.pageNumber).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(moved).toHaveBeenCalledTimes(1);
  expect(reset).toHaveBeenCalledTimes(1);
  await act(async () => state.goToPage(0));
  expect(state.rows[0].id).toBe('first');
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('focus refresh keeps visible rows and the current page while fetching', async () => {
  let resolve;
  const fetch = jest
    .fn()
    .mockResolvedValueOnce(page('first'))
    .mockResolvedValueOnce(page('second'))
    .mockImplementationOnce(
      () =>
        new Promise(done => {
          resolve = done;
        }),
    );
  await mount({ queryKey: 'alice:table', fetchPage: fetch });
  await act(async () => state.goToPage(1));
  Date.now.mockReturnValue(40000);
  await refocus();
  expect(state.loading).toBe(true);
  expect(state.rows[0].id).toBe('second');
  expect(state.pageNumber).toBe(1);
  expect(fetch).toHaveBeenLastCalledWith('cursor-first');
  await act(async () => resolve(page('updated')));
  expect(state.rows[0].id).toBe('updated');
  expect(state.pageNumber).toBe(1);
});

test('mutation invalidation starts a new authoritative cursor chain', async () => {
  const fetch = jest
    .fn()
    .mockResolvedValueOnce(page('first'))
    .mockResolvedValueOnce(page('second'))
    .mockResolvedValueOnce(page('new-first'));
  await mount({ queryKey: 'alice:table', fetchPage: fetch });
  await act(async () => state.goToPage(1));
  tablePreviewCache.invalidate();
  await refocus();
  expect(fetch).toHaveBeenLastCalledWith(null);
  expect(state.rows[0].id).toBe('new-first');
  expect(state.pageNumber).toBe(0);
});

test('live changes refresh only the active owner and never silently discard a selection', async () => {
  const fetch = jest
    .fn()
    .mockResolvedValueOnce(page('first'))
    .mockResolvedValueOnce(page('newer'))
    .mockResolvedValueOnce(page('latest'));
  const props = {
    queryKey: 'alice:table',
    workspaceId: 'alice',
    fetchPage: fetch,
  };
  await mount(props);
  await act(async () => notifyChanges({ owner: 'bob', trips: true }));
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => notifyChanges({ owner: 'alice', trips: true }));
  expect(state.rows[0].id).toBe('newer');
  await act(async () => tree.update(<Harness {...props} holdRefresh />));
  await act(async () => notifyChanges({ owner: 'alice', trips: true }));
  expect(state.pendingRefresh).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(2);
  await act(async () => state.reload());
  expect(state.pendingRefresh).toBe(false);
  expect(state.rows[0].id).toBe('latest');
});

test('preview is immediate but cannot supply a pagination cursor, and offline rows stay visibly stale', async () => {
  tablePreviewCache.write('alice:table', [{ id: 'saved' }]);
  let reject;
  const fetch = jest.fn(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  await mount({ queryKey: 'alice:table', fetchPage: fetch });
  expect(state.rows[0].id).toBe('saved');
  expect(state.preview).toBe(true);
  expect(state.more).toBe(false);
  await act(async () =>
    reject({ code: 'firestore/unavailable', message: 'Offline' }),
  );
  expect(state.rows[0].id).toBe('saved');
  expect(state.loading).toBe(false);
  expect(state.preview).toBe(true);
  expect(state.error).toMatch(/Reconnect and refresh/);
  expect(state.error).not.toContain('firestore/');
});

test('permission denial removes displayed and saved rows', async () => {
  tablePreviewCache.write('alice:table', [{ id: 'saved' }]);
  await mount({
    queryKey: 'alice:table',
    fetchPage: jest.fn().mockRejectedValue({
      code: 'firestore/permission-denied',
      message: 'Denied',
    }),
  });
  expect(state.rows).toEqual([]);
  expect(await tablePreviewCache.read('alice:table')).toBeNull();
});

test('a mutation during a page read retries with a new chain instead of hanging or restoring old rows', async () => {
  let resolve;
  const fetch = jest
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise(done => {
          resolve = done;
        }),
    )
    .mockResolvedValueOnce(page('after-save'));
  await mount({ queryKey: 'alice:table', fetchPage: fetch });
  tablePreviewCache.invalidate();
  await act(async () => resolve(page('before-save')));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith(null);
  expect(state.rows[0].id).toBe('after-save');
  expect(state.loading).toBe(false);
});

test('a renewed previous page discards later cached pages and uses its new server cursor', async () => {
  const fetch = jest
    .fn()
    .mockResolvedValueOnce(page('old-first'))
    .mockResolvedValueOnce(page('old-second'))
    .mockResolvedValueOnce(page('new-first'))
    .mockResolvedValueOnce(page('new-second'));
  await mount({ queryKey: 'alice:table', fetchPage: fetch });
  await act(async () => state.goToPage(1));
  Date.now.mockReturnValue(40000);
  await act(async () => state.goToPage(0));
  await act(async () => state.goToPage(1));
  expect(fetch).toHaveBeenLastCalledWith('cursor-new-first');
  expect(state.rows[0].id).toBe('new-second');
});

test('late results from another filter or owner cannot replace current rows', async () => {
  let resolve;
  const first = jest.fn(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  await mount({ queryKey: 'alice:table', fetchPage: first });
  const second = jest.fn().mockResolvedValue(page('bob'));
  await act(async () =>
    tree.update(<Harness queryKey="bob:table" fetchPage={second} />),
  );
  await act(async () => resolve(page('alice')));
  expect(state.rows[0].id).toBe('bob');
  expect(await tablePreviewCache.read('alice:table')).toBeNull();
});
