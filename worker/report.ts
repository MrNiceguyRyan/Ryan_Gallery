// A page's own error report, as read by the worker (worker/index.ts): only
// what the report itself names, each field clipped.

/** The most of a report that is read. */
export const MAX_REPORT_BYTES = 4096;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : undefined);

/** The line written to the log for a report (or null: not a report). */
export function reportLine(raw: string): string | null {
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw.slice(0, MAX_REPORT_BYTES));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    body = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const msg = text(body.msg, 300);
  if (!msg) return null;
  return JSON.stringify({
    kind: 'client-error',
    msg,
    at: text(body.at, 200),
    stack: text(body.stack, 1200),
    page: text(body.page, 120),
    lang: text(body.lang, 8),
    ua: text(body.ua, 220),
    vw: num(body.vw),
    vh: num(body.vh),
    dpr: num(body.dpr),
    t: num(body.t),
    build: text(body.build, 24),
  });
}
