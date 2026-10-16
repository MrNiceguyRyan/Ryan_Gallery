// Run offline: node --experimental-strip-types --test scripts/layer-history.test.mjs
//
// Back closes what is open (wf50, the phone audit's worst finding: Back from
// inside an open story left the site). A story, the photo viewer and the
// places panel are history entries on their page (src/lib/layerHistory.ts);
// Layout's inline popstate guard hands every popstate to that module before
// Astro's ClientRouter sees it, and a traversal between one page's own
// entries never reaches the router (it would fetch the page in again).
// Held here: the pure rules, the runtime against a stand-in history that
// behaves as a browser's does (entries, a cursor, an async popstate), and
// the wiring in the page.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// ── A browser's history, small: entries with state and address, a cursor,
// pushState truncating what is ahead, go() traversing later with a popstate
// whose listeners run capture-first, as Layout's guard and the router's
// listener do. ──
function makeBrowser(start = { path: '/', state: { index: 1, scrollX: 0, scrollY: 0 } }) {
  const entries = [{ path: '/about/', state: { index: 0, scrollX: 0, scrollY: 0 } }, { path: start.path, state: start.state }];
  let at = 1;
  const listeners = [];
  const routerSaw = [];
  const queue = [];
  const location = {
    get pathname() { return entries[at].path; },
    get href() { return `https://x.test${entries[at].path}`; },
  };
  const history = {
    get state() { return entries[at].state; },
    get length() { return entries.length; },
    pushState(state, _title, url) {
      entries.splice(at + 1);
      entries.push({ path: url ? new URL(url, 'https://x.test').pathname : entries[at].path, state: structuredClone(state) });
      at = entries.length - 1;
    },
    replaceState(state, _title, url) {
      entries[at] = { path: url ? new URL(url, 'https://x.test').pathname : entries[at].path, state: structuredClone(state) };
    },
    go(delta) { queue.push(delta); },
    back() { queue.push(-1); },
  };
  const window = {
    location,
    history,
    addEventListener(type, fn, capture) { if (type === 'popstate') listeners.push({ fn, capture: !!capture }); },
  };
  const document = { addEventListener() {} };
  // The guard, as Layout writes it (capture, registered before the router).
  window.addEventListener('popstate', (e) => {
    const take = window.__rxLayerPop;
    if (typeof take === 'function' && take(e) === true) e.stopImmediatePropagation();
  }, true);
  // The router's listener (non-capture), recording what it was handed.
  window.addEventListener('popstate', (e) => { routerSaw.push(e.state); });
  function traverse(delta) {
    const next = at + delta;
    if (next < 0 || next >= entries.length) return;
    at = next;
    const event = { state: entries[at].state, stopped: false, stopImmediatePropagation() { this.stopped = true; } };
    for (const listener of [...listeners.filter((l) => l.capture), ...listeners.filter((l) => !l.capture)]) {
      if (event.stopped) break;
      listener.fn(event);
    }
  }
  return {
    window, document, history, entries, routerSaw,
    get at() { return at; },
    /** The browser's own Back / Forward. */
    back() { traverse(-1); },
    forward() { traverse(1); },
    /** Let traversals asked for by script land (they are async). */
    settle() { while (queue.length) traverse(queue.shift()); },
  };
}

async function loadRuntime(browser) {
  globalThis.window = browser.window;
  globalThis.document = browser.document;
  globalThis.history = browser.history;
  // A fresh module per browser (the module keeps its page's state).
  return import(`../src/lib/layerHistory.ts?${Math.random()}`);
}

