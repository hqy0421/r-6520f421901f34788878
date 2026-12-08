import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeExcerpt } from '../topology/excerpt.js';
import { compareExcerpt, readExcerpt } from '../exchange/excerpt-table.js';
import { edit } from '../editor/edit.js';
import { app } from '../server/http.js';

const seed = JSON.parse(readFileSync(
  new URL('../fixtures/paper-signals.json', import.meta.url), 'utf8'));
const three = JSON.parse(readFileSync(
  new URL('../fixtures/excerpt-three.json', import.meta.url), 'utf8'));
const VISIBLE_PAGES = ['alpha', 'beta'];

function findSignal(table, nodeLabel) {
  return table.signals.find(signal => signal.members.some(member => member.node === nodeLabel));
}

test('excerpt keeps the real full-draft groups instead of recompiling visible pages alone', () => {
  const table = makeExcerpt(three, VISIBLE_PAGES, 0);
  assert.equal(table.format, 'circuitfolio-excerpt/v1');
  assert.deepEqual(table.pages.map(page => page.title), ['甲页 · 信号起点', '乙页 · 观察点']);

  // 讲台信号组在完整稿里经同名端口 LINK 跨页接到观察窗；节选表里必须仍是同一组。
  const link = findSignal(table, '讲台信号');
  const labels = link.members.map(member => member.node);
  assert.ok(labels.includes('观察窗'));
  assert.ok(labels.includes('讲台信号'));
  // 这条跨页关系是学生能从端口同名标注辨认的外部桥。
  assert.ok(link.bridges.some(bridge => bridge.type === 'port' && bridge.label === 'LINK'));
  assert.equal(link.connectedWithinExcerpt, false);

  // 中继组：甲、乙三块只在未发出的丙页上接通，节选内看不到任何可见桥。
  const relay = findSignal(table, 'RELAY-TAG');
  assert.equal(relay.localComponents.length, 3);
  assert.deepEqual(relay.bridges, [
    { type: 'hidden', between: [] },
    { type: 'hidden', between: [] },
  ]);
  assert.equal(relay.connectedWithinExcerpt, false);
  assert.ok(relay.members.some(member => member.node === '中继观察'));

  // SOLO 是没有同名伙伴的独立端口，单独成组。
  const solo = findSignal(table, 'SOLO');
  assert.equal(solo.members.length, 1);
  assert.equal(solo.connectedWithinExcerpt, true);
});

test('student-facing table never carries hidden page names, internal ids or hidden endpoints', () => {
  const table = makeExcerpt(three, VISIBLE_PAGES, 3);
  const raw = JSON.stringify(table);
  for (const secret of ['gamma', '丙页', 'GH1', 'GH2', 'GH3', 'alpha', 'beta', '内部中继']) {
    assert.ok(!raw.includes(secret), '对外表泄露了内部信息：' + secret);
  }
  // 对外端点只含页名/图元名/引脚等学生可见字段。
  for (const signal of table.signals) {
    for (const member of signal.members) {
      assert.deepEqual(Object.keys(member).sort(), ['kind', 'node', 'page', 'pin', 'role']);
      assert.ok(table.pages.some(page => page.title === member.page));
    }
  }
  // 信号编号是节选表自己的不透明编号，与图元内部 id 无关。
  assert.deepEqual(table.signals.map(signal => signal.id),
    table.signals.map((_, index) => 'G' + String(index + 1).padStart(2, '0')));
});

test('equal labels on different groups are never merged by name', () => {
  // 两个 tag 同名 CLOCK，但没有任何导线/端口/别名关系——必须保持两组。
  const draft = structuredClone(three);
  draft.pages[1].nodes.push({
    id: 'TX', kind: 'tag', label: 'RELAY-TAG', x: 600, y: 380,
  });
  const table = makeExcerpt(draft, VISIBLE_PAGES, 0);
  const sameName = table.signals.filter(signal =>
    signal.members.some(member => member.node === 'RELAY-TAG'));
  assert.equal(sameName.length, 2);
  assert.notDeepEqual(sameName[0].members.map(member => member.pin),
    sameName[1].members.map(member => member.pin));
});

test('a fully visible two-page excerpt needs no hidden bridges', () => {
  // 两页全发时，所有跨页关系都能由同名端口或等宽别名解释，绝不应出现 hidden 桥。
  const table = makeExcerpt(seed, ['send', 'receive'], 0);
  assert.ok(table.signals.length > 0);
  assert.ok(!JSON.stringify(table).includes('"type":"hidden"'));
  const pulse = table.signals.find(signal =>
    signal.members.some(member => member.node === '讲台标记' && member.pin === 'out'));
  assert.ok(pulse.members.some(member => member.node === '观察窗'));
  assert.ok(pulse.bridges.some(bridge => bridge.type === 'port' && bridge.label === 'PULSE'));
  // 等宽总线别名把两页位盒的同序位接成一组；这条关系两端都在节选里，无需任何桥。
  const bitZero = table.signals.find(signal =>
    signal.members.some(member => member.node === '副页位盒' && member.pin === '0')
    && signal.members.some(member => member.node === '页内位盒' && member.pin === '0'));
  assert.equal(bitZero.bridges.length, 0);
  assert.equal(bitZero.localComponents.length, 1);
});

