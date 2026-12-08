import {control, element, id, pointLabel, request, setOptions, stat, table} from "./view.js";

const titles = {
  unavailable: "观察端点失效", value: "观察值改变", source: "来源改变",
  group: "成员改变", unchanged: "一致",
};

function sources(list) {
  return list.length ? list.map(item => item.key + " = " + item.value).join("；") : "无";
}

function formatPoint(row, pages) {
  const end = row.endpoint;
  return pointLabel({...end, pageTitle: pages[end.page]});
}

export class Rehearsal {
  constructor(notify) {
    this.notify = notify;
    this.data = null;
    this.selected = null;
    this.request = null;
    this.current = "";
    this.button = id("recheck");
    this.select = id("recheck-filter");
    this.pickStep = id("recheck-step");
    this.button.addEventListener("click", () => this.run());
    this.select.addEventListener("change", () => this.rows());
    this.pickStep.addEventListener("change", () => this.rows());
  }

  bind(record) {
    if (record.id === this.current) return;
    this.current = record.id;
    this.request?.abort();
    this.data = null;
    this.selected = null;
    this.button.disabled = false;
    id("receipt").hidden = true;
    id("recheck-csv").removeAttribute("href");
    id("recheck-explanation").replaceChildren();
  }

  async run() {
    if (!this.current) return;
    this.request?.abort();
    const ongoing = new AbortController();
    this.request = ongoing;
    this.button.disabled = true;
    const key = encodeURIComponent(this.current);
    try {
      const result = await request("/records/" + key + "/recheck", {signal: ongoing.signal});
      if (this.request === ongoing) {
        this.data = result;
        this.selected = null;
        const options = [["", "所有步骤"], ...[...new Map(result.rows.map(item => [item.number, item.stage]))]];
        setOptions(this.pickStep, options);
        this.draw(key);
        this.notify("已用当前已保存图稿逐步重走原练习。");
      }
    } catch (error) {
      if (error.name !== "AbortError") this.notify(error.message, true);
    } finally {
      if (this.request === ongoing) this.button.disabled = false;
    }
  }

  draw(key) {
    const {totals, omissions, revisions} = this.data;
    id("receipt").hidden = false;
    id("recheck-title").textContent = "图稿 r" + revisions[0] + " → r" + revisions[1];
    id("recheck-counts").replaceChildren(
      stat("观察值改变", totals.value),
      stat("同值但来源变动", totals.source),
      stat("成员变动", totals.group),
      stat("不能复查", totals.unavailable),
    );
    const offered = omissions.map(row => [
      row.key, row.intended === "source" ? "来源" : "观察",
      row.reason === "role_changed" ? "现在的角色：" + row.actual : "该端点已不存在",
    ]);
    id("recheck-omissions").replaceChildren(table("不可沿用的端点", ["原端点", "练习里的角色", "当前情况"],
      offered, "所有练习端点仍可读取。"));
    id("recheck-csv").href = "/api/lesson-desk/records/" + key + "/recheck.csv?revision=" + revisions[1];
    this.rows();
  }

  rows() {
    if (!this.data) return;
    const selected = this.select.value;
    const step = this.pickStep.value;
    const parsed = this.data.rows.filter(row =>
      (!step || String(row.number) === step) &&
      (selected === "all" || (selected === "changed" ? row.kind !== "unchanged" : selected === row.kind)),
    );
    const cells = parsed.map(row => [
      row.number + " · " + row.stage,
      control(formatPoint(row, this.data.currentPages), () => this.inspect(row)),
      row.expected, row.valueBefore, row.valueNow, titles[row.kind],
    ]);
    id("recheck-list").replaceChildren(table("原练习和当前观察", ["步骤", "端点", "预计", "过去", "现在", "变化"],
      cells, "没有符合条件的观察。"));
    if (this.selected && !parsed.includes(this.selected)) {
      this.selected = null;
      id("recheck-explanation").replaceChildren();
    }
  }

  inspect(row) {
    this.selected = row;
    id("recheck-explanation").replaceChildren(
      element("h4", formatPoint(row, this.data.currentPages)),
      element("p", "原来源： " + sources(row.sourcesBefore)),
      element("p", "现来源： " + sources(row.sourcesNow)),
      element("p", "同组端点数： " + row.groupSizeBefore + " → " + row.groupSizeNow),
    );
  }
}

