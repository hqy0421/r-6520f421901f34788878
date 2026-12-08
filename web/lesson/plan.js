import {control, element, id, labelFor, pointLabel, setOptions} from "./view.js";

import {COMBINED_STATES, SIGNAL_VALUES as VALUES, MAX_STEPS as MAX_COUNT} from "../../model/lesson.js";

const EXPECTED = [...VALUES, ...COMBINED_STATES];

function defaultStep(number) {
  return {label: "讲解 " + number, note: "", assignments: {}, expected: {}};
}

function dataColumn(title, points, values, draft, role) {
  const container = element("div");
  container.append(element("h4", title));
  if (!points.length) {
    container.append(element("p", "先在此图稿选择端点。", "text-low"));
  }
  for (const endpoint of points) {
    const select = element("select");
    select.dataset.endpoint = endpoint.key;
    select.dataset.type = role;
    setOptions(select, [["", "留空"], ...values.map(key => [key, key])], draft[endpoint.key]);
    select.addEventListener("change", () => {
      if (select.value) draft[endpoint.key] = select.value;
      else delete draft[endpoint.key];
    });
    container.append(labelFor(pointLabel(endpoint), select));
  }
  return container;
}

export class PlanEditor {
  constructor(notice, onPreview, onRecord) {
    Object.assign(this, {notice, onPreview, onRecord});
    this.form = id("plan-form");
    this.sourcePane = id("sources");
    this.watchPane = id("watchers");
    this.stepsPane = id("step-list");
    this.steps = [defaultStep(1)];
    this.sources = new Set();
    this.watchers = new Set();
    this.endpoints = null;
    this.form.addEventListener("submit", event => this.submit(event, this.onPreview));
    id("keep-plan").addEventListener("click", event => {
      if (this.form.reportValidity()) this.submit(event, this.onRecord);
    });
    id("add-step").addEventListener("click", () => this.add());
  }

  install(draft) {
    const first = !this.endpoints;
    this.endpoints = draft;
    const candidate = new Set(draft.sources.map(item => item.key));
    const watchers = new Set(draft.observers.map(item => item.key));
    this.sources = new Set([...this.sources].filter(key => candidate.has(key)));
    this.watchers = new Set([...this.watchers].filter(key => watchers.has(key)));
    if (first) {
      if (draft.sources[0]) this.sources.add(draft.sources[0].key);
      if (draft.observers[0]) this.watchers.add(draft.observers[0].key);
      this.form.elements.title.value = [...draft.title].slice(0, 49).join("") + " · 课堂观察";
    }
    this.choosePoints(this.sourcePane, draft.sources, this.sources, 30);
    this.choosePoints(this.watchPane, draft.observers, this.watchers, 22);
    this.draw();
  }

  fromSaved(result) {
    if (!this.endpoints) throw new Error("先读取当前已保存图稿");
    const old = result.plan;
    const poolSources = new Set(this.endpoints.sources.map(row => row.key));
    const poolWatched = new Set(this.endpoints.observers.map(row => row.key));
    this.sources = new Set(old.sources.filter(key => poolSources.has(key)));
    this.watchers = new Set(old.watched.filter(key => poolWatched.has(key)));
    this.steps = structuredClone(old.steps);
    const fields = this.form.elements;
    fields.title.value = [...old.title].slice(0, 52).join("") + " · 副本";
    fields.aim.value = old.aim;
    this.choosePoints(this.sourcePane, this.endpoints.sources, this.sources, 30);
    this.choosePoints(this.watchPane, this.endpoints.observers, this.watchers, 22);
    this.draw();
    return old.sources.length + old.watched.length - this.sources.size - this.watchers.size;
  }

