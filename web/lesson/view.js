export const id = name => document.getElementById(name);

export function element(tag, content, classes) {
  const el = document.createElement(tag);
  if (content !== undefined) el.textContent = content;
  if (classes) el.className = classes;
  return el;
}

export function control(text, callback) {
  const node = element("button", text);
  node.type = "button";
  node.addEventListener("click", callback);
  return node;
}

export function labelFor(title, field, style) {
  const label = element("label", undefined, style);
  label.append(document.createTextNode(title), field);
  return label;
}

export function setOptions(select, items, chosen) {
  select.replaceChildren(...items.map(([key, label]) => new Option(label, String(key))));
  if (items.some(([key]) => String(key) === String(chosen))) select.value = String(chosen);
}

export function table(title, headers, items, empty) {
  if (!items.length) return element("p", empty, "text-low");
  const frame = element("div", undefined, "table-wrap");
  frame.tabIndex = 0;
  const grid = element("table");
  grid.setAttribute("aria-label", title);
  const header = grid.createTHead().insertRow();
  for (const column of headers) {
    const text = element("th", column);
    text.scope = "col";
    header.append(text);
  }
  const body = grid.createTBody();
  for (const values of items) {
    const row = body.insertRow();
    values.forEach((content, i) => {
      const cell = element(i === 0 ? "th" : "td");
      if (i === 0) cell.scope = "row";
      if (content instanceof Node) cell.append(content);
      else cell.textContent = content ?? "—";
      row.append(cell);
    });
  }
  frame.append(grid);
  return frame;
}

export function stat(label, value) {
  const panel = element("article");
  panel.append(element("span", label), element("strong", value));
  return panel;
}

export function pointLabel(end) {
  const page = end.pageTitle || end.page;
  return `${page} · ${end.label}/${end.pin} · ${end.node}`;
}

export const statuses = {observe: "仅观察", match: "符合预期", difference: "与预期不同"};

export function resultTag(value) {
  const el = element("span", statuses[value] ?? value);
  el.dataset.result = value;
  return el;
}

export class ServiceError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function request(path, init) {
  const response = await fetch("/api/lesson-desk" + path, init);
  const value = await response.json().catch(() => null);
  if (!response.ok || value === null) {
    throw new ServiceError(value?.error ?? "请求失败，状态 " + response.status, response.status);
  }
  return value;
}

export function send(path, data) {
  return request(path, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(data),
  });
}

