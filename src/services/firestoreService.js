import { uppercaseText } from '../utils/uppercaseText';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAuth } from '@react-native-firebase/auth';
import { workspaceCollection, getWorkspaceId } from './workspace';
import {
  query,
  orderBy,
  startAt,
  endAt,
  limit,
  getDocsFromServer,
} from '@react-native-firebase/firestore';
import { referenceCache } from './referenceCache';

referenceCache.configureStorage(AsyncStorage);

const suggestionLookup = async (
  collection,
  field,
  display,
  text,
  uppercase = false,
) => {
  const value = String(text || '').trim();
  if (!value) return [];
  const actor = getAuth().currentUser?.uid;
  if (!actor) throw new Error('Sign in before looking up suggestions.');
  const owner = getWorkspaceId();
  const scope = `${actor}:${owner}`;
  const search = uppercase ? value.toUpperCase() : value.toLowerCase();
  // Reuse the short-prefix result for successive keystrokes when it is complete.
  // Large catalogs still use indexed queries, never an unbounded collection scan.
  const fetchPrefix = prefix =>
    referenceCache.read(
      scope,
      `${collection}:${prefix}`,
      async () => {
        const snapshot = await getDocsFromServer(
          query(
            workspaceCollection(collection, owner),
            orderBy(field),
            startAt(prefix),
            endAt(prefix + '\uf8ff'),
            limit(50),
          ),
        );
        return snapshot.docs.map(doc => ({
          id: doc.id,
          label: uppercaseText(String(doc.data()[display] || '')),
          key: String(doc.data()[field] || ''),
        }));
      },
      { persist: true },
    );
  const prefix = search.slice(0, 2);
  let rows = await fetchPrefix(prefix);
  if (rows.length === 50 && search !== prefix) rows = await fetchPrefix(search);
  return rows
    .filter(row => row.key.startsWith(search))
    .map(row => ({
      id: row.id,
      label: row.label,
      name: row.label,
      value: row.id,
      ...(collection === 'vehicles' ? { vehicleNo: row.label } : {}),
      ...(collection === 'drivers' ? { driverName: row.label } : {}),
    }));
};

export const getVehicleSuggestions = text =>
  suggestionLookup('vehicles', 'vehicleNo', 'vehicleNo', text, true);
export const getDriverSuggestions = text =>
  suggestionLookup('drivers', 'driverKey', 'driverName', text);
export const getFromLocationSuggestions = text =>
  suggestionLookup('fromcustomers', 'fromlower', 'from', text);
export const getCustomerSuggestions = text =>
  suggestionLookup('customers', 'msnamelower', 'msName', text);
