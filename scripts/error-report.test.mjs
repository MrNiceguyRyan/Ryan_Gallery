// A page's own error report (src/lib/errorReport.ts, worker/index.ts,
// worker/report.ts): the head script sends at most five reports a page load,
// each error once, only on the site's own hosts, nothing that names the
// reader; the worker writes one clipped line to its log and serves every
// other request from the build.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { errorReportScript, ERROR_REPORT_MAX, ERROR_REPORT_PATH } from '../src/lib/errorReport.ts';
import worker from '../worker/index.ts';
import { reportLine, MAX_REPORT_BYTES } from '../worker/clientError.ts';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function page(hostname) {
  const listeners = {};
  const beacons = [];
  const window = {
    location: { hostname, pathname: '/works/miami/', search: '?secret=1' },
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 3,
    navigator: { userAgent: 'Mozilla/5.0 (iPhone)', sendBeacon: (url, body) => (beacons.push([url, JSON.parse(body)]), true) },
    document: { documentElement: { getAttribute: () => 'zh' } },
    addEventListener: (type, fn) => ((listeners[type] ||= []).push(fn)),
    fetch: () => Promise.resolve(),
    Date,
    JSON,
    String,
  };
  window.window = window;
  vm.createContext(window);
  vm.runInContext(errorReportScript('2026-10-09 10:00'), window);
  const fire = (type, event) => (listeners[type] || []).forEach((fn) => fn(event));
  return { window, beacons, fire, listeners };
}

test('the head script: only the site\'s hosts, each error once, at most five, no query', () => {
  const local = page('127.0.0.1');
  assert.equal(local.listeners.error, undefined, 'a local build sends nothing');
  const live = page('ryanxugallery.com');
  live.fire('error', { message: 'boom', filename: 'https://ryanxugallery.com/_astro/a.js', lineno: 3, colno: 9, error: { stack: 'Error: boom\n at x' } });
  live.fire('error', { message: 'boom', filename: 'https://ryanxugallery.com/_astro/a.js', lineno: 3, colno: 9 });
  assert.equal(live.beacons.length, 1, 'the same error once');
  const [url, body] = live.beacons[0];
  assert.equal(url, ERROR_REPORT_PATH);
  assert.equal(body.msg, 'boom');
  assert.equal(body.at, 'a.js:3:9');
  assert.equal(body.page, '/works/miami/', 'the path only, never the query');
  assert.equal(body.lang, 'zh');
  assert.equal(body.build, '2026-10-09 10:00');
  assert.deepEqual(Object.keys(body).sort(), ['at', 'build', 'dpr', 'lang', 'msg', 'page', 'stack', 't', 'ua', 'vh', 'vw']);
  live.fire('error', { message: 'Script error.', filename: '', lineno: 0, colno: 0 });
  live.fire('error', { target: {}, message: '' });
  assert.equal(live.beacons.length, 1, 'a foreign script\'s or a resource\'s error is not sent');
  for (let i = 0; i < 10; i += 1) live.fire('unhandledrejection', { reason: { message: `r${i}` } });
  assert.equal(live.beacons.length, ERROR_REPORT_MAX, 'at most five a page load');
  const preview = page('preview.ryanxugallery.com');
  preview.fire('error', { message: 'p', filename: '', lineno: 1, colno: 1 });
  assert.equal(preview.beacons.length, 1, 'the preview host too');
  assert.equal(page('ryanxugallery.com.evil.example').listeners.error, undefined);
});

test('the worker: one clipped line per report; everything else is the build\'s own file', async () => {
  assert.equal(reportLine('not json'), null);
  assert.equal(reportLine('[1]'), null);
  assert.equal(reportLine('{"at":"x"}'), null, 'no message, no line');
  const line = JSON.parse(reportLine(JSON.stringify({ msg: 'x'.repeat(900), page: '/', ua: 'u', vw: 390, ip: '1.2.3.4', cookie: 'c' })));
  assert.equal(line.kind, 'client-error');
  assert.equal(line.msg.length, 300);
  assert.equal(line.ip, undefined, 'only the fields it names');
  assert.equal(line.cookie, undefined);
  assert.ok(MAX_REPORT_BYTES <= 8192);
  const logged = [];
  const log = console.log;
  console.log = (s) => logged.push(s);
  const assets = { fetch: async (req) => new Response(`asset ${new URL(req.url).pathname}`) };
  try {
    const ok = await worker.fetch(new Request('https://ryanxugallery.com/api/client-error', { method: 'POST', body: JSON.stringify({ msg: 'boom' }) }), { ASSETS: assets });
    assert.equal(ok.status, 204);
    assert.equal(logged.length, 1);
    const methodNotAllowed = await worker.fetch(new Request('https://ryanxugallery.com/api/client-error'), { ASSETS: assets });
    assert.equal(methodNotAllowed.status, 405);
    assert.equal(methodNotAllowed.headers.get('allow'), 'POST');
    assert.equal((await worker.fetch(new Request('https://ryanxugallery.com/api/other'), { ASSETS: assets })).status, 404);
    assert.equal(await (await worker.fetch(new Request('https://ryanxugallery.com/about/'), { ASSETS: assets })).text(), 'asset /about/');
  } finally {
    console.log = log;
  }
});

const endpoint = 'https://ryanxugallery.com/api/client-error';
const encoder = new TextEncoder();

async function captureReports(run) {
  const logged = [];
  const originalLog = console.log;
  console.log = (line) => logged.push(line);
  const env = { ASSETS: { fetch: async () => assert.fail('an API report must not fetch an asset') } };
  try {
    await run(logged, env);
  } finally {
    console.log = originalLog;
  }
}

