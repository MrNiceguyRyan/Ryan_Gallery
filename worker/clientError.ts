/** Maximum byte length retained for an accepted report. */
export const MAX_REPORT_BYTES = 4096;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : undefined);

/** The line written to the log for a report (or null: not a report). */
export function reportLine(raw: string): string | null {
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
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

type ReportBody =
  | { kind: 'report'; raw: string }
  | { kind: 'oversized' }
  | { kind: 'unreadable' };

/** Bound the bytes retained from a request, even when its length is unknown. */
export async function readReportBody(request: Request): Promise<ReportBody> {
  const cancelBody = () => { void request.body?.cancel().catch(() => {}); };
  if (request.signal.aborted) {
    cancelBody();
    return { kind: 'unreadable' };
  }
  const length = request.headers.get('content-length');
  if (length !== null && /^\d+$/.test(length) && Number(length) > MAX_REPORT_BYTES) {
    cancelBody();
    return { kind: 'oversized' };
  }
  if (!request.body) return { kind: 'report', raw: '' };

  const reader = request.body.getReader();
  // Cancellation can fail if the source has already errored; it must never log.
  const cancel = () => { void reader.cancel().catch(() => {}); };
  request.signal.addEventListener('abort', cancel, { once: true });
  try {
    const bytes = new Uint8Array(MAX_REPORT_BYTES);
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (request.signal.aborted) return { kind: 'unreadable' };
      if (done) break;
      if (value.byteLength > MAX_REPORT_BYTES - size) {
        cancel();
        return { kind: 'oversized' };
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    return { kind: 'report', raw: new TextDecoder().decode(bytes.subarray(0, size)) };
  } catch {
    cancel();
    return { kind: 'unreadable' };
  } finally {
    request.signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
