import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";

const directory = await mkdtemp(join(tmpdir(), "circuitfolio-browser-"));

async function until(work, name) {
  for (let i = 0; i < 120; i++) {
    if (await work()) return;
    await delay(75);
  }
  throw new Error("Timed out: " + name);
}

async function remote(browser) {
  let startup = "";
  browser.stderr.on("data", chunk => {startup += chunk;});
  await until(() => startup.includes("DevTools listening on"), "browser opened");
  const port = /127[.]0[.]0[.]1:(\d+)\/devtools/.exec(startup)[1];
  const tabs = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  const socket = new WebSocket(tabs.find(item => item.type === "page").webSocketDebuggerUrl);
  await once(socket, "open");
  let next = 0;
  const handlers = new Map();
  socket.addEventListener("message", event => {
    const reply = JSON.parse(event.data);
    handlers.get(reply.id)?.(reply);
  });
  function send(method, params = {}) {
    const id = ++next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        handlers.delete(id);
        reject(new Error("Browser request timed out: " + method));
      }, 8000);
      handlers.set(id, reply => {
        clearTimeout(timer);
        handlers.delete(id);
        if (reply.error) reject(new Error(reply.error.message));
        else resolve(reply.result);
      });
      socket.send(JSON.stringify({id, method, params}));
    });
  }
  return {
    send,
    close() {socket.close();},
    async evaluate(action, ...args) {
      const payload = "(" + action.toString() + ")(..." + JSON.stringify(args) + ")";
      const reply = await send("Runtime.evaluate", {
        expression: payload, awaitPromise: true, returnByValue: true,
      });
      if (reply.exceptionDetails) {
        throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
      }
      return reply.result.value;
    },
  };
}

async function release(child) {
  if (child && child.exitCode === null && child.signalCode === null) {
    const closed = once(child, "close");
    child.kill();
    await closed;
  }
}

let server;
let browser;
let page;
try {
  server = spawn(process.execPath, ["server/http.js"], {
    env: {...process.env, PORT: "0", HOST: "127.0.0.1", CIRCUITFOLIO_DATA: join(directory, "classes.json")},
    stdio: ["ignore", "pipe", "pipe"],
  });
  let address = "";
  server.stdout.on("data", data => {address += data;});
  await until(() => address.includes("CircuitFolio"), "service open");
  const origin = "http://127.0.0.1:" + address.trim().split(" ").at(-1);
  browser = spawn(process.env.CHROMIUM_BIN ?? "chromium", [
    "--headless", "--disable-gpu", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
    "--window-size=1280,960", "--user-data-dir=" + join(directory, "profile"), "about:blank",
  ], {stdio: ["ignore", "ignore", "pipe"]});
  page = await remote(browser);
  const run = page.evaluate;
  await page.send("Page.navigate", {url: origin});
  await until(() => run(() => Boolean(document.querySelector("#board [data-key]"))), "original editor rendered");
  await run(() => document.querySelector('a[href="/web/lesson/index.html"]').click());
  await until(() => run(() => Boolean(document.querySelector("#watchers input[data-endpoint='receive/O2/in']"))),
    "real classroom endpoints");
  await run(() => {
    const field = document.querySelector("#plan-form input[name=title]");
    field.value = "真实跨页演示";
    const watcher = document.querySelector("#watchers [data-endpoint='receive/O2/in']");
    watcher.click();
    const source = document.querySelector('select[data-type=source]');
    source.value = "短音";
    source.dispatchEvent(new Event("change", {bubbles: true}));
    const expected = document.querySelector("select[data-type=watch][data-endpoint='receive/O2/in']");
    expected.value = "短音";
    expected.dispatchEvent(new Event("change", {bubbles: true}));
    document.getElementById("try-plan").click();
  });
  await until(() => run(() => document.querySelector("#readings tbody")?.textContent.includes("符合预期")), "routed result");
  await run(() => document.querySelector('[data-view="timeline"]').click());
  await until(() => run(() => Boolean(document.querySelector("#step-grid-output button"))), "step overview");
  await run(() => document.querySelector("#step-grid-output button").click());
  await until(() => run(() => document.getElementById("result-image-guide").textContent.includes("实际连通成员")), "board evidence");
  await run(() => {
    document.querySelector('[data-view="plan"]').click();
    document.getElementById("keep-plan").click();
  });
  await until(() => run(() => document.getElementById("handoff-title").textContent === "真实跨页演示"), "lesson archived");
  const handouts = await run(async () => {
    const get = async id => (await fetch(document.getElementById(id).href)).text();
    return {student: await get("student-sheet"), teacher: await get("teacher-sheet")};
  });
  if (handouts.student.includes("短音") || !handouts.teacher.includes("短音")) {
    throw new Error("Student and teacher exports give different views incorrectly.");
  }
  await run(async () => {
    const data = await (await fetch("/api/draft")).json();
    data.draft.aliases = data.draft.aliases.filter(alias => alias.id !== "A1");
    const save = await fetch("/api/draft", {
      method: "PUT", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data),
    });
    if (!save.ok) throw new Error("Could not make a later draft.");
    document.getElementById("recheck").click();
  });
  await until(() => run(() => document.getElementById("recheck-list")?.textContent.includes("观察值改变")), "rechecked actual newer draft");
  const permalink = await run(() => document.getElementById("lesson-link").href);
  await page.send("Page.navigate", {url: permalink});
  await until(() => run(() => document.getElementById("preview-name")?.textContent.includes("图稿 r0")), "old version reopened");
  console.log("CircuitFolio browser PASS: native diagram, cross-page values, step overview, real evidence, handouts and recalculation after editing.");
} catch (error) {
  if (page) console.error(await page.evaluate(() => document.body.innerText));
  throw error;
} finally {
  page?.close();
  await release(browser);
  await release(server);
  await rm(directory, {recursive: true, force: true, maxRetries: 10, retryDelay: 150});
}
