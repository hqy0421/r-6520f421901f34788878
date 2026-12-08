import { keyOf } from '../model/draft.js';
import { report } from '../review/report.js';

const format = 'circuitfolio-connections/v1';

export function makeTable(draft, revision) {
  const { signals, issues } = report(draft);
  return {
    format, document: { id: draft.id, title: draft.title, revision },
    pages: draft.pages.map(({ id, title }) => ({ id, title })),
    signals, issues,
  };
}

function expect(condition, message) {
  if (!condition) throw new Error('连接表：' + message);
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function unique(items) {
  return new Set(items).size === items.length;
}

export function readTable(table) {
  expect(table?.format === format && text(table.document?.id) && text(table.document?.title)
    && Number.isSafeInteger(table.document.revision) && table.document.revision >= 0
    && Array.isArray(table.pages) && Array.isArray(table.signals) && Array.isArray(table.issues), '格式或版本无效');
  expect(table.pages.length > 0 && table.pages.every(page => text(page?.id) && text(page.title)),
    '缺少图页编号或标题');
  const pages = new Set(table.pages.map(page => page.id));
  expect(pages.size === table.pages.length, '图页编号重复');
  const assigned = new Set();
  const signalIds = new Set();
  for (const signal of table.signals) {
    expect(text(signal?.id) && !signalIds.has(signal.id) && text(signal.label)
      && Array.isArray(signal.labels) && signal.labels.every(text) && unique(signal.labels)
      && Array.isArray(signal.members) && signal.members.length > 0
      && Array.isArray(signal.pages) && unique(signal.pages), '信号结构或编号无效');
    signalIds.add(signal.id);
    const referenced = new Set();
    const members = [];
    for (const member of signal.members) {
      expect(member && pages.has(member.page) && text(member.node) && text(member.pin) && text(member.label)
        && text(member.kind) && text(member.role) && member.key === keyOf(member.page, member.node, member.pin)
        && !assigned.has(member.key), '端点未知、编号无效或重复');
      referenced.add(member.page);
      assigned.add(member.key);
      members.push(member.key);
    }
    expect(signal.id === [...members].sort()[0] && signal.pages.length === referenced.size
      && signal.pages.every(page => referenced.has(page)), '信号锚点或图页索引不匹配');
  }
  for (const issue of table.issues) {
    expect(text(issue?.code) && text(issue.subject) && text(issue.message)
      && Array.isArray(issue.members) && issue.members.length > 0
      && issue.members.every(key => assigned.has(key)), '问题记录引用了不存在的端点');
  }
  return table;
}

function signalSignature(signal) {
  return JSON.stringify(signal.members.map(({ key }) => key).sort());
}

function presentation(signal) {
  return JSON.stringify([
    signal.label, [...signal.labels].sort(),
    signal.members.map(({ key, label, kind, role }) => [key, label, kind, role]).sort(),
  ]);
}

function issueSignature(issue) {
  return JSON.stringify([issue.code, issue.subject, issue.message, [...issue.members].sort()]);
}

export function compareTables(imported, current) {
  const previous = readTable(imported);
  expect(previous.document.id === current.document.id, '图稿编号与当前工作稿不同');
  const before = new Map(previous.signals.map(signal => [signalSignature(signal), signal]));
  const after = new Map(current.signals.map(signal => [signalSignature(signal), signal]));
  const removed = [...before].filter(([key]) => !after.has(key)).map(([, signal]) => signal);
  const added = [...after].filter(([key]) => !before.has(key)).map(([, signal]) => signal);
  const changed = [...after].filter(([key, signal]) =>
    before.has(key) && presentation(signal) !== presentation(before.get(key)))
    .map(([key, signal]) => ({ before: before.get(key), after: signal }));
  const oldIssues = new Set(previous.issues.map(issueSignature));
  const newIssues = new Set(current.issues.map(issueSignature));
  const issuesAdded = current.issues.filter(issue => !oldIssues.has(issueSignature(issue)));
  const issuesRemoved = previous.issues.filter(issue => !newIssues.has(issueSignature(issue)));
  return {
    importedRevision: previous.document.revision, currentRevision: current.document.revision,
    matches: [removed, added, changed, issuesAdded, issuesRemoved].every(list => list.length === 0),
    removed, added, changed, issuesAdded, issuesRemoved,
  };
}
