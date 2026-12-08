export const symbols = {
  source: {
    plain: { label: '单路标记', pins: [{ id: 'out', role: 'source', dx: 46, dy: 0 }] },
    paired: {
      label: '双路标记',
      pins: [
        { id: 'out', role: 'source', dx: 46, dy: -11 },
        { id: 'ref', role: 'reference', dx: 46, dy: 11 },
      ],
    },
  },
  observer: {
    plain: { label: '读点', pins: [{ id: 'in', role: 'observer', dx: -46, dy: 0 }] },
    paired: {
      label: '带参照读点',
      pins: [
        { id: 'in', role: 'observer', dx: -46, dy: -11 },
        { id: 'ref', role: 'reference', dx: -46, dy: 11 },
      ],
    },
  },
  marker: {
    plain: {
      label: '双侧标记',
      pins: [
        { id: 'a', role: 'neutral', dx: -46, dy: 0 },
        { id: 'b', role: 'neutral', dx: 46, dy: 0 },
      ],
    },
    compact: { label: '单侧标记', pins: [{ id: 'a', role: 'neutral', dx: -46, dy: 0 }] },
  },
};

export function variant(family, key) {
  if (!Object.hasOwn(symbols, family) || !Object.hasOwn(symbols[family], key)) return undefined;
  return symbols[family][key];
}

export function terminals(node) {
  if (node.kind === 'symbol') return variant(node.family, node.variant).pins;
  if (node.kind === 'bus') {
    return Array.from({ length: node.width }, (_, index) => ({
      id: String(index), role: 'bit', dx: 21, dy: (index - (node.width - 1) / 2) * 14,
    }));
  }
  return [{ id: 'tap', role: node.kind, dx: 0, dy: 0 }];
}

export function variantImpact(page, node, target) {
  const current = terminals(node);
  const next = variant(node.family, target)?.pins;
  if (!next) throw new Error('符号变体不存在');
  const removed = current.filter(pin => !next.some(candidate => candidate.id === pin.id));
  const added = next.filter(pin => !current.some(candidate => candidate.id === pin.id));
  const retained = current.filter(pin => !removed.includes(pin));
  const detached = page.wires.filter(wire => [wire.a, wire.b].some(end =>
    end.node === node.id && removed.some(pin => end.pin === pin.id)));
  return {
    added: added.map(pin => pin.id),
    removed: removed.map(pin => pin.id),
    retained: retained.map(pin => pin.id),
    detached: detached.map(wire => wire.id),
  };
}
