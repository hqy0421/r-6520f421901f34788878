export const SIGNAL_VALUES = ["静默", "短音", "长音", "双色"];
export const COMBINED_STATES = ["未指定", "冲突"];
export const MAX_STEPS = 16;
export const MAX_WATCH = 22;
export const MAX_SOURCES = 30;

export function caption(value, heading, limit, optional = false) {
  if (typeof value !== "string") throw new Error(heading + "需要填写文字");
  const label = value.trim();
  if ((!optional && !label) || [...label].length > limit) throw new Error(heading + "最长 " + limit + " 字");
  if ([...label].some(ch => ch.charCodeAt(0) < 32 && ch !== "\n" && ch !== "\t")) {
    throw new Error(heading + "有不可用字符");
  }
  return label;
}

function array(value, label, max, min = 0) {
  if (!Array.isArray(value) || value.length > max || value.length < min) {
    throw new Error(headingText(label, min, max));
  }
  return value;
}

function headingText(label, min, max) {
  return label + "需为 " + min + " 到 " + max + " 条";
}

function knownReferences(items, options, label) {
  const pool = new Set();
  return items.map(key => {
    if (!options.has(key) || pool.has(key)) throw new Error(label + "有重复项或未知端点");
    pool.add(key);
    return key;
  });
}

function itemMap(input, endpointKeys, catalog, available, tag) {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error(tag + "需要记录端点对应的取值");
  }
  const keys = Object.keys(input);
  if (keys.length > endpointKeys.size) throw new Error(tag + "包含未选择的端点");
  const result = {};
  for (const key of keys) {
    if (!endpointKeys.has(key) || !catalog.has(key) || !available.includes(input[key])) {
      throw new Error(tag + "填写了无效端点或取值");
    }
    result[key] = input[key];
  }
  return result;
}

export function lessonShape(value, layout) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("请选择教学练习内容");
  const title = caption(value.title, "练习名称", 58);
  const aim = caption(value.aim ?? "", "练习说明", 380, true);
  const sources = knownReferences(array(value.sources, "来源端点", MAX_SOURCES, 1), layout.sources, "来源");
  const watched = knownReferences(array(value.watched, "观察端点", MAX_WATCH, 1), layout.observers, "观察");
  const enabled = new Set(sources);
  const considered = new Set(watched);
  const steps = array(value.steps, "讲解步骤", MAX_STEPS, 1).map((record, index) => {
    if (!record || typeof record !== "object") throw new Error("讲解步骤未填写");
    const label = caption(record.label, "步骤名称", 50);
    const note = caption(record.note ?? "", "步骤提示", 240, true);
    const assignments = itemMap(record.assignments, enabled, layout.sources, SIGNAL_VALUES, "教员发出的信号");
    const expected = itemMap(record.expected, considered, layout.observers,
                             [...SIGNAL_VALUES, ...COMBINED_STATES], "预计观察");
    return {number: index + 1, label, note, assignments, expected};
  });
  return {title, aim, sources, watched, steps};
}