test('readback: renaming a hidden page is invisible and produces no difference', () => {
  const exported = makeExcerpt(three, VISIBLE_PAGES, 0);
  const renamed = structuredClone(three);
  renamed.pages.find(page => page.id === 'gamma').title = '丙页 · 完全不同的内部名称';
  renamed.pages.find(page => page.id === 'gamma').id = 'gamma-renamed';
  // 同时重排可见页内部图元 id，证明锚点不依赖内部编号。
  renamed.pages[0].nodes[0].id = 'A1-RENAMED';
  renamed.pages[0].wires[0].a.node = 'A1-RENAMED';
  const result = compareExcerpt(exported, renamed, 1);
  assert.equal(result.matches, true);
  assert.deepEqual(result.changes, {
    visibleDetour: 0, externalBridgeBreak: 0, externalBridgeAdded: 0, memberChanged: 0,
  });
});

test('readback: a new visible wire between local components is reported as visible detour', () => {
  const exported = makeExcerpt(three, VISIBLE_PAGES, 0);
  // 甲页上 RELAY-TAG 块与 ALPHA-AUX 块原本只在丙页接通；现在在发下来的甲页直接接线。
  const connected = edit(three, {
    type: 'connect', page: 'alpha', wire: {
      id: 'new-wire', a: { node: 'PH', pin: 'tap' }, b: { node: 'PA', pin: 'tap' },
    },
  });
  const result = compareExcerpt(exported, connected, 1);
  assert.equal(result.matches, false);
  assert.equal(result.changes.visibleDetour, 1);
  assert.equal(result.changes.externalBridgeBreak, 0);
  const change = result.changed[0];
  assert.equal(change.before.componentCount, 3);
  assert.equal(change.after.componentCount, 2);
  // 成员身份完全没变，只是接线方式变了。
  assert.deepEqual(change.before.members, change.after.members);
});

test('readback: cutting the hidden relay splits one group and is an external bridge break', () => {
  const exported = makeExcerpt(three, VISIBLE_PAGES, 0);
  // 拆掉丙页上的中继导线，甲页 RELAY 块与乙页观察块不再同组。
  const cut = edit(three, { type: 'remove-wire', page: 'gamma', id: 'w1' });
  const result = compareExcerpt(exported, cut, 1);
  assert.equal(result.matches, false);
  assert.ok(result.changes.externalBridgeBreak >= 1);
  assert.equal(result.changes.visibleDetour, 0);
  const split = result.changed.find(change =>
    change.reasons.some(reason => reason.kind === 'external-bridge-break'));
  assert.ok(split);
  assert.equal(split.after, null);
});

test('readback: merging two groups with a visible wire is a visible detour, not a break', () => {
  const exported = makeExcerpt(three, VISIBLE_PAGES, 0);
  const merged = edit(three, {
    type: 'connect', page: 'alpha', wire: {
      id: 'merge-wire', a: { node: 'P2', pin: 'tap' }, b: { node: 'T2', pin: 'tap' },
    },
  });
  const result = compareExcerpt(exported, merged, 2);
  assert.equal(result.matches, false);
  assert.ok(result.changes.visibleDetour >= 1);
  assert.equal(result.changes.externalBridgeBreak, 0);
  assert.equal(result.changes.memberChanged, 0);
});

test('readback: removing the visible cross-page port wire breaks that port bridge', () => {
  const exported = makeExcerpt(three, VISIBLE_PAGES, 0);
  // 乙页上 LINK 端口到观察窗的导线被拆：观察窗脱离讲台信号组。
  const cut = edit(three, { type: 'remove-wire', page: 'beta', id: 'w1' });
  const result = compareExcerpt(exported, cut, 1);
  assert.equal(result.changes.externalBridgeBreak, 1);
  assert.equal(result.matches, false);
});

test('readback: identical content re-exported matches, and re-export is byte-stable', () => {
  const first = makeExcerpt(three, VISIBLE_PAGES, 5);
  const again = makeExcerpt(structuredClone(three), VISIBLE_PAGES, 5);
  assert.equal(JSON.stringify(first), JSON.stringify(again));
  const result = compareExcerpt(first, three, 5);
  assert.equal(result.matches, true);
  assert.equal(result.importedRevision, 5);
  assert.equal(result.currentRevision, 5);
});

