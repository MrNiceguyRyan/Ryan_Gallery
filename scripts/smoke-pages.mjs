#!/usr/bin/env node
// Smoke-test every page of a built or deployed site in a headless Chrome
// already listening on a DevTools port: each page at a desktop and a phone
// size — page exceptions, console errors, horizontal overflow, the build
// stamp. Not part of test:regression (it needs a browser and a server).
//
//   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
//     --remote-debugging-port=9912 --user-data-dir=/tmp/smoke-chrome about:blank &
//   node scripts/smoke-pages.mjs 9912 https://preview.ryanxugallery.com
//
// Prints one JSON array; exits 1 if any page has an error or overflows.
const [port, base] = [process.argv[2], (process.argv[3] || '').replace(/\/$/, '')];
if (!port || !base) {
  console.error('usage: node scripts/smoke-pages.mjs <devtools-port> <base-url>');
  process.exit(2);
}
const PAGES = ['/', '/about/', '/notes/', '/travel/', '/works/miami/', '/nope'];
const SIZES = [
  [1728, 1000, 2, false],
  [390, 844, 3, true],
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const out = [];
for (const [w, h, dpr, mobile] of SIZES) {
  for (const path of PAGES) {
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
    let id = 0;
    const pending = new Map();
    const errors = [];
    ws.addEventListener('message', (event) => {
      const m = JSON.parse(event.data);
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m.result);
        pending.delete(m.id);
        return;
      }
      if (m.method === 'Runtime.exceptionThrown') errors.push(`EXC ${(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 200)}`);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`ERR ${m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200)}`);
    });
    const send = (method, params = {}) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile });
    if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await send('Page.navigate', { url: base + path });
    await sleep(7000);
    const over = await evaluate('document.documentElement.scrollWidth - innerWidth');
    const stamp = await evaluate('(document.documentElement.outerHTML.match(/buildStamp = "([^"]*)"/) || [])[1] || ""');
    out.push({ path, w, over, stamp, errors });
    ws.close();
    await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
}
console.log(JSON.stringify(out));
process.exit(out.some((r) => r.errors.length || r.over > 0) ? 1 : 0);
