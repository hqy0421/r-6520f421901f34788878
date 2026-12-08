import {drawBoard} from "../board.js";
import {compile} from "../../topology/compile.js";
import {keyOf} from "../../model/draft.js";
import {control, element, id, pointLabel, resultTag, setOptions, stat, table} from "./view.js";

function endpointsByGroup(draft) {
  const network = compile(draft);
  return new Map(network.groups.flatMap(group => group.map(end => [end.key, group])));
}

function sideText(endpoint, pages) {
  return pointLabel({...endpoint, pageTitle: pages[endpoint.page]});
}

function observationLabel(reading, pages) {
  const spot = sideText(reading.endpoint, pages);
  return spot + " · " + reading.label;
}

export class Results {
  constructor() {
    this.model = null;
    this.pick = "";
    this.step = id("preview-step");
    this.page = id("preview-page");
    this.board = id("teaching-board");
    this.filter = id("filter-reading");
    this.currentPageOnly = id("current-page-only");
    this.prior = id("previous-step");
    this.next = id("next-step");
    this.step.addEventListener("change", () => this.advance(Number(this.step.value)));
    this.page.addEventListener("change", () => {
      this.drawMap();
      this.drawReadings();
    });
    this.filter.addEventListener("change", () => this.drawReadings());
    this.currentPageOnly.addEventListener("input", () => this.drawReadings());
    this.prior.addEventListener("click", () => this.advance(this.stepAt - 1));
    this.next.addEventListener("click", () => this.advance(this.stepAt + 1));
  }

  load(model) {
    this.model = model;
    this.groups = endpointsByGroup(model.draft);
    this.stepAt = 1;
    this.pick = "";
    this.selectedNode = null;
    const data = model.summary;
    const label = model.plan.title + " · 图稿 r" + model.baseRevision;
    id("preview-name").textContent = label;
    id("no-preview").hidden = true;
    id("preview-content").hidden = false;
    id("counts").replaceChildren(
      stat("演示步骤", model.steps.length),
      stat("符合预期", data.outcomes.match),
      stat("与预计不符", data.outcomes.difference),
      stat("仅观察", data.outcomes.observe),
    );
    setOptions(this.page, model.draft.pages.map(row => [row.id, row.title]));
    setOptions(this.step, model.steps.map(row => [row.number, row.number + " · " + row.label]), 1);
    this.filter.value = "all";
    this.currentPageOnly.checked = false;
    this.drawHistory();
    this.advance(1);
  }

  advance(number) {
    if (!this.model || !this.model.steps.some(row => row.number === number)) return;
    this.stepAt = number;
    this.step.value = String(number);
    this.prior.disabled = number === 1;
    this.next.disabled = number === this.model.steps.length;
    const selected = this.activeStep();
    id("preview-note").textContent = selected.note;
    this.drawReadings();
    this.drawMap();
  }

  activeStep() {
    return this.model.steps[this.stepAt - 1];
  }

  locate(reading) {
    this.pick = reading.endpoint.key;
    this.page.value = reading.endpoint.page;
    this.selectedNode = reading.endpoint.node;
    this.drawMap();
    this.drawReadings();
  }

  drawMap() {
    const page = this.model.draft.pages.find(row => row.id === this.page.value);
    if (!page) return;
    const chosen = this.groups.get(this.pick) ?? [];
    const observed = this.activeStep().readings.filter(row => row.endpoint.page === page.id);
    const highlight = new Set(chosen.length ? chosen.map(item => item.key) : observed.map(item => item.endpoint.key));
    id("drawing-caption").textContent = page.title;
    this.board.setAttribute("aria-label", page.title + "，第 " + this.stepAt + " 步");
    const focus = document.activeElement;
    const button = focus?.closest?.("[data-key]");
    const keepFocus = this.board.contains(focus) ? button?.dataset.key : null;
    drawBoard(this.board, page, {
      selected: this.selectedNode,
      pending: this.pick,
      active: highlight,
      onNode: key => {
        this.selectedNode = key;
        const read = observed.find(item => item.endpoint.node === key);
        this.pick = read?.endpoint.key ?? "";
        this.drawMap();
      },
      onTerminal: (node, pin) => {
        this.selectedNode = node;
        this.pick = keyOf(page.id, node, pin);
        this.drawMap();
      },
    });
    if (keepFocus) {
      const socket = [...this.board.querySelectorAll("[data-key]")].find(item => item.dataset.key === keepFocus);
      socket?.focus();
    }
    this.details(chosen);
  }

  details(group) {
    const panel = id("result-image-guide");
    const pages = this.model.endpoints.pages;
    if (!group.length) {
      panel.replaceChildren(element("p", "点一个端点，查看这一步同组成员及信号来源。"));
      return;
    }
    const configured = this.model.plan.steps[this.stepAt - 1].assignments;
    const roots = group.filter(endpoint => Object.hasOwn(configured, endpoint.key))
      .map(endpoint => ({endpoint, value: configured[endpoint.key]}));
    const list = element("ul");
    for (const end of group.slice(0, 18)) {
      const path = element("li");
      const touch = control(sideText(end, pages), () => {
        this.page.value = end.page;
        this.pick = end.key;
        this.selectedNode = end.node;
        this.drawMap();
      });
      path.append(touch);
      list.append(path);
    }
    const scope = group.length > 18 ? " · 显示前 18 个" : "";
    const extra = roots.length ? roots.map(item => sideText(item.endpoint, pages) + " = " + item.value).join("；")
      : "此步骤没有观察到由练习指定的来源";
    panel.replaceChildren(element("h3", "实际连通成员" + scope), list, element("p", extra));
  }

  drawReadings() {
    const current = this.activeStep();
    const pages = this.model.endpoints.pages;
    const filter = this.filter.value;
    const page = this.currentPageOnly.checked ? this.page.value : "";
    const matching = current.readings.filter(row =>
      (!page || row.endpoint.page === page) && (filter === "all" || row.result === filter),
    );
    id("reading-total").textContent = "当前显示 " + matching.length + " / " + current.readings.length + " 个观察点。";
    this.linkFilteredExport();
    const rows = matching.map(read => [
      control(observationLabel(read, pages), () => this.locate(read)),
      read.required, read.value, resultTag(read.result),
      read.contributors.map(item => item.endpoint.key + " = " + item.value).join("；"),
    ]);
    id("readings").replaceChildren(table("观测判定", ["端点", "预计", "实际", "结论", "真正来源"],
      rows, "此步骤没有符合筛选的观察。"));
  }

  linkFilteredExport() {
    const link = id("focused-export");
    if (!this.model.id) {
      link.hidden = true;
      link.removeAttribute("href");
      return;
    }
    const filters = new URLSearchParams({step: this.stepAt, kind: this.filter.value});
    if (this.currentPageOnly.checked) {
      filters.set("page", this.page.value);
    }
    link.href = "/api/lesson-desk/records/" + encodeURIComponent(this.model.id) + "/data.csv?" + filters;
    link.hidden = false;
  }

  drawHistory() {
    const data = this.model.summary.endpoints.filter(row => row.firstDifference !== null);
    const pages = this.model.endpoints.pages;
    const rows = data.map(record => [
      control(sideText(record.endpoint, pages), () => {
        this.advance(record.firstDifference);
        this.locate({endpoint: record.endpoint});
      }),
      record.firstDifference,
      record.counts.difference,
      record.observedStates.join(" / "),
    ]);
    id("differences").replaceChildren(table("首个差异的步骤", ["端点", "第一次不同", "不同次数", "看到的状态"],
      rows, "没有需要复查的差异。"));
  }
}

