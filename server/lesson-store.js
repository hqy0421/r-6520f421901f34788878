import {existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync} from "node:fs";
import {dirname} from "node:path";
import {randomUUID} from "node:crypto";

import {lessonShape} from "../model/lesson.js";
import {describeEndpoints, lessonTopology, preview} from "../topology/teaching.js";
import {summaryOf} from "../review/lesson-summary.js";
import {rehearseAgain} from "../topology/rehearse-again.js";

const SCHEMA = "circuitfolio-classes/1";
const LIMIT = 16;
const FILENAME_LIMIT = 12 * 1024 * 1024;

function checkID(key) {
  return typeof key === "string" && /^[a-f\d]{32}$/.test(key);
}

function initially() {
  return {schema: SCHEMA, revision: 0, lessons: []};
}

function conflict(message) {
  return Object.assign(new Error(message), {status: 409});
}

function validateFile(state) {
  if (state?.schema !== SCHEMA || !Number.isSafeInteger(state.revision) || state.revision < 0 ||
      !Array.isArray(state.lessons) || state.lessons.length > LIMIT) throw new Error("课堂练习文件无效");
  const unique = new Set();
  for (const lesson of state.lessons) {
    if (!checkID(lesson?.id) || unique.has(lesson.id) || typeof lesson.recorded !== "string" ||
        !Number.isSafeInteger(lesson.baseRevision) || lesson.baseRevision < 0 || !lesson.draft?.pages?.length) {
      throw new Error("课堂练习编号或底稿无效");
    }
    unique.add(lesson.id);
  }
  return state;
}

function readFile(filename) {
  return existsSync(filename) ? validateFile(JSON.parse(readFileSync(filename, "utf8"))) : initially();
}

function snapshot(filename, state) {
  const payload = JSON.stringify(validateFile(state));
  if (Buffer.byteLength(payload) > FILENAME_LIMIT) throw new Error("课堂练习文件达到容量上限");
  mkdirSync(dirname(filename), {recursive: true});
  const target = filename + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(target, payload, {flag: "wx"});
    renameSync(target, filename);
  } finally {
    if (existsSync(target)) unlinkSync(target);
  }
}

function mainRow(row, current) {
  return {id: row.id, recorded: row.recorded, title: row.plan.title, steps: row.plan.steps.length,
          baseRevision: row.baseRevision, current: row.baseRevision === current};
}

export function describeDraft(store) {
  const {revision, draft} = store.load();
  const topology = lessonTopology(draft);
  return {revision, title: draft.title, ...describeEndpoints(topology)};
}

function compiled(record) {
  const topology = lessonTopology(record.draft);
  const plan = lessonShape(record.plan, topology);
  const steps = preview(topology, plan);
  return {...record, plan, steps, summary: summaryOf(steps), endpoints: describeEndpoints(topology)};
}

export function createLessonStore(filename, store, now = () => new Date()) {
  const archive = filename + ".lessons";
  return {
    draft() {
      return describeDraft(store);
    },

    list() {
      const state = readFile(archive);
      const current = store.load().revision;
      return {revision: state.revision, current, lessons: state.lessons.map(item => mainRow(item, current))};
    },

    inspect(input) {
      const current = store.load();
      if (input?.baseRevision !== current.revision) throw conflict("图稿变了，请先重新读取端点");
      const topology = lessonTopology(current.draft);
      const plan = lessonShape(input.plan, topology);
      const steps = preview(topology, plan);
      return {
        baseRevision: current.revision, plan, steps, draft: current.draft,
        endpoints: describeEndpoints(topology), summary: summaryOf(steps),
      };
    },

    record(input) {
      const {baseRevision, draft, plan} = this.inspect(input);
      const archiveState = readFile(archive);
      if (input?.archiveRevision !== archiveState.revision) throw conflict("练习清单变了，请先刷新");
      if (archiveState.lessons.length >= LIMIT) throw new Error("当前档案最多收录 " + LIMIT + " 份练习");
      const record = {id: randomUUID().replaceAll("-", ""), recorded: now().toISOString(),
                      baseRevision, draft, plan};
      archiveState.lessons.unshift(record);
      archiveState.revision += 1;
      snapshot(archive, archiveState);
      return compiled(record);
    },

    recheck(id, expected) {
      const existing = this.get(id);
      const current = store.load();
      if (expected !== null && String(current.revision) !== expected) {
        throw conflict("图稿已更新，请重新试走后再下载");
      }
      return rehearseAgain(existing, current);
    },

    get(id) {
      const state = readFile(archive);
      const original = checkID(id) && state.lessons.find(row => row.id === id);
      if (!original) throw Object.assign(new Error("找不到这份课堂练习"), {status: 404});
      return compiled(original);
    },
  };
}

