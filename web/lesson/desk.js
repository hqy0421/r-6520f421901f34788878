import {PlanEditor} from "./plan.js";
import {Results} from "./results.js";
import {LessonArchive} from "./cards.js";
import {Rehearsal} from "./rehearsal.js";
import {StepMatrix} from "./matrix.js";
import {id, request, send} from "./view.js";

const tabs = [...id("tabs").querySelectorAll("[data-view]")];
const panes = [...document.querySelectorAll("[data-pane]")];

function screen(view) {
  for (const pane of panes) pane.hidden = pane.id !== view;
  for (const button of tabs) {
    if (button.dataset.view === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function notify(message, failed = false) {
  const output = id("status");
  output.textContent = message;
  output.classList.toggle("error", failed);
}

const results = new Results();
const matrix = new StepMatrix((step, read) => {
  results.advance(step);
  results.locate(read);
}, screen);
let currentRecord = null;

function showResults(value) {
  results.load(value);
  matrix.load(value);
}
const archive = new LessonArchive(open, notify);
const compare = new Rehearsal(notify);
const plan = new PlanEditor(notify, inspect, keep);

let draftSeq = 0;
let previewSeq = 0;

async function refresh(label = true) {
  const sequence = ++draftSeq;
  try {
    const data = await request("/draft");
    if (sequence === draftSeq) {
      id("draft-name").textContent = data.title + " · 已保存 r" + data.revision;
      plan.install(data);
      if (label) notify("已重读这份图稿已有的来源和观察端点。");
    }
  } catch (error) {
    if (sequence === draftSeq) notify(error.message, true);
  }
}

async function inspect(draft) {
  const sequence = ++previewSeq;
  const result = await send("/preview", draft);
  if (sequence === previewSeq) {
    showResults(result);
    screen("preview");
    notify("已按真实的连通关系预览这份练习。");
  }
}

async function keep(draft) {
  const sequence = ++previewSeq;
  if (!archive.snapshot) await archive.load(false);
  if (!archive.snapshot) throw new Error("请先读取练习档案。");
  const result = await send("/records", {...draft, archiveRevision: archive.snapshot.revision});
  await archive.load(false);
  if (sequence === previewSeq) {
    showResults(result);
    currentRecord = result;
    archive.opened(result);
    compare.bind(result);
    screen("archive");
    notify("已将练习及所用的图稿保存到档案。");
  }
}

async function open(key) {
  const sequence = ++previewSeq;
  try {
    const result = await request("/records/" + encodeURIComponent(key));
    if (sequence === previewSeq) {
      showResults(result);
      currentRecord = result;
    archive.opened(result);
    compare.bind(result);
      screen("preview");
      notify("已按当时图稿重开这份练习。");
    }
  } catch (error) {
    if (sequence === previewSeq) notify(error.message, true);
  }
}

for (const tab of tabs) tab.addEventListener("click", () => screen(tab.dataset.view));
id("refresh-draft").addEventListener("click", () => refresh());
id("reuse-plan").addEventListener("click", async () => {
  const record = currentRecord;
  if (!record) return;
  try {
    const current = await request("/draft");
    if (currentRecord !== record) return;
    plan.install(current);
    const gone = plan.fromSaved(record);
    screen("plan");
    notify(gone ? "新草案已带入，" + gone + " 个旧端点已无原来的角色，请补选。" : "已建立可继续编辑的新草案。");
  } catch (error) {
    notify(error.message, true);
  }
});
screen("plan");
refresh(false);
archive.load(false);


const chosenLesson = new URL(location.href).searchParams.get("class");
if (chosenLesson && /^[a-f0-9]{32}$/.test(chosenLesson)) {
  open(chosenLesson);
}
