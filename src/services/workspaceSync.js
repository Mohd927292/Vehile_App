import {
  query,
  orderBy,
  limit,
  onSnapshot,
} from '@react-native-firebase/firestore';
import { workspaceCollections } from './workspace';
import { referenceCache } from './referenceCache';
import { tablePreviewCache } from './tablePreviewCache';
import { notifyChanges } from './workspaceEvents';
import { tripRevision } from '../utils/tripRevision';

// Single-field queries work with earlier clients. Never listen to entire
// collections or launch a new listener for a filter, page or keystroke.
const markers = [
  ['tripEntries', 'createdAt'],
  ['tripEntries', 'updatedAt'],
  ['tripEntries', 'restoredAt'],
  ['archivedTrips', 'deletedAt'],
  ['customers', 'updatedAt'],
];

export function observeWorkspace(owner, last, notify = notifyChanges) {
  const refs = workspaceCollections(owner);
  const ready = new Set();
  const observed = new Map(last);
  const pending = new Set();
  let closed = false;
  let timer;
  function flush() {
    timer = null;
    if (closed) return;
    const event = {
      owner,
      trips: pending.has('trips'),
      archive: pending.has('archive'),
      customers: pending.has('customers'),
      denied: pending.has('denied'),
      connected: pending.has('connected'),
    };
    pending.clear();
    observed.forEach((value, key) => last.set(key, value));
    if (event.trips || event.customers) referenceCache.invalidate();
    if (event.trips) tablePreviewCache.invalidate();
    notify(event);
  }
  function schedule() {
    // Coalesce different markers from the same transaction, without starving
    // refresh when several devices are saving continuously.
    if (!timer && pending.size) timer = setTimeout(flush, 260);
  }
  function fail(error) {
    if (closed) return;
    if (/(permission-denied|unauthenticated)$/.test(error.code || '')) {
      ['denied', 'trips', 'archive', 'customers'].forEach(v => pending.add(v));
      schedule();
    } else {
      console.warn('Live workspace refresh unavailable', error.code);
    }
  }
  const stops = markers.map(([name, field]) => {
    const key = name + '.' + field;
    return onSnapshot(
      query(refs[name], orderBy(field, 'desc'), limit(1)),
      { includeMetadataChanges: true },
      snapshot => {
        if (closed || snapshot.metadata.hasPendingWrites) return;
        if (snapshot.metadata.fromCache) {
          ready.delete(key);
          return;
        }
        const head = snapshot.docs[0];
        const next = head ? [head.id, tripRevision(head.data())].join('/') : '';
        if (observed.has(key) && observed.get(key) !== next) {
          pending.add(name === 'customers' ? 'customers' : 'trips');
          if (name === 'archivedTrips' || field === 'restoredAt')
            pending.add('archive');
        }
        observed.set(key, next);
        if (!last.has(key)) last.set(key, next);
        if (!ready.has(key)) {
          ready.add(key);
          if (ready.size === markers.length) pending.add('connected');
        }
        schedule();
      },
      fail,
    );
  });
  return () => {
    closed = true;
    clearTimeout(timer);
    stops.forEach(stop => stop());
  };
}