test('pure: an entry is this page\'s by the router\'s index and its address (or the page that made it)', async () => {
  const { ownsEntry, withLayer, withReplaced, withoutLayers, stepsBack, layersOf, posOf, normPath, storyPath } = await import('../src/lib/layerHistory.ts');
  const home = { path: '/', index: 3 };
  assert.equal(ownsEntry({ index: 3 }, '/', home), true, 'the page itself');
  assert.equal(ownsEntry({ index: 3, rxDoc: '/' }, '/works/miami/', home), true, 'a story\'s address the homepage wrote');
  assert.equal(ownsEntry({ index: 3 }, '/works/miami/', home), false, 'someone else\'s address at our index is not ours');
  assert.equal(ownsEntry({ index: 2 }, '/', home), false, 'another visit (the router\'s)');
  assert.equal(ownsEntry(null, '/', home), false);
  assert.equal(ownsEntry({ index: 1, rxDoc: '/' }, '/works/miami/', { path: '/works/miami', index: 1 }), true, 'a reloaded story page owns the entries at its address');
  const s1 = withLayer({ index: 3, scrollX: 0, scrollY: 0 }, { k: 'story', id: 'a', slug: 'miami' }, '/');
  assert.deepEqual(s1, { index: 3, scrollX: 0, scrollY: 0, rxLayers: [{ k: 'story', id: 'a', slug: 'miami' }], rxPos: 1, rxDoc: '/' }, 'the router\'s fields kept, its index above all');
  const s2 = withLayer(s1, { k: 'frame', i: 4 }, '/');
  assert.equal(posOf(s2), 2);
  assert.equal(stepsBack(layersOf(s2), 'story'), 2, 'closing the story steps back over the viewer too');
  assert.equal(stepsBack(layersOf(s2), 'frame'), 1);
  assert.equal(stepsBack(layersOf(s2), 'panel'), 0);
  assert.deepEqual(layersOf(withReplaced(s2, 'frame', { k: 'frame', i: 7 })), [{ k: 'story', id: 'a', slug: 'miami' }, { k: 'frame', i: 7 }]);
  assert.equal(withReplaced(s1, 'panel', { k: 'panel' }), null);
  assert.deepEqual(withoutLayers(s2), { index: 3, scrollX: 0, scrollY: 0, rxPos: 2, rxDoc: '/' }, 'stripped, it keeps its place');
  assert.equal(normPath('/works/miami/'), '/works/miami');
  assert.equal(normPath('/'), '/');
  assert.equal(storyPath('new-york-stories'), '/works/new-york-stories/', 'the folder address (no 307 hop on a reload)');
});

test('runtime: Back closes the top layer, then the next, and never reaches the router; Forward opens again', async () => {
  const browser = makeBrowser();
  const lh = await loadRuntime(browser);
  const shown = { panel: false, story: null, frame: null };
  const unsubscribe = lh.subscribeLayers((layers) => {
    const want = {
      panel: layers.some((l) => l.k === 'panel'),
      story: layers.find((l) => l.k === 'story')?.slug ?? null,
      frame: layers.find((l) => l.k === 'frame')?.i ?? null,
    };
    const changed = JSON.stringify(want) !== JSON.stringify(shown);
    Object.assign(shown, want);
    return changed;
  });
  // panel → contact sheet frame → story + viewer
  lh.pushLayer({ k: 'panel' }); shown.panel = true;
  lh.pushLayer({ k: 'story', id: 'a', slug: 'miami' }, '/works/miami/'); shown.story = 'miami';
  lh.pushLayer({ k: 'frame', i: 3 }); shown.frame = 3;
  assert.equal(browser.window.location.pathname, '/works/miami/', 'the address bar is the story\'s own page');
  assert.equal(browser.history.state.index, 1, 'every layer entry keeps the page\'s router index');
  browser.back();
  assert.deepEqual(shown, { panel: true, story: 'miami', frame: null }, 'Back: the viewer');
  browser.back();
  assert.deepEqual(shown, { panel: true, story: null, frame: null }, 'Back: the story');
  browser.back();
  assert.deepEqual(shown, { panel: false, story: null, frame: null }, 'Back: the panel');
  assert.deepEqual(browser.routerSaw, [], 'the router never saw one of them');
  browser.forward();
  browser.forward();
  assert.deepEqual(shown, { panel: true, story: 'miami', frame: null }, 'Forward opens them again');
  browser.back();
  browser.back();
  browser.back();
  assert.equal(browser.window.location.pathname, '/about/', 'past the page: the previous page');
  assert.equal(browser.routerSaw.length, 1, 'that one is the router\'s');
  unsubscribe();
});

test('runtime: a close in the page steps back over its entry (no dead entry), even straight after an open', async () => {
  const browser = makeBrowser();
  const lh = await loadRuntime(browser);
  let applied = 0;
  lh.subscribeLayers(() => { applied += 1; return false; });
  lh.pushLayer({ k: 'story', id: 'a', slug: 'miami' }, '/works/miami/');
  lh.pushLayer({ k: 'frame', i: 1 });
  assert.equal(lh.popLayer('frame'), true);
  // Opened again before the step back has landed: waits, then is pushed.
  lh.pushLayer({ k: 'frame', i: 2 });
  browser.settle();
  assert.deepEqual(lh.currentLayers().map((l) => l.k), ['story', 'frame'], 'the reopened viewer has its entry');
  assert.equal(lh.currentLayers()[1].i, 2);
  assert.equal(lh.popLayer('story'), true, 'the story closes over the viewer: two steps');
  browser.settle();
  assert.equal(browser.at, 1, 'back on the page\'s own entry');
  assert.equal(browser.window.location.pathname, '/');
  assert.equal(applied, 0, 'a step the page took itself is bookkeeping: nothing applied');
  assert.deepEqual(browser.routerSaw, []);
  // Opened and closed before an earlier step landed: never made at all.
  lh.pushLayer({ k: 'panel' });
  lh.popLayer('panel');
  lh.pushLayer({ k: 'panel' });
  lh.popLayer('panel');
  browser.settle();
  assert.equal(browser.at, 1);
  assert.equal(browser.entries.length, 3, 'the history holds no dead panel entry beyond the forward one');
});

