const STATES = ["match", "difference", "observe"];

function blank() {
  return Object.fromEntries(STATES.map(value => [value, 0]));
}

export function summaryOf(steps) {
  const outcomes = blank();
  const locations = new Map();
  const states = steps.map(step => {
    const counts = blank();
    for (const read of step.readings) {
      counts[read.result]++;
      outcomes[read.result]++;
      const key = read.endpoint.key;
      const overall = locations.get(key) ?? {
        endpoint: read.endpoint, page: read.endpoint.page, label: read.label,
        counts: blank(), firstDifference: null, observedStates: [],
      };
      overall.counts[read.result]++;
      if (read.result === "difference" && overall.firstDifference === null) {
        overall.firstDifference = step.number;
      }
      if (!overall.observedStates.includes(read.value)) overall.observedStates.push(read.value);
      locations.set(key, overall);
    }
    return {number: step.number, label: step.label, counts};
  });
  return {outcomes, states, endpoints: [...locations.values()]};
}

export function gradeCase(result, filters) {
  const kinds = new Set(["all", ...STATES]);
  if (!kinds.has(filters.kind)) throw new Error("课堂结果筛选无效");
  const steps = filters.step ? result.steps.filter(step => step.number === filters.step) : result.steps;
  return steps.flatMap(step => step.readings
    .filter(read => (filters.kind === "all" || read.result === filters.kind)
      && (!filters.page || read.endpoint.page === filters.page))
    .map(read => ({step: step.number, label: step.label, ...read})));
}

