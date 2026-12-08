import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app } from '../server/http.js';
import { edit } from '../editor/edit.js';
import { report } from '../review/report.js';
import { makeTable, compareTables } from '../exchange/table.js';
import { variantImpact } from '../model/symbols.js';

const seed = JSON.parse(readFileSync(new URL('../fixtures/paper-signals.json', import.meta.url), 'utf8'));
const membersOf = (draft, endpoint) => report(draft).signals
  .find(signal => signal.members.some(end => end.key === endpoint)).members.map(end => end.key);

test('wires, same-name ports and equal-width aliases combine transitively', () => {
  assert.deepEqual(membersOf(seed, 'send/S1/out'), [
    'receive/B1/1', 'receive/O1/in', 'receive/O2/in', 'receive/P1/tap',
    'send/B1/1', 'send/J1/tap', 'send/P1/tap', 'send/S1/out', 'send/T1/tap',
  ]);
  assert.deepEqual(membersOf(seed, 'send/B1/0'), ['receive/B1/0', 'send/B1/0']);
  assert.deepEqual(membersOf(seed, 'send/B3/1'), ['send/B3/1']);
});

test('the drawn crossing preserves separate identity until an explicit endpoint is connected', () => {
  assert.deepEqual(membersOf(seed, 'send/M1/b'), ['send/J2/tap', 'send/M1/b']);
  const next = edit(seed, { type: 'connect', page: 'send', wire: {
    id: 'link', a: { node: 'J1', pin: 'tap' }, b: { node: 'J2', pin: 'tap' },
  } });
  assert.ok(membersOf(next, 'send/M1/b').includes('receive/O1/in'));
});

test('review exposes independent conflict, dangling, unmatched port and width evidence', () => {
  const issues = report(seed).issues;
  assert.ok(issues.some(issue => issue.code === 'LABEL_CONFLICT' && issue.members.includes('send/T1/tap')));
  assert.ok(issues.some(issue => issue.code === 'DANGLING_PIN' && issue.subject === 'send/S1/ref'));
  assert.ok(issues.some(issue => issue.code === 'UNPAIRED_PORT' && issue.subject === 'send/P2/tap'));
  assert.ok(issues.some(issue => issue.code === 'BUS_WIDTH' && issue.subject === 'A2'));
});

test('variant comparison retains wired stable pins and requires explicit detach for removed pins', () => {
  const draft = edit(seed, { type: 'connect', page: 'send', wire: {
    id: 'ref-link', a: { node: 'S1', pin: 'ref' }, b: { node: 'J2', pin: 'tap' },
  } });
  const page = draft.pages[0];
  assert.deepEqual(variantImpact(page, page.nodes[0], 'plain'), {
    added: [], removed: ['ref'], retained: ['out'], detached: ['ref-link'],
  });
  const action = { type: 'switch-variant', page: 'send', id: 'S1', variant: 'plain' };
  assert.throws(() => edit(draft, action), /ref-link/);
  const switched = edit(draft, { ...action, detach: true });
  assert.deepEqual(membersOf(switched, 'send/S1/out'), membersOf(seed, 'send/S1/out'));
  assert.ok(draft.pages[0].wires.some(wire => wire.id === 'ref-link'));
  assert.ok(!switched.pages[0].wires.some(wire => wire.id === 'ref-link'));
});

test('deleting a bus clears only its own wires and aliases', () => {
  const draft = edit(seed, { type: 'remove-node', page: 'send', id: 'B1' });
  assert.deepEqual(draft.aliases.map(alias => alias.id), ['A2']);
  assert.deepEqual(draft.pages[0].wires.map(wire => wire.id), ['w1', 'w2', 'w3', 'w5']);
  assert.ok(draft.pages[1].nodes.some(node => node.id === 'B1'));
});

test('saved table round trips, catches label-only changes and rejects duplicate members', () => {
  const table = makeTable(seed, 0);
  assert.equal(compareTables(JSON.parse(JSON.stringify(table)), table).matches, true);
  const changed = edit(seed, { type: 'rename-node', page: 'send', id: 'T1', label: 'SAMPLE' });
  const comparison = compareTables(table, makeTable(changed, 1));
  assert.equal(comparison.matches, false);
  assert.equal(comparison.changed.length, 1);
  assert.equal(comparison.added.length, 0);
  assert.equal(comparison.removed.length, 0);
  const forged = structuredClone(table);
  forged.signals[0].members.push(forged.signals[0].members[0]);
  assert.throws(() => compareTables(forged, table), /重复/);
});

test('HTTP saves only a valid current revision, reopens it and reads the exported version', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'circuitfolio-'));
  const statePath = join(directory, 'draft.json');
  const server = app(statePath);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const root = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(root + path);
  const jsonRequest = (path, method, value) => fetch(root + path, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value),
  });
  const state = await (await get('/api/draft')).json();
  assert.equal(state.revision, 0);
  const invalid = structuredClone(state.draft);
  invalid.pages[0].wires[0].b.node = 'missing';
  assert.equal((await jsonRequest('/api/draft', 'PUT', { draft: invalid, revision: 0 })).status, 400);
  const draft = edit(state.draft, { type: 'rename-node', page: 'send', id: 'T1', label: 'PULSE' });
  assert.equal((await jsonRequest('/api/draft', 'PUT', { draft, revision: 0 })).status, 200);
  assert.equal((await jsonRequest('/api/draft', 'PUT', state)).status, 409);
  const loaded = await (await get('/api/draft')).json();
  assert.equal(loaded.revision, 1);
  assert.equal(loaded.draft.pages[0].nodes.find(node => node.id === 'T1').label, 'PULSE');
  const download = await get('/api/connections');
  assert.match(download.headers.get('content-disposition'), /circuitfolio-r1/);
  const table = await download.json();
  assert.equal(table.document.revision, 1);
  assert.ok(!table.issues.some(issue => issue.code === 'LABEL_CONFLICT'));
  const comparison = await (await jsonRequest('/api/readback', 'POST', table)).json();
  assert.equal(comparison.matches, true);
  assert.match(await (await get('/')).text(), /id="board"/);
});
