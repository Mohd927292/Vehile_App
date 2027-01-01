// Exercise the actual app service against Firestore Emulator using the web SDK adapter.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const babel = require('@babel/core');
const firestore = require('firebase/firestore');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');

async function main() {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^(127\.0\.0\.1|localhost):\d+$/, 'Use a local emulator only');
  const environment = await initializeTestEnvironment({ projectId: 'demo-triptrack', firestore: { rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') } });
  try {
    await environment.clearFirestore();
    await environment.withSecurityRulesDisabled(async context => {
      for (const uid of ['admin', 'alice', 'bob']) await firestore.setDoc(firestore.doc(context.firestore(), 'staff', uid), { active: true, role: uid === 'admin' ? 'admin' : 'user' });
    });
    const db = environment.authenticatedContext('admin').firestore();
    const cache = new Map();
    const mocks = {
      '@react-native-firebase/firestore': { ...firestore, getFirestore: () => db },
      '@react-native-firebase/app': { getApps: () => [{}], initializeApp: () => {} },
      '@react-native-firebase/auth': { getAuth: () => ({ currentUser: { uid: 'admin' } }) },
    };
    function load(filename) {
      filename = path.resolve(filename);
      if (cache.has(filename)) return cache.get(filename).exports;
      const compiled = new Module(filename, module);
      cache.set(filename, compiled);
      compiled.filename = filename;
      compiled.paths = Module._nodeModulePaths(path.dirname(filename));
      compiled.require = name => {
        if (mocks[name]) return mocks[name];
        if (name.startsWith('.')) return load(path.resolve(path.dirname(filename), name + '.js'));
        return require(name);
      };
      const transformed = babel.transformFileSync(filename, { babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs'] });
      compiled._compile(transformed.code, filename);
      return compiled.exports;
    }
    const root = path.join(__dirname, '..', 'src');
    const scope = load(path.join(root, 'services', 'workspace.js'));
    const { observeWorkspace } = load(path.join(root, 'services', 'workspaceSync.js'));
    const { tripRevision } = load(path.join(root, 'utils', 'tripRevision.js'));
    const { tripService, vehicleTripService } = load(path.join(root, 'config', 'firebase.js'));
    const trip = { vehicleNo: 'MH-12 AB 1234', driverName: 'Driver / Test', date: '30-09-2026', dateTimestamp: firestore.Timestamp.fromDate(new Date(2026, 8, 30)), amount: 250, locations: [{ from: 'Depot / A', to: 'Acme' }, { from: 'Depot / A', to: 'Acme' }, { from: 'Depot B', to: 'Beta' }] };
    scope.activateWorkspace('alice');
    const aliceId = await tripService.addTrip(trip);
    assert.equal((await tripService.getTripPage()).trips.length, 1);
    assert.equal((await tripService.getLoadPage()).trips.length, 3);
    assert.equal((await tripService.getLoadPage({ search: 'beta' })).trips.length, 1);
    const parties = await vehicleTripService.getPartySummaries();
    assert.equal(parties.find(row => row.to === 'ACME').loadCount, 2);
    const acme = parties.find(row => row.to === 'ACME');
    const page = await vehicleTripService.getPartyTripPage({ partyId: acme.id, to: acme.to, month: '2026-09' });
    assert.equal(page.trips.length, 1);
    scope.activateWorkspace('bob');
    assert.equal((await tripService.getTripPage()).trips.length, 0);
    const bobId = await tripService.addTrip({ ...trip, amount: 999 });
    assert.equal((await tripService.getTripPage()).trips[0].id, bobId);
    scope.activateWorkspace('alice');
    const oldVersion = tripRevision((await tripService.getTripPage()).trips[0]);
    const selected = (await tripService.getLoadPage()).trips;
    await tripService.updateTrip(aliceId, { vehicleNo: 'MH12AB1234', date: '01-08-2026', dateTimestamp: firestore.Timestamp.fromDate(new Date(2026, 7, 1)), locations: [trip.locations[0]] });
    await assert.rejects(() => tripService.updateTrip(aliceId, {amount: 600}, {expectedRevision: oldVersion}), /another device/);
    await assert.rejects(() => tripService.deleteTrip(aliceId, {selectedRows: selected}), /changed|archived/);
    assert.equal((await vehicleTripService.getVehicleSummaries())[0].loadCount, 1);
    const updated = await vehicleTripService.getPartySummary(acme.id);
    assert.equal(updated.loadCount, 1);
    assert.equal((await tripService.getLoadPage()).trips.length, 1);
    assert.equal((await tripService.getLoadPage({ search: 'beta' })).trips.length, 0);
    assert.equal(updated.monthCounts['2026-09'], 0);
    assert.equal(updated.monthCounts['2026-08'], 1);
    await tripService.deleteTrip(aliceId, {selectedRows: (await tripService.getLoadPage()).trips, workspaceId: 'alice'});
    assert.equal((await tripService.getTripPage()).trips.length, 0);
    assert.equal((await tripService.getLoadPage()).trips.length, 0);
    assert.equal((await tripService.getArchivedTrips()).trips[0].id, aliceId);
    await tripService.restoreTrip(aliceId);
    assert.equal((await tripService.getArchivedTrips()).trips.length, 0);
    assert.equal((await tripService.getTripPage()).trips.length, 1);
    assert.equal((await vehicleTripService.getPartySummary(acme.id)).loadCount, 1);
    const idempotent = { ...trip, clientId: 'persisted-draft' };
    await tripService.addTrip(idempotent); await tripService.addTrip(idempotent);
    assert.equal((await tripService.getTripPage()).trips.length, 2);
    await tripService.deleteTrip('persisted-draft');
    await assert.rejects(() => tripService.addTrip(idempotent), /archived/);
    await assert.rejects(() => tripService.restoreTrip('persisted-draft', {workspaceId:'bob'}), /Workspace changed/);
    await assert.rejects(() => tripService.restoreTrip('persisted-draft', {expectedRevision:'old'}), /another device/);
    const otherDevice = environment.authenticatedContext('alice').firestore();
    const markers = new Map();
    const events = [];
    const stop = observeWorkspace('alice', markers, event => events.push(event));
    const waitFor = async group => {
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline && !events.some(event => event[group]))
        await new Promise(resolve => setTimeout(resolve, 50));
      assert.ok(events.some(event => event.owner === 'alice' && !event.denied && event[group]), 'missing event ' + group);
      events.length = 0;
    };
    try {
      await waitFor('connected');
      const active = firestore.doc(otherDevice, 'workspaces/alice/tripEntries/remote');
      const archive = firestore.doc(otherDevice, 'workspaces/alice/archivedTrips/remote');
      const stamp = firestore.serverTimestamp();
      await firestore.setDoc(active, {createdAt: stamp});
      await waitFor('trips');
      await firestore.updateDoc(active, {updatedAt: stamp});
      await waitFor('trips');
      await firestore.updateDoc(active, {updatedAt: stamp});
      await waitFor('trips');
      await firestore.writeBatch(otherDevice).delete(active).set(archive, {deletedAt:stamp}).commit();
      await waitFor('archive');
      await firestore.writeBatch(otherDevice).delete(archive).set(active, {restoredAt:stamp}).commit();
      await waitFor('archive');
      await firestore.deleteDoc(active);
      await firestore.setDoc(firestore.doc(otherDevice, 'workspaces/alice/customers/new'), {updatedAt:stamp});
      await waitFor('customers');
      assert.equal(markers.size, 5);
      console.log('PASS: second authenticated SDK client, create, repeated edits, archive, restore and customer notifications. Stale edit, stale archive, draft replay and wrong workspace rejected.');
    } finally { stop(); }
    const pending = tripService.addTrip(trip);
    scope.activateWorkspace('bob');
    await pending;
    await assert.rejects(() => tripService.deleteTrip(aliceId, {workspaceId:'alice'}), /Workspace changed/);
    assert.equal((await tripService.getTripPage()).trips.length, 1);
    assert.equal((await tripService.getTripPage({ workspaceId: 'alice' })).trips.length, 2);
    // One immutable payment and repair per vehicle, irrespective of route count.
    scope.activateWorkspace('admin');
    const extrasService = load(path.join(root,'services','tripExtras.js'));
    const extras = {
      repair: { amount:'12.09', kind:'repair', note:'Wheel',entryDate:'2026-09-04',
        media:{photo:{mime:'image/png',data:'A'.repeat(700004)}} },
      driver: { amount:'15',kind:'deduction', note:'Cut',entryDate:'2026-11-02',
        media:{audio:{mime:'audio/mp4',data:'YWFh'}} },
    };
    const entered = {...trip,clientId:'one-vehicle'};
    const save = () => tripService.addTrip(entered,'admin',{extras,returnSavedTrip:true});
    const saved = await save();
    assert.equal(saved.amount,250);
    assert.equal(saved.extras,undefined);
    assert.equal(saved.locations.length,3);
    assert.equal((await save()).vehicleNo,saved.vehicleNo);
    const lines = await extrasService.savedExtras('admin',entered.clientId);
    assert.equal(lines.repair.note,'WHEEL');
    assert.equal(lines.repair.amountPaise,1209);
    assert.equal(lines.driver.amountPaise,1500);
    assert.equal(lines.driver.entryDate,'2026-11-02');
    const secondClient = environment.authenticatedContext('admin').firestore();
    const all = await firestore.getDocs(firestore.collection(secondClient,'workspaces','admin','tripExtras'));
    assert.equal(all.size,2);
    const photo = await extrasService.readExtraMedia({...lines.repair,owner:'admin',entryId:'one-vehicle_repair'},'photo');
    assert.equal(photo.data,extras.repair.media.photo.data);
    assert.equal((await firestore.getDoc(firestore.doc(secondClient,'workspaces','admin','tripExtraMedia','one-vehicle_driver_audio_0'))).data().data,'YWFh');
    extras.driver.amount='16';
    await assert.rejects(save,/already saved/);
    await assert.rejects(() => tripService.updateTrip('one-vehicle',{amount:12},{workspaceId:'admin',extras}),/already saved/);
    const still = await firestore.getDoc(firestore.doc(secondClient,'workspaces','admin','tripEntries','one-vehicle'));
    assert.equal(still.data().amount,250);
    await tripService.addTrip({...trip,clientId:'another-vehicle'},'admin');
    await tripService.updateTrip('another-vehicle',{amount:20},{workspaceId:'admin',extras:{driver:extras.driver}});
    assert.equal((await extrasService.savedExtras('admin','another-vehicle')).driver.amountPaise,1600);
    await tripService.deleteTrip('one-vehicle',{workspaceId:'admin'});
    await tripService.restoreTrip('one-vehicle',{workspaceId:'admin'});
    assert.equal((await extrasService.savedExtras('admin','one-vehicle')).repair.amountPaise,1209);
    console.log('PASS: atomic extras, media chunks, replay, second client reads, archive, edit and amount isolation.');
    scope.activateWorkspace('legacy');
    await assert.rejects(() => tripService.addTrip(trip), /preserved for review/);
    await assert.rejects(() => tripService.deleteTrip(aliceId), /preserved for review/);
    console.log('PASS: actual trip create/edit/archive/restore, party and month totals, normalized vehicles, encoded locations, isolated workspaces and in-flight switching.');
  } finally { await environment.cleanup(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
