import {describeEndpoints, lessonTopology, preview} from "./teaching.js";

function missingKeys(keys, available, byEndpoint, role) {
  return keys.flatMap(key => {
    if (available.has(key)) return [];
    const current = byEndpoint.get(key)?.members.find(member => member.key === key);
    return [{
      key, intended: role, actual: current?.role ?? null,
      reason: current ? "role_changed" : "endpoint_missing",
    }];
  });
}

function acceptedMap(items, available) {
  return Object.fromEntries(Object.entries(items).filter(([key]) => available.has(key)));
}

function stripMissing(plan, topology) {
  const {sources, observers} = topology;
  return {
    ...plan, sources: plan.sources.filter(key => sources.has(key)),
    watched: plan.watched.filter(key => observers.has(key)),
    steps: plan.steps.map(step => ({
      ...step, assignments: acceptedMap(step.assignments, sources), expected: acceptedMap(step.expected, observers),
    })),
  };
}

function identity(reading) {
  if (!reading) return "";
  return JSON.stringify(reading.contributors.map(row => [row.endpoint.key, row.value]).sort());
}

function originLabels(reading) {
  return (reading?.contributors ?? []).map(row => ({
    key: row.endpoint.key, value: row.value,
  }));
}

function groupKeys(reading, byEndpoint) {
  if (!reading) return [];
  const group = byEndpoint.get(reading.endpoint.key);
  return group.members.map(end => end.key).sort();
}

function includesSame(left, right) {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function differenceRow(left, right, step, oldTopology, newTopology) {
  const before = groupKeys(left, oldTopology.byEndpoint);
  const after = groupKeys(right, newTopology.byEndpoint);
  const connection = !right || !includesSame(before, after);
  const value = !right || left.value !== right.value;
  const source = !right || identity(left) !== identity(right);
  const kind = !right ? "unavailable" : value ? "value" : source ? "source" : connection ? "group" : "unchanged";
  return {
    number: step.number, stage: step.label, endpoint: left.endpoint, kind,
    expected: left.required,
    valueBefore: left.value, valueNow: right?.value ?? null,
    statusBefore: left.result, statusNow: right?.result ?? null,
    sourcesBefore: originLabels(left), sourcesNow: originLabels(right),
    groupSizeBefore: before.length, groupSizeNow: after.length,
  };
}

export function rehearseAgain(record, current) {
  const baseline = lessonTopology(record.draft);
  const revised = lessonTopology(current.draft);
  const omissions = [
    ...missingKeys(record.plan.sources, revised.sources, revised.byEndpoint, "source"),
    ...missingKeys(record.plan.watched, revised.observers, revised.byEndpoint, "observer"),
  ];
  const nextPlan = stripMissing(record.plan, revised);
  const actual = preview(revised, nextPlan);
  const original = record.steps;
  const before = record.baseRevision, after = current.revision;
  const totals = {unavailable: 0, value: 0, source: 0, group: 0, unchanged: 0};
  const rows = original.flatMap((step, index) => {
    const now = new Map(actual[index].readings.map(item => [item.endpoint.key, item]));
    return step.readings.map(item => {
      const difference = differenceRow(item, now.get(item.endpoint.key), step, baseline, revised);
      totals[difference.kind]++;
      return difference;
    });
  });
  return {
    lesson: record.plan.title, id: record.id,
    revisions: [before, after],
    omissions, totals, rows,
    currentPages: describeEndpoints(revised).pages,
  };
}

