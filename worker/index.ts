// ── The site's one bit of server: a page's own error report ──
// The site is static: every request is the build's own file (the assets
// binding), except /api/* — wrangler.jsonc `run_worker_first` sends only
// those here, so the pages are served exactly as before, without this code.
//
// /api/client-error takes what a page's head script (src/lib/errorReport.ts)
// sends when something throws in a reader's browser — the owner, 2026-10-06:
// 手机浏览开场动画的时候有时候会卡顿或者报错, on a phone we cannot hold — and
// writes it to the worker's log (Workers Logs: the dashboard, or `wrangler
// tail`). Only what the report itself names, each field clipped: the error's
// message, where it was thrown, its first stack lines, the page's path, the
// browser's user agent, the window's size and the language. No address, no
// cookie, no query string; invocation logs are off (wrangler.jsonc), so
// nothing about the request is kept but this line.

// The report's reading (./clientError.ts) is a module of its own: this file,
// the worker's entry, exports its handler and nothing else — the Workers
// runtime reads every export of the entry as a handler, and a constant there
// stops it starting at all (`wrangler dev`: "Incorrect type for map entry
// 'MAX_REPORT_BYTES'").
import { readReportBody, reportLine } from './clientError.ts';

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/client-error') {
      if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
      const body = await readReportBody(request);
      if (body.kind === 'oversized') return new Response(null, { status: 413 });
      const line = body.kind === 'report' ? reportLine(body.raw) : null;
      if (line) console.log(line);
      return new Response(null, { status: 204 });
    }
    if (url.pathname.startsWith('/api/')) return new Response(null, { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