test('runtime: a Back that lands on an entry with nothing to close steps on, the same way', async () => {
  const browser = makeBrowser();
  const lh = await loadRuntime(browser);
  lh.subscribeLayers(() => false);
  lh.pushLayer({ k: 'panel' });
  // The page put its layer away without saying (a path that could not):
  browser.back();
  // Nothing changed at the page's own entry: it went on to the previous page.
  browser.settle();
  assert.equal(browser.window.location.pathname, '/about/');
});

test('runtime: a page arriving on an entry with layers puts it back to the page alone', async () => {
  const browser = makeBrowser({ path: '/', state: { index: 1, rxLayers: [{ k: 'panel' }], rxPos: 1, rxDoc: '/' } });
  const lh = await loadRuntime(browser);
  lh.settleEntry();
  assert.deepEqual(lh.currentLayers(), []);
  assert.equal(browser.history.state.rxPos, 1, 'its place kept');
});

test('wiring: Layout hands popstate to the module first, before ClientRouter', () => {
  const layout = source('src/layouts/Layout.astro');
  const guard = layout.indexOf("window.addEventListener('popstate', function(e) {");
  assert.ok(guard > 0, 'the guard');
  assert.match(layout.slice(guard, guard + 260), /var take = window\.__rxLayerPop;[\s\S]*e\.stopImmediatePropagation\(\);[\s\S]*\}, true\);/, 'capture, and stops the router only when taken');
  const script = layout.lastIndexOf('<script', guard);
  assert.match(layout.slice(script, script + 40), /<script is:inline>/, 'an inline script: it runs before the router\'s module');
  const lib = source('src/lib/layerHistory.ts');
  assert.match(lib, /__rxLayerPop\?: \(event: PopStateEvent\) => boolean \}\)\.__rxLayerPop = takePopstate;/);
  assert.match(lib, /document\.addEventListener\('astro:after-swap', readDoc\);/, 'a page arriving by the router is a new document');
});

test('wiring: the panel, the story and the viewer push on open and step back on close', () => {
  const home = source('src/components/home/HomePage.tsx');
  assert.match(home, /if \(open\) pushLayer\(\{ k: 'panel' \}\);\n\s*else popLayer\('panel'\);/);
  assert.match(home, /if \(!fromHistory\) pushLayer\(storyLayer\(collection\), collection\.slug \? storyPath\(collection\.slug\) : undefined\);/);
  assert.match(home, /const closeCollection = useCallback\(\(\) => \{\n\s*popLayer\('story'\);\n\s*closeStory\(\);/, 'Back button, Esc: one path');
  assert.match(home, /replaceLayer\('story', storyLayer\(collection\)/, 'a turn keeps the entry, at the next story\'s address');
  assert.match(home, /settleEntry\(\);\n\s*return subscribeLayers/);
  assert.match(home, /const leave = useCallback\(\(\) => \{\n\s*openPanel\(false\);/, 'every way the panel goes steps back');
  const story = source('src/components/home/MagazineLayout.tsx');
  assert.match(story, /if \(lightboxIndexRef\.current === null\) pushLayer\(\{ k: 'frame', i: index \}\);/);
  assert.match(story, /if \(lightboxIndexRef\.current !== null\) popLayer\('frame'\);/);
  assert.match(story, /onClose=\{closeLightbox\}/, 'the viewer\'s ✕, Esc and its pull all close through it');
  assert.doesNotMatch(story, /onClose=\{\(\) => setLightboxIndex\(null\)\}/);
  const works = source('src/components/works/WorkStory.tsx');
  assert.match(works, /const homeEntry = typeof window\.history\.state\?\.rxDoc === 'string';/, 'a reloaded story address goes back to the homepage behind it');
});