function streamedRequest(chunks, headers = {}) {
  const state = { pulls: 0, cancelled: false };
  const body = new ReadableStream({
    pull(controller) {
      const chunk = chunks[state.pulls++];
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
    cancel() { state.cancelled = true; },
  }, { highWaterMark: 0 });
  return {
    request: new Request(endpoint, { method: 'POST', body, headers, duplex: 'half' }),
    state,
  };
}

test('the worker accepts exactly 4096 UTF-8 bytes, including a split multibyte character', async () => {
  const message = '界'.repeat(1362);
  const bytes = encoder.encode(JSON.stringify({ msg: message }));
  assert.equal(bytes.byteLength, MAX_REPORT_BYTES);
  const { request, state } = streamedRequest([bytes.subarray(0, 9), bytes.subarray(9, 4095), bytes.subarray(4095)]);
  await captureReports(async (logged, env) => {
    assert.equal((await worker.fetch(request, env)).status, 204);
    assert.deepEqual(logged.map(JSON.parse), [{ kind: 'client-error', msg: message.slice(0, 300) }]);
    assert.equal(state.cancelled, false);
  });
});

test('the worker limits actual streamed bytes without trusting missing or understated Content-Length', async () => {
  const bytes = encoder.encode(JSON.stringify({ msg: '界'.repeat(1362) + 'x' }));
  assert.equal(bytes.byteLength, MAX_REPORT_BYTES + 1);
  assert.ok(new TextDecoder().decode(bytes).length < MAX_REPORT_BYTES, 'a character limit would miss this overflow');
  for (const headers of [{}, { 'content-length': '1' }]) {
    const { request, state } = streamedRequest([
      bytes.subarray(0, 2048), bytes.subarray(2048), encoder.encode('unread extra chunk'),
    ], headers);
    await captureReports(async (logged, env) => {
      assert.equal((await worker.fetch(request, env)).status, 413);
      assert.deepEqual(logged, []);
      assert.equal(state.cancelled, true, 'stop the source immediately after overflow');
      assert.equal(state.pulls, 2, 'never consume any chunk beyond the overflowing one');
      assert.equal(request.body.locked, false, 'release the reader after cancellation');
    });
  }
});

test('the worker rejects a declared oversized report before reading its stream', async () => {
  const { request, state } = streamedRequest([encoder.encode('{"msg":"small"}')], { 'content-length': String(MAX_REPORT_BYTES + 1) });
  await captureReports(async (logged, env) => {
    assert.equal((await worker.fetch(request, env)).status, 413);
    assert.deepEqual(logged, []);
    assert.equal(state.pulls, 0);
    assert.equal(state.cancelled, true);
  });
});

test('the worker silently acknowledges empty, invalid JSON, and non-report bodies', async () => {
  await captureReports(async (logged, env) => {
    for (const body of [undefined, '', '{', 'null', '[1]', '{"at":"x"}', '{"msg":""}']) {
      assert.equal((await worker.fetch(new Request(endpoint, { method: 'POST', body }), env)).status, 204);
    }
    assert.deepEqual(logged, []);
  });
});

test('the worker does not log a partial report when the body stream fails', async () => {
  let pulls = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (++pulls === 1) controller.enqueue(encoder.encode('{"msg":"partial"}'));
      else controller.error(new Error('synthetic read failure'));
    },
  }, { highWaterMark: 0 });
  const request = new Request(endpoint, { method: 'POST', body, duplex: 'half' });
  await captureReports(async (logged, env) => {
    assert.equal((await worker.fetch(request, env)).status, 204);
    assert.deepEqual(logged, []);
    assert.equal(request.body.locked, false);
  });
});

test('the worker cancels a pending read when the request aborts and never logs the partial body', async () => {
  const abort = new AbortController();
  let pulls = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      if (++pulls === 1) controller.enqueue(encoder.encode('{"msg":"partial"}'));
      else abort.abort();
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const request = new Request(endpoint, { method: 'POST', body, duplex: 'half', signal: abort.signal });
  await captureReports(async (logged, env) => {
    assert.equal((await worker.fetch(request, env)).status, 204);
    assert.deepEqual(logged, []);
    assert.equal(cancelled, true);
    assert.equal(request.body.locked, false);
  });
});

test('the worker silently handles cancellation failure after rejecting oversized bytes', async () => {
  const body = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(MAX_REPORT_BYTES + 1)); },
    cancel() { throw new Error('synthetic cancellation failure'); },
  }, { highWaterMark: 0 });
  await captureReports(async (logged, env) => {
    const request = new Request(endpoint, { method: 'POST', body, duplex: 'half' });
    assert.equal((await worker.fetch(request, env)).status, 413);
    assert.deepEqual(logged, []);
  });
});

test('wiring: first in every page\'s head; only /api/* runs the worker; invocation logs off', () => {
  const layout = source('src/layouts/Layout.astro');
  const head = layout.slice(layout.indexOf('<head>'));
  assert.ok(head.indexOf('errorReportScript(buildStamp)') < head.indexOf('langHeadScript()'), 'before the other head scripts');
  const config = source('wrangler.jsonc');
  assert.match(config, /"main": "worker\/index\.ts"/);
  assert.equal((config.match(/"run_worker_first": \["\/api\/\*"\]/g) || []).length, 2, 'production and preview');
  assert.equal((config.match(/"logs": \{ "invocation_logs": false \}/g) || []).length, 2);
  assert.equal((config.match(/"binding": "ASSETS"/g) || []).length, 2);
  // The worker's entry exports its handler and nothing else: the runtime
  // reads each export of the entry as a handler (a constant stops it).
  const entry = source('worker/index.ts');
  assert.deepEqual(entry.match(/^export .*/gm), ['export default {']);
});
