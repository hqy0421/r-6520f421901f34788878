import { makeExcerpt } from '../topology/excerpt.js';

const format = 'circuitfolio-excerpt/v1';
const kinds = new Set(['symbol', 'junction', 'port', 'tag', 'bus']);
// bus-alias 作为格式保留类型被接受（前向兼容）；当前生成器只会产出 port 与 hidden，
// 因为两端可见的总线别名已并入本地连通块，一端在外则归为 hidden。
const bridgeTypes = new Set(['port', 'bus-alias', 'hidden']);

function fail(message) {
  throw new Error('节选连接表：' + message);
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function unique(items) {
  return new Set(items).size === items.length;
}

function sideKey(side) {
  return [side.page, side.node, side.pin].join('');
}

function endpointKey(endpoint) {
  return [endpoint.page, endpoint.node, endpoint.pin].join('');
}

// 对外表是不可信数据：严格校验，且确认它没有夹带内部编号或未发出页面的信息。
export function readExcerpt(table, { allowedPages = null } = {}) {
  if (!table || table.format !== format) fail('格式或版本无效');
  const doc = table.document;
  if (!text(doc?.id) || !text(doc?.title)
    || !Number.isSafeInteger(doc.revision) || doc.revision < 0) {
    fail('文档信息无效');
  }
  if (!Array.isArray(table.pages) || table.pages.length < 2) fail('节选至少需要两个图页');
  const pageTitles = [];
  for (const page of table.pages) {
    if (!text(page?.title)) fail('缺少图页名称');
    pageTitles.push(page.title);
  }
  if (!unique(pageTitles)) fail('图页名称重复');
  if (allowedPages && !pageTitles.every(title => allowedPages.includes(title))) {
    fail('出现了本次节选之外的图页');
  }
  if (!Array.isArray(table.signals)) fail('信号列表无效');

  const groupIds = new Set();
  const endpointSeen = new Set();
  for (const signal of table.signals) {
    if (!text(signal?.id) || groupIds.has(signal.id)) fail('信号编号无效或重复');
    groupIds.add(signal.id);
    if (typeof signal.connectedWithinExcerpt !== 'boolean') fail('连接性质标记无效');
    if (!Array.isArray(signal.members) || signal.members.length === 0
      || !Array.isArray(signal.localComponents) || signal.localComponents.length === 0
      || !Array.isArray(signal.bridges)) {
      fail('信号结构无效');
    }
    const flattened = signal.localComponents.flat();
    if (flattened.length !== signal.members.length) fail('成员与本地连通块不一致');
    for (const endpoint of signal.members) {
      if (!endpoint || !pageTitles.includes(endpoint.page) || !text(endpoint.node)
        || !text(endpoint.pin) || !kinds.has(endpoint.kind) || !text(endpoint.role)) {
        fail('端点身份无效或引用了未发出的图页');
      }
      const key = endpointKey(endpoint);
      if (endpointSeen.has(key)) fail('端点被重复归入多个信号：' + key);
      endpointSeen.add(key);
    }
    if (!unique(flattened.map(endpointKey))) fail('连通块内端点重复');
    const localCount = signal.localComponents.length;
    if (signal.connectedWithinExcerpt !== (signal.bridges.length === 0 && localCount === 1)) {
      fail('连接性质标记与桥记录矛盾');
    }
    const memberIndex = new Set(signal.members.map(endpointKey));
    for (const bridge of signal.bridges) {
      if (!bridge || !bridgeTypes.has(bridge.type)) fail('外部桥类型无效');
      if (!Array.isArray(bridge.between)) fail('外部桥结构无效');
      if (bridge.type === 'hidden') {
        if (bridge.between.length !== 0) fail('隐藏路径桥不得携带内部位置');
        continue;
      }
      if (bridge.between.length !== 2
        || !bridge.between.every(side => text(side?.page) && text(side.node) && text(side.pin)
          && pageTitles.includes(side.page) && memberIndex.has(sideKey(side)))) {
        fail('外部桥引用了不在本信号内的端点');
      }
      if (bridge.type === 'port' && !text(bridge.label)) fail('同名端口桥缺少端口名称');
      if (bridge.type === 'bus-alias'
        && (!Number.isSafeInteger(bridge.bit) || bridge.bit < 0
          || !Number.isSafeInteger(bridge.width) || bridge.width < 1)) {
        fail('总线别名桥的位序无效');
      }
    }
  }
  return table;
}

function memberKeys(signal) {
  return new Set(signal.members.map(endpointKey));
}

function bridgeSignature(bridge) {
  return JSON.stringify([
    bridge.type,
    bridge.type === 'port' ? bridge.label : null,
    bridge.type === 'bus-alias' ? [bridge.bit, bridge.width] : null,
    bridge.between.map(sideKey).sort(),
  ]);
}

function structureSignature(signal) {
  return JSON.stringify({
    components: signal.localComponents
      .map(component => component.map(endpointKey).sort())
      .sort((a, b) => a[0].localeCompare(b[0], 'en')),
    bridges: signal.bridges.map(bridgeSignature).sort(),
  });
}

function anchorOf(signal) {
  // 排序后取第一个成员身份作为组锚点：同组无论怎样重排都得到同一锚点，
  // 且锚点完全由学生可见的页名/图元名/引脚构成，不含内部编号。
  return [...memberKeys(signal)].sort()[0];
}

function countEvents(events) {
  const naming = {
    'visible-detour': 'visibleDetour',
    'external-bridge-break': 'externalBridgeBreak',
    'external-bridge-added': 'externalBridgeAdded',
    'member-changed': 'memberChanged',
  };
  const tally = Object.fromEntries(Object.values(naming).map(name => [name, 0]));
  for (const event of events) tally[naming[event.kind]] += 1;
  return tally;
}

// 用当前已保存稿、按旧表自己声明的页名重新生成一份节选表，再做对照。
// 匹配锚点是成员的对外身份（页名/图元名/引脚），不依赖任何内部编号，
// 因此未发出页面改名、内部 id 重排都不会制造伪差异。
export function compareExcerpt(imported, currentDraft, currentRevision) {
  const oldTable = readExcerpt(imported);
  const titleToPage = new Map(currentDraft.pages.map(page => [page.title, page.id]));
  const selectedIds = oldTable.pages.map(page => {
    const id = titleToPage.get(page.title);
    if (!id) fail('当前图稿找不到节选页：' + page.title);
    return id;
  });
  const fresh = makeExcerpt(currentDraft, selectedIds, currentRevision);
  readExcerpt(fresh, { allowedPages: oldTable.pages.map(page => page.title) });

  // 端点对外身份 → 当前组，用来判断旧组的成员如今散落到了哪些组。
  const ownerNow = new Map();
  for (const signal of fresh.signals) {
    for (const endpoint of signal.members) ownerNow.set(endpointKey(endpoint), signal);
  }

  const added = [];
  const removed = [];
  const changed = [];
  const consumedCurrent = new Set();

  for (const oldSignal of oldTable.signals) {
    const oldMembers = memberKeys(oldSignal);
    const destinations = new Set();
    const missing = [];
    for (const key of oldMembers) {
      const owner = ownerNow.get(key);
      if (owner) destinations.add(owner.id);
      else missing.push(key);
    }

    if (destinations.size === 0) {
      removed.push({ id: oldSignal.id, kind: 'member-changed', detail: '整组端点在当前稿中消失' });
      continue;
    }
    if (destinations.size > 1 || missing.length > 0) {
      // 同一真实组被拆成多组，或部分端点消失：维持原信号的连接（往往借道外部）断了。
      changed.push({
        id: oldSignal.id,
        anchor: anchorOf(oldSignal),
        before: summarize(oldSignal),
        after: null,
        reasons: [{
          kind: 'external-bridge-break',
          detail: missing.length
            ? '原信号有端点消失，其余成员拆分为 ' + destinations.size + ' 组'
            : '原信号拆分为 ' + destinations.size + ' 组，外部连接已断开',
        }],
      });
      for (const id of destinations) consumedCurrent.add(id);
      continue;
    }

    const [destinationId] = destinations;
    const current = fresh.signals.find(signal => signal.id === destinationId);
    consumedCurrent.add(current.id);
    if (structureSignature(oldSignal) === structureSignature(current)) continue;

    const currentMembers = memberKeys(current);
    const sameMembers = currentMembers.size === oldMembers.size
      && [...oldMembers].every(key => currentMembers.has(key));
    changed.push({
      id: current.id,
      anchor: anchorOf(oldSignal),
      before: summarize(oldSignal),
      after: summarize(current),
      reasons: classifyChange(oldSignal, current, oldMembers, currentMembers, sameMembers),
    });
  }

  for (const signal of fresh.signals) {
    if (!consumedCurrent.has(signal.id)) {
      added.push({
        id: signal.id,
        kind: signal.connectedWithinExcerpt ? 'visible-detour' : 'external-bridge-added',
        detail: signal.connectedWithinExcerpt
          ? '节选内新接通形成了新的信号组'
          : '新的外部桥把若干端点接成了新信号组',
      });
    }
  }

  const events = [
    ...changed.flatMap(change => change.reasons),
    ...removed, ...added,
  ];
  return {
    format,
    importedRevision: oldTable.document.revision,
    currentRevision,
    // 未发出页面的改名不会出现在任何差异里：对外表从未携带隐藏页名称或编号。
    matches: added.length === 0 && removed.length === 0 && changed.length === 0,
    added, removed, changed,
    changes: countEvents(events),
  };
}

function summarize(signal) {
  return {
    id: signal.id,
    connectedWithinExcerpt: signal.connectedWithinExcerpt,
    componentCount: signal.localComponents.length,
    bridgeTypes: signal.bridges.map(bridge => bridge.type),
    members: signal.members.map(endpointKey).sort(),
  };
}

function classifyChange(before, after, oldMembers, currentMembers, sameMembers) {
  const beforeLocal = before.localComponents.length;
  const afterLocal = after.localComponents.length;
  if (!sameMembers) {
    const grew = currentMembers.size > oldMembers.size
      && [...oldMembers].every(key => currentMembers.has(key));
    const shrank = oldMembers.size > currentMembers.size
      && [...currentMembers].every(key => oldMembers.has(key));
    if (grew) {
      // 旧成员一个没少、又并入了新端点：另一个组通过新接线并了进来，属可见绕路增加。
      return [{ kind: 'visible-detour', detail: '节选内新增可见接线，并入了 '
        + (currentMembers.size - oldMembers.size) + ' 个端点，本地连通块由 '
        + beforeLocal + ' 个变为 ' + afterLocal + ' 个' }];
    }
    if (shrank) {
      // 组变小且现存成员都是旧成员：有端点被拆出本信号，原连接关系被破坏。
      return [{ kind: 'external-bridge-break', detail: '原信号有端点拆出，可见端点由 '
        + oldMembers.size + ' 个变为 ' + currentMembers.size + ' 个' }];
    }
    // 既增又减或新旧不重叠：组成发生了无法用单一接线解释的变化。
    return [{ kind: 'member-changed', detail: '可见端点组成发生变化（新增或移除了图元/引脚）' }];
  }
  if (afterLocal < beforeLocal) {
    // 成员没变、真实组还是同一个，但节选页内新增了可见导线/别名把本地块接通。
    return [{ kind: 'visible-detour', detail: '节选内新增可见接线，本地连通块由 '
      + beforeLocal + ' 个合并为 ' + afterLocal + ' 个' }];
  }
  if (afterLocal > beforeLocal) {
    // 节选页内的接线被拆，如今要靠外部连接才能保持同一信号。
    return [{ kind: 'external-bridge-break', detail: '节选内可见接线被拆除，本地连通块由 '
      + beforeLocal + ' 个拆为 ' + afterLocal + ' 个' }];
  }
  const beforeHasHidden = before.bridges.some(bridge => bridge.type === 'hidden');
  const afterHasHidden = after.bridges.some(bridge => bridge.type === 'hidden');
  if (!beforeHasHidden && afterHasHidden) {
    return [{ kind: 'external-bridge-break', detail: '原先可辨认的外部桥断开，改由未发出页面接通' }];
  }
  if (beforeHasHidden && !afterHasHidden) {
    return [{ kind: 'external-bridge-added', detail: '出现了可在节选内辨认的外部桥，不再只靠未发出页面' }];
  }
  return [{ kind: 'visible-detour', detail: '外部桥的可见连接标注有调整（如同名端口换名）' }];
}
