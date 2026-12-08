import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createStore } from './store.js';
import { createLessonStore } from './lesson-store.js';
import { isLessonDesk, lessonRoute } from './lesson-routes.js';
import { report } from '../review/report.js';
import { compareTables, makeTable } from '../exchange/table.js';
import { makeExcerpt } from '../topology/excerpt.js';
import { compareExcerpt } from '../exchange/excerpt-table.js';

const seed = JSON.parse(readFileSync(new URL('../fixtures/paper-signals.json', import.meta.url), 'utf8'));
const staticFiles = new Map([
  ['/', ['web/index.html', 'text/html']],
  ['/web/style.css', ['web/style.css', 'text/css']],
  ['/web/app.js', ['web/app.js', 'text/javascript']],
  ['/web/board.js', ['web/board.js', 'text/javascript']],
  ['/model/draft.js', ['model/draft.js', 'text/javascript']],
  ['/model/lesson.js', ['model/lesson.js', 'text/javascript']],
  ['/model/symbols.js', ['model/symbols.js', 'text/javascript']],
  ['/topology/compile.js', ['topology/compile.js', 'text/javascript']],
  ['/editor/edit.js', ['editor/edit.js', 'text/javascript']],
]);

const lessonPage = ['index.html', 'desk.css'];
for (const name of lessonPage) {
  staticFiles.set('/web/lesson/' + name, ['web/lesson/' + name, name.endsWith('.css') ? 'text/css' : 'text/html']);
}
for (const name of ['desk', 'view', 'plan', 'results', 'cards', 'rehearsal', 'matrix']) {
  staticFiles.set('/web/lesson/' + name + '.js', ['web/lesson/' + name + '.js', 'text/javascript']);
}

function json(response, status, payload, headers = {}) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers,
  });
  response.end(JSON.stringify(payload));
}

async function body(request) {
  const limit = 16 * 1024 * 1024;
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes <= limit) chunks.push(chunk);
  }
  if (bytes > limit) throw Object.assign(new Error('文件过大'), { status: 413 });
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function app(filename = resolve(process.env.CIRCUITFOLIO_DATA || '.circuitfolio/draft.json')) {
  const store = createStore(filename, seed);
  const lessons = createLessonStore(filename, store);
  return createServer(async (request, response) => {
    const url = new URL(request.url, 'http://local');
    const path = url.pathname;
    const method = request.method;
    try {
      if (method === 'GET' && staticFiles.has(path)) {
        const [file, mime] = staticFiles.get(path);
        const bytes = readFileSync(new URL('../' + file, import.meta.url));
        response.writeHead(200, { 'content-type': mime + '; charset=utf-8' });
        response.end(bytes);
      } else if (isLessonDesk(path)) {
        await lessonRoute(lessons, request, response, url, body, json);
      } else if (method === 'GET' && path === '/api/draft') {
        json(response, 200, store.load());
      } else if (method === 'PUT' && path === '/api/draft') {
        const { draft, revision } = await body(request);
        json(response, 200, store.save(draft, revision));
      } else if (method === 'POST' && path === '/api/review') {
        json(response, 200, report(await body(request)));
      } else if (method === 'GET' && path === '/api/connections') {
        const { draft, revision } = store.load();
        json(response, 200, makeTable(draft, revision), {
          'content-disposition': 'attachment; filename="circuitfolio-r' + revision + '.json"',
        });
      } else if (method === 'POST' && path === '/api/readback') {
        const table = await body(request);
        const { draft, revision } = store.load();
        json(response, 200, compareTables(table, makeTable(draft, revision)));
      } else if (method === 'POST' && path === '/api/excerpt') {
        const excerptRequest = await body(request);
        const { draft, revision } = store.load();
        const table = makeExcerpt(draft, excerptRequest?.pages, revision);
        json(response, 200, table, {
          'content-disposition': 'attachment; filename="circuitfolio-excerpt-r' + revision + '.json"',
        });
      } else if (method === 'POST' && path === '/api/excerpt/readback') {
        const table = await body(request);
        const { draft, revision } = store.load();
        json(response, 200, compareExcerpt(table, draft, revision));
      } else {
        json(response, 404, { error: '入口不存在' });
      }
    } catch (error) {
      const status = error.status ?? (error.code ? 500 : 400);
      json(response, status, { error: status === 500 ? '无法读写工作稿' : error.message });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const port = Number(process.env.PORT ?? 4173);
  const server = app();
  server.listen(port, process.env.HOST ?? '127.0.0.1', () => console.log('CircuitFolio · port ' + server.address().port));
}
