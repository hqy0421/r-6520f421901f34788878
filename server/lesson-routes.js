import {lessonCSV, lessonHTML, recheckCSV} from "../exchange/lesson-cards.js";

const BASE = "/api/lesson-desk";

export function isLessonDesk(path) {
  return path === BASE || path.startsWith(BASE + "/");
}

function csvFilter(params, lesson) {
  const input = params.get("step");
  const step = input === null ? undefined : Number(input);
  if (step !== undefined && (!Number.isInteger(step) || step < 1 || step > lesson.steps.length)) {
    throw new Error("观察步骤不存在");
  }
  const page = params.get("page") || "";
  if (page && !Object.hasOwn(lesson.endpoints.pages, page)) throw new Error("观察图页不存在");
  const kind = params.get("kind") || "all";
  return {step, page, kind};
}

function download(response, lesson, kind, params) {
  let mime, data, filename;
  switch (kind) {
    case "data.csv":
      mime = "text/csv";
      data = lessonCSV(lesson, csvFilter(params, lesson));
      filename = "measurements.csv";
      break;
    case "student.html":
    case "teacher.html":
      mime = "text/html";
      data = lessonHTML(lesson, kind === "teacher.html");
      filename = kind;
      break;
    default:
      return false;
  }
  response.writeHead(200, {
    "content-type": mime + "; charset=utf-8",
    "cache-control": "no-store",
    "content-disposition": 'attachment; filename="circuitfolio-r' + lesson.baseRevision + "-" + filename + '"',
  });
  response.end(data);
  return true;
}

export async function lessonRoute(lessonStore, request, response, url, body, json) {
  const parts = url.pathname.slice(BASE.length).split("/").filter(Boolean);
  const method = request.method;
  if (method === "GET" && !parts.length) {
    json(response, 200, lessonStore.list());
  } else if (method === "GET" && parts.length === 1 && parts[0] === "draft") {
    json(response, 200, lessonStore.draft());
  } else if (method === "POST" && parts.length === 1 && parts[0] === "preview") {
    json(response, 200, lessonStore.inspect(await body(request)));
  } else if (method === "POST" && parts.length === 1 && parts[0] === "records") {
    json(response, 201, lessonStore.record(await body(request)));
  } else if (method === "GET" && parts.length === 3 && parts[0] === "records" && parts[2] === "recheck") {
    json(response, 200, lessonStore.recheck(parts[1], url.searchParams.get("revision")));
  } else if (method === "GET" && parts.length === 3 && parts[0] === "records" && parts[2] === "recheck.csv") {
    const report = lessonStore.recheck(parts[1], url.searchParams.get("revision"));
    response.writeHead(200, {
      "content-type": "text/csv; charset=utf-8", "cache-control": "no-store",
      "content-disposition": 'attachment; filename="circuitfolio-recheck-r' + report.revisions[1] + '.csv"',
    });
    response.end(recheckCSV(report));
  } else if (method === "GET" && parts.length >= 2 && parts[0] === "records") {
    const lesson = lessonStore.get(parts[1]);
    if (parts.length === 2) json(response, 200, lesson);
    else if (parts.length !== 3 || !download(response, lesson, parts[2], url.searchParams)) json(response, 404, {error: "入口不存在"});
  } else {
    json(response, 404, {error: "入口不存在"});
  }
}

