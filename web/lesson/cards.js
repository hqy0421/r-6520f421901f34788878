import {control, element, id, request, stat, table} from "./view.js";

export class LessonArchive {
  constructor(open, notice) {
    this.open = open;
    this.notice = notice;
    this.snapshot = null;
    this.selected = "";
    this.form = id("filter-cards");
    this.form.addEventListener("input", () => this.draw());
    this.form.addEventListener("submit", event => event.preventDefault());
    id("refresh-records").addEventListener("click", () => this.load(true));
    this.loadSeq = 0;
  }

  async load(report) {
    const sequence = ++this.loadSeq;
    try {
      const items = await request("");
      if (sequence === this.loadSeq) {
        this.snapshot = items;
        this.draw();
        if (report) this.notice("已刷新练习档案。");
      }
    } catch (error) {
      if (sequence === this.loadSeq) this.notice(error.message, true);
    }
  }

  draw() {
    if (!this.snapshot) return;
    const {phrase, onlyCurrent} = this.form.elements;
    const term = phrase.value.trim().toLowerCase();
    const matches = this.snapshot.lessons.filter(row =>
      (!term || row.title.toLowerCase().includes(term)) && (!onlyCurrent.checked || row.current),
    );
    const display = matches.map(row => {
      const action = control(row.title, () => this.open(row.id));
      action.setAttribute("aria-pressed", String(this.selected === row.id));
      return [action, "r" + row.baseRevision, row.steps,
        row.current ? "当前图稿" : "历史图稿",
        new Date(row.recorded).toLocaleString("zh-Hans", {dateStyle: "short",timeStyle: "short"}),
      ];
    });
    id("saved-classes").replaceChildren(table("课堂练习", ["题名", "图稿", "步骤", "状态", "保存"],
      display, "没有符合当前筛选的练习。"));
  }

  opened(result) {
    this.selected = result.id;
    this.draw();
    const handoff = id("handoff");
    handoff.hidden = false;
    id("handoff-title").textContent = result.plan.title;
    const all = result.summary.outcomes;
    const stats = element("div", undefined, "stats");
    stats.append(stat("已保存图稿", "r" + result.baseRevision),
      stat("练习步骤", result.steps.length), stat("与预期不同", all.difference));
    id("handoff-info").replaceChildren(stats);
    const url = new URL(location.href);
    url.searchParams.set("class", result.id);
    id("lesson-link").href = url.href;
    const path = "/api/lesson-desk/records/" + encodeURIComponent(result.id);
    for (const [idName, kind] of [["teacher-sheet", "teacher.html"], ["student-sheet", "student.html"], ["lesson-grid", "data.csv"]]) {
      id(idName).href = path + "/" + kind;
    }
  }
}

