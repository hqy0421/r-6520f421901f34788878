import {compile} from "./compile.js";

export function lessonTopology(draft) {
  const native = compile(draft);
  const byEndpoint = new Map();
  const sources = new Map();
  const observers = new Map();
  const rows = native.groups.map(group => {
    const signal = {
      key: group[0].key,
      label: labelOf(group),
      pages: [...new Set(group.map(item => item.page))],
      members: group,
    };
    for (const endpoint of group) {
      byEndpoint.set(endpoint.key, signal);
      if (endpoint.role === "source") sources.set(endpoint.key, endpoint);
      if (endpoint.role === "observer") observers.set(endpoint.key, endpoint);
    }
    return signal;
  });
  return {draft, rows, byEndpoint, sources, observers};
}

function labelOf(members) {
  const names = [...new Set(members.filter(item => item.kind === "tag" || item.kind === "port")
    .map(item => item.label))].sort();
  return names[0] ?? "未命名信号";
}

function determine(values) {
  if (!values.length) return "未指定";
  const unique = new Set(values.map(item => item.value));
  if (unique.size > 1) return "冲突";
  return values[0].value;
}

function valuesByGroup(topology, assignments) {
  const by = new Map();
  for (const [key, value] of Object.entries(assignments)) {
    const group = topology.byEndpoint.get(key);
    const record = by.get(group.key) ?? [];
    record.push({endpoint: topology.sources.get(key), value});
    by.set(group.key, record);
  }
  return by;
}

function observed(topology, endpoint, values, expected) {
  const group = topology.byEndpoint.get(endpoint.key);
  const contributors = values.get(group.key) ?? [];
  const value = determine(contributors);
  const required = expected[endpoint.key] ?? null;
  return {
    endpoint, group: group.key, label: group.label, value, required, contributors,
    result: required === null ? "observe" : value === required ? "match" : "difference",
  };
}

export function describeEndpoints(topology) {
  const pages = Object.fromEntries(topology.draft.pages.map(page => [page.id, page.title]));
  function withGroup(endpoint) {
    const signal = topology.byEndpoint.get(endpoint.key);
    return {...endpoint, pageTitle: pages[endpoint.page], signal: signal.label, group: signal.key};
  }
  const compare = (a, b) => a.pageTitle.localeCompare(b.pageTitle, "zh") || a.key.localeCompare(b.key, "en");
  return {
    pages,
    sources: Array.from(topology.sources.values(), withGroup).sort(compare),
    observers: Array.from(topology.observers.values(), withGroup).sort(compare),
  };
}

export function preview(topology, plan) {
  const actions = plan.steps.map(step => {
    const values = valuesByGroup(topology, step.assignments);
    const readings = plan.watched.map(point => observed(topology, topology.observers.get(point), values, step.expected));
    return {number: step.number, label: step.label, note: step.note, readings};
  });
  return actions;
}