test('readback rejects forged tables that leak hidden pages or internal ids', () => {
  const exported = makeExcerpt(three, VISIBLE_PAGES, 0);
  const forged = structuredClone(exported);
  forged.pages.push({ title: '丙页 · 教师内部中继（不发）' });
  assert.throws(() => readExcerpt(forged, {
    allowedPages: exported.pages.map(page => page.title),
  }), /节选之外/);

  const forgedMember = structuredClone(exported);
  forgedMember.signals[0].members[0].node = 'GH1';
  forgedMember.signals[0].localComponents[0][0].node = 'GH1';
  // 结构仍合法但引用了不存在的图元名——readExcerpt 只做结构校验，
  // 这里确认结构校验本身不会因为换名而崩溃，真正的身份对照发生在 compareExcerpt。
  assert.doesNotThrow(() => readExcerpt(forgedMember));
  const result = compareExcerpt(forgedMember, three, 0);
  assert.equal(result.matches, false);
});

test('excerpt rejects invalid page selections', () => {
  assert.throws(() => makeExcerpt(three, ['alpha'], 0), /至少需要选择两个图页/);
  assert.throws(() => makeExcerpt(three, ['alpha', 'alpha'], 0), /图页重复/);
  assert.throws(() => makeExcerpt(three, ['alpha', 'missing'], 0), /未知图页/);
});

test('excerpt rejects duplicate visible names that would collapse distinct endpoints', () => {
  const draft = structuredClone(three);
  draft.pages[0].nodes.push({
    id: 'DUP', kind: 'tag', label: 'SOLO', x: 100, y: 380, // 与已有端口 SOLO 同名
  });
  assert.throws(() => makeExcerpt(draft, VISIBLE_PAGES, 0), /重名/);

  const renamedPage = structuredClone(three);
  renamedPage.pages[1].title = renamedPage.pages[0].title;
  assert.throws(() => makeExcerpt(renamedPage, VISIBLE_PAGES, 0), /图页存在重名/);
});

test('a cross-page alias with both buses visible is local; a one-sided alias becomes a hidden bridge', () => {
  const draft = structuredClone(three);
  draft.pages[0].nodes.push({ id: 'BA', kind: 'bus', label: '甲页总线', x: 100, y: 400, width: 2 });
  draft.pages[1].nodes.push({ id: 'BB', kind: 'bus', label: '乙页总线', x: 400, y: 400, width: 2 });
  draft.pages[2].nodes.push({ id: 'BG', kind: 'bus', label: '隐藏总线', x: 300, y: 300, width: 2 });
  // 两端都在节选页：跨页别名仍属节选内可接通。
  draft.aliases.push({ id: 'AL-VISIBLE', left: { page: 'alpha', node: 'BA' }, right: { page: 'beta', node: 'BB' } });
  const visible = makeExcerpt(draft, VISIBLE_PAGES, 0);
  const localGroup = visible.signals.find(signal =>
    signal.members.some(member => member.node === '甲页总线'));
  assert.equal(localGroup.bridges.length, 0);
  assert.equal(localGroup.localComponents.length, 1);

  // 把别名改成借道隐藏页：节选上看不到对位端点，只能声明 hidden 桥且不暴露隐藏总线。
  const hiddenDraft = structuredClone(draft);
  hiddenDraft.aliases = [{
    id: 'AL-HIDDEN', left: { page: 'alpha', node: 'BA' }, right: { page: 'gamma', node: 'BG' },
  }];
  const hidden = makeExcerpt(hiddenDraft, VISIBLE_PAGES, 0);
  const raw = JSON.stringify(hidden);
  assert.ok(!raw.includes('BG') && !raw.includes('隐藏总线') && !raw.includes('gamma'));
  const hiddenGroup = hidden.signals.find(signal =>
    signal.members.some(member => member.node === '甲页总线'));
  assert.ok(hiddenGroup.bridges.every(bridge => bridge.type === 'hidden'));
});

test('HTTP exports and reads back an excerpt without exposing hidden pages', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'circuitfolio-excerpt-'));
  const server = app(join(directory, 'draft.json'));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const root = 'http://127.0.0.1:' + server.address().port;
  const post = (path, value) => fetch(root + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  });

  // 默认种子稿是两页练习，直接选两页做节选。
  const response = await post('/api/excerpt', { pages: ['send', 'receive'] });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /circuitfolio-excerpt/);
  const table = await response.json();
  assert.equal(table.format, 'circuitfolio-excerpt/v1');
  assert.ok(!JSON.stringify(table).includes('send'));

  const readback = await (await post('/api/excerpt/readback', table)).json();
  assert.equal(readback.matches, true);

  const bad = await post('/api/excerpt', { pages: ['send'] });
  assert.equal(bad.status, 400);
});
