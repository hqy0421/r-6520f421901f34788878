import {control, element, id, pointLabel, resultTag, setOptions, table} from "./view.js";

function summaryCell(read, open) {
  const trigger = control(read.value, open);
  const label = resultTag(read.result);
  if (read.required) {
    label.title = "预计 " + read.required;
  }
  const details = element("div", undefined, "matrix-entry");
  details.append(trigger, label);
  return details;
}

function compactEndpoint(endpoint, pages) {
  return pointLabel({...endpoint, pageTitle: pages[endpoint.page]});
}

export class StepMatrix {
  constructor(open, show) {
    this.open = open;
    this.show = show;
    this.page = id("step-grid-page");
    this.differenceOnly = id("step-grid-differences");
    this.zone = id("step-grid-output");
    this.note = id("step-grid-tip");
    this.page.addEventListener("change", () => this.render());
    this.differenceOnly.addEventListener("input", () => this.render());
  }

  load(result) {
    this.result = result;
    this.entries = result.steps.map(step =>
      new Map(step.readings.map(read => [read.endpoint.key, read])),
    );
    const pages = new Set(result.summary.endpoints.map(row => row.endpoint.page));
    const directories = Object.entries(result.endpoints.pages).filter(([key]) => pages.has(key));
    setOptions(this.page, [["", "已选的各图页"], ...directories], this.page.value);
    this.render();
  }

  headings() {
    return ["观察端点", ...this.result.steps.map(step => step.number + " · " + step.label)];
  }

  render() {
    const current = this.result;
    if (!current) return;
    const page = this.page.value;
    const only = this.differenceOnly.checked;
    const byName = current.endpoints.pages;
    const rows = current.summary.endpoints.filter(row =>
      (!page || row.endpoint.page === page) && (!only || row.counts.difference > 0),
    );
    const cells = rows.map(info => [
      compactEndpoint(info.endpoint, byName),
      ...this.entries.map((step, i) => {
        const read = step.get(info.endpoint.key);
        if (!read) return "—";
        return summaryCell(read, () => {
          this.open(i + 1, read);
          this.show("preview");
        });
      }),
    ]);
    this.zone.replaceChildren(table("按步对照表", this.headings(), cells, "这组筛选没有观察点。"));
    this.note.textContent = "当前表有 " + rows.length + " 个观察点、" + current.steps.length + " 个步骤。";
  }
}

