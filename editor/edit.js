import { indexDraft } from '../model/draft.js';
import { variantImpact } from '../model/symbols.js';

function pageFor(draft, pageId) {
  const page = draft.pages.find(item => item.id === pageId);
  if (!page) throw new Error('图页不存在');
  return page;
}

function nodeFor(page, nodeId) {
  const node = page.nodes.find(item => item.id === nodeId);
  if (!node) throw new Error('图元不存在');
  return node;
}

export function edit(draft, action) {
  const next = structuredClone(draft);
  switch (action.type) {
    case 'add-page':
      next.pages.push({ id: action.id, title: action.title, nodes: [], wires: [] });
      break;
    case 'add-alias':
      next.aliases.push(structuredClone(action.alias));
      break;
    case 'remove-alias':
      next.aliases = next.aliases.filter(alias => alias.id !== action.id);
      break;
    default:
      editPage(next, pageFor(next, action.page), action);
  }
  indexDraft(next);
  return next;
}

function editPage(draft, page, action) {
  switch (action.type) {
    case 'add-node':
      page.nodes.push(structuredClone(action.node));
      break;
    case 'move-node':
      Object.assign(nodeFor(page, action.id), { x: action.x, y: action.y });
      break;
    case 'rename-node':
      nodeFor(page, action.id).label = action.label;
      break;
    case 'connect':
      page.wires.push(structuredClone(action.wire));
      break;
    case 'remove-wire':
      page.wires = page.wires.filter(wire => wire.id !== action.id);
      break;
    case 'remove-node':
      nodeFor(page, action.id);
      page.nodes = page.nodes.filter(node => node.id !== action.id);
      page.wires = page.wires.filter(wire => wire.a.node !== action.id && wire.b.node !== action.id);
      draft.aliases = draft.aliases.filter(({ left, right }) =>
        ![left, right].some(end => end.page === page.id && end.node === action.id));
      break;
    case 'switch-variant': {
      const node = nodeFor(page, action.id);
      if (node.kind !== 'symbol') throw new Error('只有符号有变体');
      const impact = variantImpact(page, node, action.variant);
      if (impact.detached.length && !action.detach) {
        throw new Error('换版会拆除导线：' + impact.detached.join('、'));
      }
      node.variant = action.variant;
      page.wires = page.wires.filter(wire => !impact.detached.includes(wire.id));
      break;
    }
    default:
      throw new Error('未知编辑操作：' + action.type);
  }
}
