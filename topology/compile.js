import { indexDraft, keyOf, nodeKey } from '../model/draft.js';

function partitions(keys) {
  const parents = new Map(keys.map(key => [key, key]));
  const size = new Map(keys.map(key => [key, 1]));
  function root(key) {
    while (key !== parents.get(key)) {
      parents.set(key, parents.get(parents.get(key)));
      key = parents.get(key);
    }
    return key;
  }
  function join(left, right) {
    let a = root(left);
    let b = root(right);
    if (a === b) return;
    if (size.get(a) < size.get(b)) [a, b] = [b, a];
    parents.set(b, a);
    size.set(a, size.get(a) + size.get(b));
  }
  return { root, join };
}

export function compile(draft) {
  const { endpoints, nodes } = indexDraft(draft);
  const { root, join } = partitions([...endpoints.keys()]);
  const portGroups = new Map();
  const aliasMismatches = [];
  for (const page of draft.pages) {
    for (const wire of page.wires) {
      join(keyOf(page.id, wire.a.node, wire.a.pin), keyOf(page.id, wire.b.node, wire.b.pin));
    }
  }
  for (const end of endpoints.values()) {
    if (end.kind !== 'port') continue;
    const group = portGroups.get(end.label) ?? [];
    if (group.length) join(group[0], end.key);
    group.push(end.key);
    portGroups.set(end.label, group);
  }
  for (const { id, left, right } of draft.aliases) {
    const a = nodes.get(nodeKey(left.page, left.node));
    const b = nodes.get(nodeKey(right.page, right.node));
    if (a.width !== b.width) {
      aliasMismatches.push({ id, left, right, widths: [a.width, b.width] });
      continue;
    }
    for (let bit = 0; bit < a.width; bit += 1) {
      join(keyOf(left.page, a.id, bit), keyOf(right.page, b.id, bit));
    }
  }
  const groups = new Map();
  for (const key of [...endpoints.keys()].sort()) {
    const id = root(key);
    const group = groups.get(id) ?? [];
    group.push(endpoints.get(key));
    groups.set(id, group);
  }
  return { groups: [...groups.values()], portGroups, aliasMismatches };
}
