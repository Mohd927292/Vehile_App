const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch } = require('firebase/firestore');
const collections = ['tripEntries', 'vehicles', 'parties', 'customers', 'drivers', 'fromcustomers', 'archivedTrips', 'loads'];

async function testExtras({ admin, alice, other, suspended, guest }) {
  const ref = (db, owner, name, id) => doc(db, 'workspaces', owner, name, id);
  const own = (name, id) => ref(admin, 'admin', name, id);
  const extra = id => own('tripExtras', id);
  const media = id => own('tripExtraMedia', id);
  const trip = { vehicleNo: 'KA 01', driverName: 'ARUN', date: '31-12-2026' };
  const repair = {
    tripId: 'first', vehicleNo: trip.vehicleNo, driverName: trip.driverName,
    dispatchDate: trip.date, entryDate: '2027-01-01', kind: 'repair',
    amountPaise: 15050, note: 'BRAKES', createdAt: serverTimestamp(),
    photo: { mime: 'image/jpeg', count: 10 }, audio: { mime: 'audio/mp4', count: 10 },
  };
  const payment = { ...repair, kind: 'advance', note: '', photo: { mime: 'image/png', count: 10 } };
  const chunk = { entryId: 'first_repair', media: 'photo', index: 0, data: 'YWJj' };

  // Exercise cached access calls for both full-sized chunk lists in one commit.
  const batch = writeBatch(admin);
  batch.set(own('tripEntries', 'first'), trip);
  batch.set(extra('first_repair'), repair);
  batch.set(extra('first_driver'), payment);
  for (const entryId of ['first_repair', 'first_driver']) {
    for (const type of ['photo', 'audio']) {
      for (let index = 0; index < 10; index++) {
        batch.set(media(entryId + '_' + type + '_' + index), {
          entryId, media: type, index, data: index === 0 ? 'A'.repeat(700000) : 'YQ==',
        });
      }
    }
  }
  await assertSucceeds(batch.commit());
  for (const [name, id, record, count] of [
    ['tripExtras', 'first_repair', repair, 2],
    ['tripExtraMedia', 'first_repair_photo_0', chunk, 40],
  ]) {
    assert.equal((await assertSucceeds(getDocs(collection(admin, 'workspaces', 'admin', name)))).size, count);
    assert.equal((await assertSucceeds(getDoc(own(name, id)))).exists(), true);
    await assertFails(updateDoc(own(name, id), record));
    await assertFails(deleteDoc(own(name, id)));
    await assertFails(setDoc(doc(admin, name, id), record));
    for (const [db, owner] of [[guest, 'admin'], [other, 'admin'], [alice, 'admin'],
      [alice, 'alice'], [admin, 'alice'], [suspended, 'suspended']]) {
      await assertFails(getDoc(ref(db, owner, name, id)));
      await assertFails(getDocs(collection(db, 'workspaces', owner, name)));
      await assertFails(setDoc(ref(db, owner, name, id), record));
    }
  }

  const second = { ...repair, tripId: 'second', photo: null, audio: null };
  await assertFails(setDoc(extra('second_repair'), second));
  await assertSucceeds(setDoc(own('tripEntries', 'second'), trip));
  await assertFails(setDoc(extra('second_driver'), second));
  await assertFails(setDoc(extra('second_repair'), { ...second, kind: 'payment' }));
  for (const bad of [
    { amountPaise: 0 }, { amountPaise: 1.5 }, { amountPaise: 100000000000 },
    { vehicleNo: 'KA 012' }, { driverName: 'ARUN K' }, { dispatchDate: '30-12-2026' },
    { entryDate: '01-01-2027' }, { entryDate: '2027-13-00' }, { createdAt: 123 },
    { note: 'a'.repeat(1501) }, { paid: true }, { audio: { mime: 'audio/mp3', count: 1 } },
    { photo: { mime: 'image/jpeg', count: 11 } }, { photo: { mime: 'image/png', count: 0 } },
    { photo: { mime: 'image/png', count: 1, url: 'external' } },
  ]) await assertFails(setDoc(extra('second_repair'), { ...second, ...bad }));
  await assertFails(setDoc(extra('second_driver'), { ...second, kind: 'unrecognized' }));
  await assertSucceeds(setDoc(extra('second_repair'), second));
  await assertSucceeds(setDoc(extra('second_driver'), {
    ...second, kind: 'deduction', amountPaise: 99999999999, audio: { mime: 'audio/mp4', count: 1 },
  }));
  const audio = { ...chunk, entryId: 'second_driver', media: 'audio' };
  await assertFails(setDoc(media('second_repair_photo_0'), { ...chunk, entryId: 'second_repair' }));
  await assertFails(setDoc(media('second_driver_audio_1'), { ...audio, index: 1 }));
  await assertFails(setDoc(media('missing_driver_audio_0'), { ...audio, entryId: 'missing_driver' }));
  for (const bad of [
    { entryId: 'first_driver' }, { media: 'photo' }, { index: 1 }, { index: -1 },
    { data: '' }, { data: 'bad!' }, { data: 'A'.repeat(700004) }, { extra: true },
  ]) await assertFails(setDoc(media('second_driver_audio_0'), { ...audio, ...bad }));
  await assertSucceeds(setDoc(media('second_driver_audio_0'), audio));
  const rollback = writeBatch(admin);
  rollback.set(own('tripEntries', 'third'), trip);
  rollback.set(extra('third_driver'), { ...second, tripId: 'third', kind: 'payment' });
  rollback.set(media('third_driver_photo_0'), { ...chunk, entryId: 'third_driver' });
  await assertFails(rollback.commit());
  assert.equal((await getDoc(own('tripEntries', 'third'))).exists(), false);
  assert.equal((await getDoc(extra('third_driver'))).exists(), false);
  console.log('PASS: admin-only extras, parent snapshots, immutable rows, chunk validation and atomic writes.');
}

