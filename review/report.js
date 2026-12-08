import { keyOf } from '../model/draft.js';
import { compile } from '../topology/compile.js';

function diagnostic(code, subject, members, message) {
  return { code, subject, members, message };
}

export function report(draft) {
  const { groups, portGroups, aliasMismatches } = compile(draft);
  const issues = [];
  const signals = groups.map(members => {
    const anchor = members[0].key;
    const keys = members.map(end => end.key);
    const tags = [...new Set(members.filter(end => end.kind === 'tag' || end.kind === 'port')
      .map(end => end.label))].sort();
    if (tags.length > 1) {
      issues.push(diagnostic('LABEL_CONFLICT', anchor, keys, '同一信号有多个名称：' + tags.join('、')));
    }
    if (members.length === 1 && members[0].kind === 'symbol') {
      issues.push(diagnostic('DANGLING_PIN', anchor, keys, '悬空引脚：' + members[0].label + '/' + members[0].pin));
    }
    return {
      id: anchor,
      label: tags[0] ?? '未命名',
      labels: tags,
      pages: [...new Set(members.map(end => end.page))],
      members,
    };
  });
  for (const [label, keys] of portGroups) {
    if (keys.length === 1) {
      issues.push(diagnostic('UNPAIRED_PORT', keys[0], keys, '没有同名端口：' + label));
    }
  }
  for (const { id, left, right, widths } of aliasMismatches) {
    issues.push(diagnostic('BUS_WIDTH', id, [keyOf(left.page, left.node, 0), keyOf(right.page, right.node, 0)],
      '总线别名宽度不同：' + widths.join(' ↔ ')));
  }
  issues.sort((a, b) => (a.code + '/' + a.subject).localeCompare(b.code + '/' + b.subject, 'en'));
  return { signals, issues };
}
