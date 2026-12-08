import {gradeCase} from "../review/lesson-summary.js";

function quote(value) {
  let text = String(value ?? "");
  if (/^[+\-=@]/.test(text.trimStart())) text = "'" + text;
  return /["\r\n,]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function xml(value) {
  return String(value).replace(/[<>&"']/g, value => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;",
  })[value]);
}

const RESULTS = {match:"符合预期", difference:"与预计不同", observe:"仅观察"};

function contributorLabel(reading) {
  return reading.contributors.map(source => source.endpoint.key + " = " + source.value).join("；");
}

export function lessonCSV(result, filter = {}) {
  const rows = [[
    "练习", "底稿版本", "步骤", "步骤说明", "图页", "观察端点", "信号",
    "预期", "实际", "判断", "实际来源",
  ]];
  const labels = result.endpoints.pages;
  for (const reading of gradeCase(result, {kind: "all", ...filter})) {
    rows.push([
      result.plan.title, result.baseRevision, reading.step, reading.label,
      labels[reading.endpoint.page], reading.endpoint.key, reading.group,
      reading.required, reading.value, RESULTS[reading.result], contributorLabel(reading),
    ]);
  }
  return "\uFEFF" + rows.map(row => row.map(quote).join(",")).join("\r\n") + "\r\n";
}

const DIFFERENCE = {
  unavailable: "观察端点失效", value: "观察值改变",
  source: "来源改变", group: "成员改变", unchanged: "一致",
};

export function recheckCSV(report) {
  const rows = [[
    "练习", "历史版", "当前版", "步骤", "图页", "观察端点", "原观察值", "现观察值",
    "变化", "原组数", "现组数", "原来源", "现来源",
  ]];
  const join = source => source.map(row => row.key + " = " + row.value).join("；");
  for (const row of report.rows) {
    rows.push([
      report.lesson, ...report.revisions, row.number,
      report.currentPages[row.endpoint.page] ?? row.endpoint.page, row.endpoint.key,
      row.valueBefore, row.valueNow, DIFFERENCE[row.kind], row.groupSizeBefore, row.groupSizeNow,
      join(row.sourcesBefore), join(row.sourcesNow),
    ]);
  }
  return "\uFEFF" + rows.map(row => row.map(quote).join(",")).join("\r\n") + "\r\n";
}

const VIEW_STYLE = `
:root { font: 16px/1.5 system-ui,sans-serif; background: #f0f2ee; color: #253233; }
body { max-width: 65rem; margin: auto; padding: 1rem; }
header,section { background: white; margin: .7rem 0 1rem; padding: .9rem 1.1rem; border: 1px solid #c5d3d0; }
h1,h2,p { margin: 0 0 .65rem; }
table { width: 100%; border-collapse: collapse; text-align: left; }
td,th { padding: .28rem .5rem; border-bottom: 1px solid #d9e5df; vertical-align: top; }
.notes { white-space: pre-wrap; }
[data-result=difference] { color: #992a28; }
@media print { :root { background: white; } section { break-inside: avoid; } }
`;

function renderReading(read, labels) {
  return [
    `<tr data-result='${read.result}'>`,
    `<th scope='row'>${xml(read.endpoint.label)} · ${xml(read.endpoint.pin)}</th>`,
    `<td>${xml(labels[read.endpoint.page])}</td><td>${xml(read.required ?? '—')}</td><td>${xml(read.value)}</td>`,
    `<td>${RESULTS[read.result]}</td><td>${xml(contributorLabel(read)) || '无'}</td></tr>`,
  ].join("");
}

function section(step, solutions, labels) {
  const title = `<section id='step-${step.number}'><h2>第 ${step.number} 步 · ${xml(step.label)}</h2>`;
  const tip = step.note ? `<p class='notes'>${xml(step.note)}</p>` : "";
  const rows = step.readings.map(read => solutions ? renderReading(read, labels) : [
    "<tr>",
    `<th scope='row'>${xml(read.endpoint.label)} · ${xml(read.endpoint.pin)}</th>`,
    `<td>${xml(labels[read.endpoint.page])}</td><td>________________</td></tr>`,
  ].join(""));
  const headings = solutions
    ? ["观察端点", "图页", "预期", "实际", "判断", "实际来源"]
    : ["观察端点", "图页", "课堂记录"];
  const header = headings.map(name => `<th scope='col'>${name}</th>`).join("");
  return title + tip + "<table><thead><tr>" + header + "</tr></thead><tbody>" +
    rows.join("") + "</tbody></table></section>";
}

export function lessonHTML(result, solutions) {
  const title = xml(result.plan.title);
  const labels = result.endpoints.pages;
  return [
    "<!doctype html><html lang='zh-Hans'><meta charset='utf-8'>",
    "<meta name='viewport' content='width=device-width,initial-scale=1'>",
    "<meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; style-src 'unsafe-inline'\">",
    `<title>${title}</title><style>${VIEW_STYLE}</style><body>`,
    `<header><h1>${title}</h1><p>${solutions ? "教师核对" : "学生观察纸"} · 底稿 r${result.baseRevision}</p>`,
    `<p class='notes'>${xml(result.plan.aim)}</p></header>`,
    ...result.steps.map(step => section(step, solutions, labels)),
    "</body></html>",
  ].join("\n");
}

