import { indexDraft, keyOf } from '../model/draft.js';
import { terminals } from '../model/symbols.js';
import { compile } from './compile.js';

function partition(keys) {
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

function pinsOf(node) {
  if (node.kind === 'bus') {
    return Array.from({ length: node.width }, (_, index) => String(index));
  }
  if (node.kind === 'symbol') return terminals(node).map(pin => pin.id);
  return ['tap'];
}

function normalizePageIds(draft, selected) {
  const known = new Set(draft.pages.map(page => page.id));
  if (!Array.isArray(selected) || selected.length < 2) {
    throw new Error('节选至少需要选择两个图页');
  }
  if (new Set(selected).size !== selected.length) {
    throw new Error('节选图页重复');
  }
  for (const pageId of selected) {
    if (!known.has(pageId)) throw new Error('节选包含未知图页');
  }
  return selected;
}

// 仅在节选页内部重建的并查集：学生拿到这几页后能亲手接通的关系都在这里，
// 不引用任何未发出页面上的图元。
function localUnion(draft, selected, endpointKeys) {
  const chosen = new Set(selected);
  const { root, join } = partition([...endpointKeys]);
  for (const page of draft.pages) {
    if (!chosen.has(page.id)) continue;
    for (const wire of page.wires) {
      join(keyOf(page.id, wire.a.node, wire.a.pin), keyOf(page.id, wire.b.node, wire.b.pin));
    }
  }
  for (const alias of draft.aliases) {
    // 别名两端的总线都在节选页内时，无论是否跨页，学生都能凭两页上印着的
    // 总线标注把同序位接通——属于“本节选内可接通”，进本地并查集。
    if (!chosen.has(alias.left.page) || !chosen.has(alias.right.page)) continue;
    const left = findNode(draft, alias.left.page, alias.left.node);
    const right = findNode(draft, alias.right.page, alias.right.node);
    if (left.width !== right.width) continue; // 宽度不同的位盒本来就不产生别名边
    for (let bit = 0; bit < left.width; bit += 1) {
      join(keyOf(alias.left.page, left.id, bit), keyOf(alias.right.page, right.id, bit));
    }
  }
  return { root };
}

function findNode(draft, pageId, nodeId) {
  return draft.pages.find(page => page.id === pageId).nodes.find(node => node.id === nodeId);
}

// 对外身份只保留学生在讲义上看得到的信息：页名、图元名、引脚、图元类别、引脚角色。
// 不放页 id、图元 id 等内部编号。
function publicEndpoint(endpoint, pageTitle) {
  return {
    page: pageTitle,
    node: endpoint.label,
    pin: endpoint.pin,
    kind: endpoint.kind,
    role: endpoint.role,
  };
}

function bridgeSide(endpoint, pageTitles) {
  // 桥两端只引用节选内可见端点，且用对外身份而不是内部 key。
  return {
    page: endpoint.pageTitle ?? pageTitles.get(endpoint.page),
    node: endpoint.label,
    pin: endpoint.pin,
  };
}

// 真实组里，把同属节选的端点按“节选内可直接接通”切成若干本地连通块。
function localComponents(members, localRoot) {
  const buckets = new Map();
  for (const member of members) {
    const root = localRoot(member.key);
    const bucket = buckets.get(root) ?? [];
    bucket.push(member);
    buckets.set(root, bucket);
  }
  return [...buckets.values()];
}

// 同名跨页端口是一种独立的外部连接规则：哪怕中间隔着没发的页，
// 学生也能凭端口上印着的同名标注知道它们属于同一信号。
function portBridges(group, present, componentOf, pageTitles) {
  const ports = group.filter(end => end.kind === 'port' && present.has(end.key));
  const bridges = [];
  for (let i = 0; i < ports.length; i += 1) {
    for (let j = i + 1; j < ports.length; j += 1) {
      const left = ports[i];
      const right = ports[j];
      if (left.label === right.label
        && componentOf.get(left.key) !== componentOf.get(right.key)) {
        bridges.push({
          type: 'port', label: left.label,
          components: [componentOf.get(left.key), componentOf.get(right.key)],
          between: [bridgeSide(left, pageTitles), bridgeSide(right, pageTitles)],
        });
      }
    }
  }
  return bridges;
}

// 总线别名只有两端：两端总线都在节选页内时已进本地并查集（见 localUnion），
// 任一端落在节选外时学生看不到对位端点，无法形成可辨认的显式桥，
// 其连通贡献统一由 hiddenBridges 记为“经未发出页面接通”。
// 因此这里没有独立的 bus-alias 显式桥类型。

// 把本地连通块视作图节点，显式桥视作边，再用并查集看这些边能接上多少块；
// 真实组保证整张图连通，仍然缺的连接只能由未发出页面上的路径补齐——
// 只声明事实与数量，不透露隐藏页的名称、编号或位置。
function hiddenBridges(componentCount, explicitBridges) {
  const parents = Array.from({ length: componentCount }, (_, index) => index);
  function root(value) {
    while (value !== parents[value]) {
      parents[value] = parents[parents[value]];
      value = parents[value];
    }
    return value;
  }
  let linkedComponents = componentCount;
  const seen = new Set();
  for (const bridge of explicitBridges) {
    const edge = bridge.components.slice().sort().join('/');
    if (seen.has(edge)) continue;
    seen.add(edge);
    const a = root(bridge.components[0]);
    const b = root(bridge.components[1]);
    if (a !== b) {
      parents[b] = a;
      linkedComponents -= 1;
    }
  }
  const hiddenCount = linkedComponents - 1;
  return Array.from({ length: Math.max(0, hiddenCount) }, () => ({ type: 'hidden', between: [] }));
}

export function makeExcerpt(draft, selectedIds, revision = 0) {
  indexDraft(draft);
  const selected = normalizePageIds(draft, selectedIds);
  const { groups } = compile(draft);
  const pageTitles = new Map(draft.pages.map(page => [page.id, page.title]));
  const chosen = new Set(selected);

  // 对外身份是“页名 + 图元名 + 引脚”，不含内部编号。
  // 若节选页里出现同名图元（或重名图页），对外身份会有歧义，必须明确拒绝，
  // 而不是悄悄把两个不同端点写成同一身份。
  const exportedTitles = selected.map(pageId => pageTitles.get(pageId));
  if (new Set(exportedTitles).size !== exportedTitles.length) {
    throw new Error('节选连接表：节选图页存在重名，请先区分图页名称');
  }
  const publicIdentities = new Set();
  const visibleKeys = new Set();
  for (const page of draft.pages) {
    if (!chosen.has(page.id)) continue;
    for (const node of page.nodes) {
      for (const pin of pinsOf(node)) {
        visibleKeys.add(keyOf(page.id, node.id, pin));
        const identity = [pageTitles.get(page.id), node.label, pin].join('');
        if (publicIdentities.has(identity)) {
          throw new Error('节选连接表：图元身份在节选内重名：' + node.label + '/' + pin);
        }
        publicIdentities.add(identity);
      }
    }
  }
  const { root: localRoot } = localUnion(draft, selected, visibleKeys);

  const rows = [];
  for (const group of groups) {
    const members = group
      .filter(endpoint => chosen.has(endpoint.page))
      .map(endpoint => ({ ...endpoint, pageTitle: pageTitles.get(endpoint.page) }));
    if (!members.length) continue; // 整组都在隐藏页，学生端看不到就不导出
    const present = new Set(members.map(end => end.key));
    const componentOf = new Map();
    const components = localComponents(members, localRoot);
    components.forEach((component, index) => {
      component.forEach(endpoint => componentOf.set(endpoint.key, index));
    });

    const explicit = portBridges(group, present, componentOf, pageTitles);
    const bridges = [
      ...explicit.map(({ components: _components, ...bridge }) => bridge),
      ...hiddenBridges(components.length, explicit),
    ];

    rows.push({
      components: components.map(component =>
        [...component].sort((a, b) => a.key.localeCompare(b.key, 'en'))
          .map(endpoint => publicEndpoint(endpoint, endpoint.pageTitle))),
      bridges,
    });
  }

  // 稳定排序：按组内第一个对外端点的页/图元/引脚，保证导出可逐字节复现。
  rows.sort((a, b) => {
    const firstA = a.components[0][0];
    const firstB = b.components[0][0];
    return [firstA.page, firstA.node, firstA.pin].join('')
      .localeCompare([firstB.page, firstB.node, firstB.pin].join(''), 'zh');
  });

  const signals = rows.map((row, index) => ({
    id: 'G' + String(index + 1).padStart(2, '0'),
    members: row.components.flat(),
    localComponents: row.components,
    bridges: row.bridges,
    connectedWithinExcerpt: row.bridges.length === 0,
  }));

  return {
    format: 'circuitfolio-excerpt/v1',
    document: { id: draft.id, title: draft.title, revision },
    pages: selected.map(pageId => ({ title: pageTitles.get(pageId) })),
    signals,
  };
}