async function main() {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^(127\.0\.0\.1|localhost):\d+$/, 'Use a local emulator only');
  const environment = await initializeTestEnvironment({ projectId: 'demo-triptrack', firestore: { rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') } });
  try {
    await environment.clearFirestore();
    await environment.withSecurityRulesDisabled(async context => {
      for (const [uid, active, role] of [['alice', true, 'user'], ['bob', true, 'user'], ['admin', true, 'admin'], ['inactive', false, 'user']]) {
        await setDoc(doc(context.firestore(), 'staff', uid), { active, role, email: `${uid}@example.test`, displayName: uid });
      }
      await setDoc(doc(context.firestore(), 'tripEntries', 'legacy'), { preserved: true });
      for (const uid of ['other', 'suspended']) {
        await setDoc(doc(context.firestore(), 'staff', uid), { role: 'admin', active: uid === 'other' });
      }
      for (const uid of ['alice', 'suspended']) {
        await setDoc(doc(context.firestore(), 'workspaces', uid, 'tripEntries', 'first'),
          { vehicleNo: 'KA 01', driverName: 'ARUN', date: '31-12-2026' });
      }
    });
    const alice = environment.authenticatedContext('alice').firestore();
    const bob = environment.authenticatedContext('bob').firestore();
    const admin = environment.authenticatedContext('admin').firestore();
    const guest = environment.unauthenticatedContext().firestore();
    const inactive = environment.authenticatedContext('inactive').firestore();
    await testExtras({
      admin, alice, guest, other: environment.authenticatedContext('other').firestore(),
      suspended: environment.authenticatedContext('suspended').firestore(),
    });
    for (const name of collections) {
      const parts = ['workspaces', 'alice', name, 'same-id'];
      await assertSucceeds(setDoc(doc(alice, ...parts), { owner: 'alice' }));
      await assertSucceeds(setDoc(doc(bob, 'workspaces', 'bob', name, 'same-id'), { owner: 'bob' }));
      assert.equal((await assertSucceeds(getDoc(doc(alice, ...parts)))).data().owner, 'alice');
      assert.equal((await assertSucceeds(getDoc(doc(admin, ...parts)))).data().owner, 'alice');
      await assertSucceeds(getDocs(collection(admin, 'workspaces', 'bob', name)));
      await assertSucceeds(updateDoc(doc(admin, ...parts), { editedByAdmin: true }));
      await assertFails(getDoc(doc(bob, ...parts)));
      await assertFails(getDocs(collection(bob, 'workspaces', 'alice', name)));
      await assertFails(setDoc(doc(bob, ...parts), { owner: 'bob' }));
      await assertFails(getDoc(doc(guest, ...parts)));
      await assertFails(getDoc(doc(inactive, ...parts)));
      await assertFails(setDoc(doc(alice, name, 'root-write'), { owner: 'alice' }));
      await assertFails(setDoc(doc(admin, name, 'root-write'), { owner: 'admin' }));
    }
    await assertSucceeds(getDoc(doc(admin, 'tripEntries', 'legacy')));
    await assertFails(getDoc(doc(alice, 'tripEntries', 'legacy')));
    await assertSucceeds(getDocs(collection(admin, 'staff')));
    await assertFails(getDocs(collection(alice, 'staff')));
    await assertSucceeds(getDoc(doc(alice, 'staff', 'alice')));
    await assertFails(getDoc(doc(alice, 'staff', 'bob')));
    await assertFails(updateDoc(doc(alice, 'staff', 'alice'), { role: 'admin' }));
    await assertFails(setDoc(doc(admin, 'workspaces', 'missing', 'tripEntries', 'x'), { owner: 'missing' }));
    const newcomer = environment.authenticatedContext('new-user', { email: 'new@example.test' }).firestore();
    const profile = { email: 'new@example.test', displayName: 'New user', role: 'user', active: true, createdAt: serverTimestamp() };
    await assertFails(setDoc(doc(newcomer, 'staff', 'new-user'), { ...profile, role: 'admin' }));
    await assertFails(setDoc(doc(newcomer, 'staff', 'new-user'), { ...profile, email: 'spoof@example.test' }));
    await assertSucceeds(setDoc(doc(newcomer, 'staff', 'new-user'), profile));
    await assertSucceeds(setDoc(doc(newcomer, 'workspaces', 'new-user', 'tripEntries', 'first'), { owner: 'new-user' }));
    await assertFails(setDoc(doc(newcomer, 'workspaces', 'alice', 'tripEntries', 'first'), { owner: 'new-user' }));
    console.log('PASS: isolated reads/writes/queries for eight collections; admin switching; protected legacy records; self-registration and role escalation.');
  } finally { await environment.cleanup(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
