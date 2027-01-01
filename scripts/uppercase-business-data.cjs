// Explicit, backed-up, field-masked conversion. Legacy root records, IDs,
// authentication profiles, timestamps and financial values are never rewritten.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Module = require('node:module');
const babel = require('@babel/core');
const assert = require('node:assert/strict');
const folder = process.argv.find(arg => arg.startsWith('--backup='))?.slice(9);
if (!folder) throw new Error('Pass --backup=<fresh workspace backup directory>.');
const project = 'vehicle2-79fd6';
const root = `projects/${project}/databases/(default)/documents/`;
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const modules = new Map();
function load(file) {
  file = path.resolve(file);
  if (modules.has(file)) return modules.get(file).exports;
  const m = new Module(file, module);
  modules.set(file, m);
  m.require = name => name.startsWith('.')
    ? load(path.resolve(path.dirname(file), name + '.js')) : require(name);
  m._compile(babel.transformFileSync(file, {
    babelrc: false, configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  }).code, file);
  return m.exports;
}
const { makeSearchTokens } = load('src/utils/loadRecords.js');
const { partyKey } = load('src/utils/tripData.js');
const textFields = ['vehicleNo', 'driverName', 'from', 'to', 'msName',
  'address', 'address1', 'address2', 'gstin', 'phone', 'phoneNo',
  'email', 'notes', 'description'];
const string = value => ({ stringValue: value });
const strings = values => ({ arrayValue: { values: values.map(string) } });
const value = (fields, name) => fields[name]?.stringValue || '';
function normalize(fields) {
  const next = { ...fields };
  for (const name of textFields)
    if (typeof fields[name]?.stringValue === 'string')
      next[name] = string(fields[name].stringValue.toUpperCase());
  if (fields.locations?.arrayValue)
    next.locations = { arrayValue: { values: (fields.locations.arrayValue.values || []).map(item =>
      item.mapValue ? { mapValue: { fields: normalize(item.mapValue.fields || {}) } } : item,
    ) } };
  return next;
}
const manifest = read(path.join(folder, 'manifest.json'));
const plan = [];
for (const collection of manifest.filter(item => item.path.startsWith('workspaces/'))) {
  const kind = collection.path.split('/').at(-1);
  for (const document of read(path.join(folder, collection.file))) {
    assert(document.name.startsWith(root + 'workspaces/'));
    const before = document.fields || {};
    const next = normalize(before);
    if (kind === 'drivers' && before.driverName)
      next.driverKey = string(value(next, 'driverName').toLowerCase());
    if (kind === 'fromcustomers' && before.from)
      next.fromlower = string(value(next, 'from').toLowerCase());
    if (kind === 'customers' && before.msName)
      next.msnamelower = string(value(next, 'msName').replace(/\s+/g, ' ').trim().toLowerCase());
    if (kind === 'parties' && before.to)
      next.partyKey = string(partyKey(value(next, 'to')));
    if ((kind === 'tripEntries' || kind === 'archivedTrips') && before.locations)
      next.partyKeys = strings([...new Set((next.locations.arrayValue.values || [])
        .map(item => partyKey(value(item.mapValue?.fields || {}, 'to'))).filter(Boolean))]);
    if (kind === 'loads')
      next.searchTokens = strings(makeSearchTokens([
        value(next, 'vehicleNo'), value(next, 'vehicleKey'), value(next, 'driverName'),
        value(next, 'from'), value(next, 'to'), value(next, 'date'),
      ]));
    const mask = Object.keys(next).filter(key => JSON.stringify(before[key]) !== JSON.stringify(next[key]));
    // Identity and numbers must survive byte-for-byte, including nested party IDs.
    for (const key of ['partyId', 'tripId', 'createdBy', 'amount', 'tripAmount', 'dateTimestamp', 'createdAt'])
      assert.deepEqual(next[key], before[key]);
    const oldLocations = before.locations?.arrayValue?.values || [];
    (next.locations?.arrayValue?.values || []).forEach((item, index) =>
      assert.deepEqual(item.mapValue?.fields?.partyId, oldLocations[index]?.mapValue?.fields?.partyId));
    if (mask.length) plan.push({ name: document.name, updateTime: document.updateTime,
      mask, fields: Object.fromEntries(mask.map(key => [key, next[key]])) });
  }
}
fs.writeFileSync(path.join(folder, 'uppercase-plan.json'), JSON.stringify(plan, null, 2));
console.log(`Planned uppercase updates: ${plan.length} workspace documents; IDs and financial fields preserved.`);
const verifyOnly = process.argv.includes('--verify');
if (!process.argv.includes('--apply') && !verifyOnly) process.exit(0);
const token = execFileSync('powershell.exe', ['-NoProfile', '-Command', 'gcloud auth print-access-token'], { encoding: 'utf8' }).trim();
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
(async () => {
  let changed = verifyOnly ? plan.length : 0;
  for (let index = 0; index < plan.length && !verifyOnly; index += 10) {
    const group = plan.slice(index, index + 10);
    const response = await fetch(`https://firestore.googleapis.com/v1/${root.slice(0, -1)}:commit`, {
      method: 'POST', headers, body: JSON.stringify({ writes: group.map(item => ({
        update: { name: item.name, fields: item.fields },
        updateMask: { fieldPaths: item.mask },
        currentDocument: { updateTime: item.updateTime },
      })) }),
    });
    if (!response.ok) throw new Error(`Stopped after ${changed} updates: ${response.status} ${await response.text()}`);
    changed += group.length;
    fs.writeFileSync(path.join(folder, 'uppercase-applied.json'), JSON.stringify({ changed, total: plan.length, time: new Date().toISOString() }));
  }
  // Re-read every changed record and check exactly the requested fields.
  for (let index = 0; index < plan.length; index += 10)
    await Promise.all(plan.slice(index, index + 10).map(async item => {
      const response = await fetch('https://firestore.googleapis.com/v1/' + item.name.split('/').map(encodeURIComponent).join('/'), { headers });
      if (!response.ok) throw new Error(`Verification failed: ${response.status}`);
      const current = await response.json();
      for (const key of item.mask) assert.deepEqual(current.fields[key], item.fields[key]);
    }));
  console.log(`Verified ${changed} uppercase workspace updates. Legacy originals and authentication remain preserved.`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
