import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { indexDraft } from '../model/draft.js';

export function createStore(filename, seed) {
  function load() {
    const state = existsSync(filename)
      ? JSON.parse(readFileSync(filename, 'utf8')) : { revision: 0, draft: structuredClone(seed) };
    if (!Number.isSafeInteger(state.revision) || state.revision < 0) throw new Error('保存的修订号无效');
    indexDraft(state.draft);
    return state;
  }

  function save(draft, expectedRevision) {
    const current = load();
    if (current.revision !== expectedRevision) {
      throw Object.assign(new Error('工作稿已被更新，请先重开并核对修改'), { status: 409 });
    }
    indexDraft(draft);
    if (draft.id !== current.draft.id) throw new Error('不能替换工作稿编号');
    const next = { revision: current.revision + 1, draft };
    mkdirSync(dirname(filename), { recursive: true });
    const temporary = filename + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
      renameSync(temporary, filename);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
    return next;
  }

  return { load, save };
}