  choosePoints(pane, values, set, limit) {
    if (!values.length) {
      pane.replaceChildren(element("p", "此图稿缺少这种角色的端点。", "text-low"));
      return;
    }
    const rows = [];
    for (const endpoint of values) {
      const input = element("input");
      input.type = "checkbox";
      input.dataset.endpoint = endpoint.key;
      input.checked = set.has(endpoint.key);
      const caption = labelFor(pointLabel(endpoint), input, "check");
      caption.prepend(input);
      input.addEventListener("change", () => {
        if (input.checked && set.size >= limit) {
          input.checked = false;
          this.notice("该类端点最多选 " + limit + " 个。", true);
          return;
        }
        if (input.checked) set.add(endpoint.key);
        else set.delete(endpoint.key);
        this.draw();
      });
      rows.push(caption);
    }
    pane.replaceChildren(...rows);
  }

  add() {
    if (this.steps.length < MAX_COUNT) {
      this.steps.push(defaultStep(this.steps.length + 1));
      this.draw();
      this.stepsPane.lastElementChild?.querySelector("input")?.focus();
    }
  }

  clone(offset) {
    if (this.steps.length < MAX_COUNT) {
      const source = this.steps[offset];
      const row = structuredClone(source);
      row.label = (row.label.slice(0, 46) + " 副本");
      this.steps.splice(offset + 1, 0, row);
      this.draw();
    }
  }

  swap(offset, delta) {
    const target = offset + delta;
    if (target < 0 || target >= this.steps.length) return;
    [this.steps[target], this.steps[offset]] = [this.steps[offset], this.steps[target]];
    this.draw();
  }

  markFields(top, step) {
    const name = element("input");
    name.required = true;
    name.maxLength = 50;
    name.value = step.label;
    name.addEventListener("input", () => {step.label = name.value;});
    const note = element("textarea");
    note.rows = 1;
    note.maxLength = 240;
    note.value = step.note;
    note.addEventListener("input", () => {step.note = note.value;});
    top.append(labelFor("步骤名", name), labelFor("提示", note));
  }

  controlRow(position) {
    const bar = element("div", undefined, "bar");
    const previous = control("前移", () => this.swap(position, -1));
    const next = control("后移", () => this.swap(position, 1));
    const copy = control("复制此步", () => this.clone(position));
    const remove = control("移除", () => {
      if (this.steps.length > 1) {
        this.steps.splice(position, 1);
        this.draw();
      }
    });
    previous.disabled = position === 0;
    next.disabled = position + 1 === this.steps.length;
    copy.disabled = this.steps.length >= MAX_COUNT;
    remove.disabled = this.steps.length === 1;
    bar.append(previous, next, copy, remove);
    return bar;
  }

  draw() {
    if (!this.endpoints) return;
    id("add-step").disabled = this.steps.length >= MAX_COUNT;
    const sources = this.endpoints.sources.filter(row => this.sources.has(row.key));
    const watched = this.endpoints.observers.filter(row => this.watchers.has(row.key));
    this.stepsPane.replaceChildren(...this.steps.map((step, i) => {
      const article = element("article", undefined, "step-card");
      article.dataset.step = String(i + 1);
      const fields = element("div", undefined, "step-form");
      this.markFields(fields, step);
      const columns = element("div", undefined, "step-listing");
      columns.append(dataColumn("实际指定给来源", sources, VALUES, step.assignments, "source"),
        dataColumn("预期在观察点看到", watched, EXPECTED, step.expected, "watch"));
      article.append(element("h4", "第 " + (i + 1) + " 步"), fields, this.controlRow(i), columns);
      return article;
    }));
  }

  serialize() {
    const sources = [...this.sources], watched = [...this.watchers];
    const details = this.form.elements;
    const only = (source, keys) => Object.fromEntries(Object.entries(source).filter(([key]) => keys.has(key)));
    return {
      baseRevision: this.endpoints.revision,
      plan: {
        title: details.title.value,
        aim: details.aim.value,
        sources, watched,
        steps: this.steps.map(step => ({
          label: step.label,
          note: step.note,
          assignments: only(step.assignments, this.sources),
          expected: only(step.expected, this.watchers),
        })),
      },
    };
  }

  async submit(event, execute) {
    event.preventDefault();
    if (!this.endpoints) return;
    const button = event.submitter ?? event.currentTarget;
    button.disabled = true;
    try {
      await execute(this.serialize());
    } catch (error) {
      this.notice(error.message, true);
    } finally {
      button.disabled = false;
    }
  }
}

