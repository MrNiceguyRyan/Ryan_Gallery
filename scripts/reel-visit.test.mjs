// Run offline: node --experimental-strip-types --test scripts/reel-visit.test.mjs
//
// The opening film on a second view (src/lib/reelVisit.ts): the decision
// (seen flags — this session's and the one remembered — + navigation type +
// the address's ask → play | skip), a restored position below the first
// screen (no film), an old entry saved under the scroll-pinned reel (moved
// back by its offset, once), the memory across visits (localStorage: the
// three keys and nothing else), the way home from a story's own page, and
// the two inline scripts built from those very functions — index.astro's
// <head> script and Layout's ClientRouter listener — run in a sandbox with
// the browser's pieces mocked.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundled = await build({
  entryPoints: [fileURLToPath(new URL('../src/lib/reelVisit.ts', import.meta.url))],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'neutral',
});
const V = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

test('the decision: a first view plays; once seen — this session or remembered — no load plays it unasked', () => {
  const cases = [
    // seen, navigation, firstEntry → plan
    [false, 'navigate', false, 'play'],
    [false, 'back_forward', false, 'play'],
    [false, 'push', false, 'play'],
    [false, 'traverse', false, 'play'],
    [false, 'reload', false, 'play'],
    // A reload used to play it again (the owner's review): now `?film=1`.
    [true, 'reload', false, 'skip'],
    [true, 'reload', true, 'skip'],
    [true, 'navigate', false, 'skip'],
    [true, 'navigate', true, 'play'],
    [true, 'back_forward', false, 'skip'],
    [true, 'back_forward', true, 'skip'],
    [true, 'push', false, 'skip'],
    [true, 'replace', false, 'skip'],
    [true, 'traverse', false, 'skip'],
    [true, 'prerender', false, 'play'],
    [true, 'something-new', false, 'play'],
  ];
  for (const [seen, nav, first, plan] of cases) assert.equal(V.reelPlan(seen, nav, first), plan, `${seen} ${nav} ${first}`);
  // Remembered from an earlier visit: skipped on every load, a new tab too.
  for (const nav of ['navigate', 'reload', 'back_forward', 'push', 'replace', 'traverse', 'prerender', 'something-new']) {
    for (const first of [false, true]) assert.equal(V.reelPlan(false, nav, first, true), 'skip', `remembered ${nav} ${first}`);
  }
  // Asked for by the address: the film — but a step back through history
  // keeps the entry's query and is not an ask.
  for (const nav of ['navigate', 'reload', 'push', 'replace', 'prerender']) {
    assert.equal(V.reelPlan(true, nav, false, true, true), 'play', `asked ${nav}`);
  }
  assert.equal(V.reelPlan(true, 'back_forward', false, true, true), 'skip');
  assert.equal(V.reelPlan(true, 'traverse', false, true, true), 'skip');
});

test('the ask: ?film=1 and the review seek ?filmT= ask for the film; nothing else does', () => {
  for (const s of ['?film=1', '?a=b&film=1', '?film=1&x=2', '?filmT=2.5', '?x=1&filmT=0']) assert.equal(V.filmAsked(s), true, s);
  for (const s of ['', '?', '?film=0', '?film=10', '?films=1', '?place=miami', '#film=1', undefined]) assert.equal(V.filmAsked(s), false, String(s));
});

test('a saved scroll: the same place on the page (the film takes no room); an old reel entry moves back by its offset', () => {
  assert.equal(V.restoredScroll(1500, undefined), 1500);
  assert.equal(V.restoredScroll(1500, 0), 1500);
  assert.equal(V.restoredScroll(5400, 3900), 1500);
  assert.equal(V.restoredScroll(1200, 3900), 0, 'inside the old film: the first screen');
  assert.equal(V.restoredScroll(800, 'x'), 800);
});

// Storage for a sandbox or for the module's own helpers: `fail` throws on
// every call (a store denied).
function store(init = {}, fail = false) {
  const data = new Map(Object.entries(init).filter(([, v]) => v != null));
  const guard = () => {
    if (fail) throw new Error('denied');
  };
  return {
    data,
    getItem(k) {
      guard();
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      guard();
      data.set(k, String(v));
    },
  };
}

// A sandbox with just enough of a browser for the inline scripts.
function sandbox({
  readyState = 'loading',
  seen = null,
  torn = null,
  remembered = null,
  keptTorn = null,
  nav = 'navigate',
  histLength = 3,
  state = null,
  height = 1000,
  search = '',
  storageThrows = false,
  localThrows = storageThrows,
  storyMeta = null,
} = {}) {
  const attrs = {};
  const listeners = {};
  const replaced = [];
  const history = {
    length: histLength,
    state,
    replaceState(next) {
      replaced.push(next);
      this.state = next;
    },
  };
  const sessionStorage = store({ [V.REEL_SEEN_KEY]: seen, [V.PASS_TORN_KEY]: torn }, storageThrows);
  const localStorage = store({ [V.REEL_SEEN_KEY]: remembered, [V.PASS_TORN_KEY]: keptTorn }, localThrows);
  const ctx = {
    document: {
      readyState,
      documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: (k) => attrs[k] },
      addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
      // The page being left: a story's own page carries its place.
      querySelector: (sel) => (sel === `meta[name="${V.STORY_PLACE_META}"]` && storyMeta != null ? { getAttribute: (n) => (n === 'content' ? storyMeta : null) } : null),
    },
    performance: { getEntriesByType: () => [{ type: nav }] },
    history,
    sessionStorage,
    localStorage,
    innerHeight: height,
    location: { pathname: '/', origin: 'http://site', search },
    URL,
    Object,
    Math,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  return { ctx, attrs, listeners, replaced, sessionStorage, localStorage };
}
const plain = (o) => JSON.parse(JSON.stringify(o));
const HEAD = V.reelHeadScript();

test('the head script: decides before the first paint on a full load', () => {
  const run = (opts) => {
    const box = sandbox(opts);
    vm.runInContext(HEAD, box.ctx);
    return box.attrs;
  };
  assert.deepEqual(plain(run({})), { 'data-reel': 'reel', 'data-opening': '' }, 'first view: the film');
  assert.deepEqual(plain(run({ seen: '1', nav: 'navigate' })), { 'data-reel': 'skip' }, 'a later view');
  assert.deepEqual(plain(run({ seen: '1', nav: 'back_forward' })), { 'data-reel': 'skip' }, 'back');
  assert.deepEqual(plain(run({ seen: '1', nav: 'reload' })), { 'data-reel': 'skip' }, 'a reload, once seen: no film');
  assert.equal(run({ seen: '1', nav: 'navigate', histLength: 1 })['data-opening'], '', 'a new tab, nothing remembered');
  assert.equal(run({ seen: '1', storageThrows: true })['data-opening'], '', 'storage denied: the film');
  // An in-site arrival runs it again after the swap (Layout decided): it
  // steps aside.
  assert.deepEqual(plain(run({ seen: '1', readyState: 'complete' })), {});
});

test('the head script: a position restored below the first screen skips the film; at the top it plays', () => {
  const run = (opts) => {
    const box = sandbox(opts);
    vm.runInContext(HEAD, box.ctx);
    return box;
  };
  // Deep in the archive on a first view's load: the reader keeps his place.
  let box = run({ nav: 'reload', state: { index: 1, scrollX: 0, scrollY: 4200 } });
  assert.equal(box.attrs['data-reel'], 'skip');
  assert.equal(box.attrs['data-opening'], undefined);
  // On the first screen (or just under it): the film.
  box = run({ nav: 'reload', state: { index: 1, scrollX: 0, scrollY: 0 } });
  assert.equal(box.attrs['data-opening'], '');
  box = run({ nav: 'reload', state: { index: 1, scrollX: 0, scrollY: 420 } });
  assert.equal(box.attrs['data-opening'], '');
  // Nothing to correct: history is left alone.
  assert.equal(box.replaced.length, 0);
});

test('the head script: an entry saved under the old reel is moved back by its offset, once', () => {
  let box = sandbox({ seen: '1', nav: 'back_forward', state: { index: 2, scrollX: 0, scrollY: 5400, reelOffset: 3900 } });
  vm.runInContext(HEAD, box.ctx);
  assert.deepEqual(plain(box.ctx.history.state), { index: 2, scrollX: 0, scrollY: 1500 });
  // Saved on the old reel's first screen, reloaded: the top, and the film.
  box = sandbox({ nav: 'reload', state: { index: 1, scrollX: 0, scrollY: 3900, reelOffset: 3900 } });
  vm.runInContext(HEAD, box.ctx);
  assert.equal(box.ctx.history.state.scrollY, 0);
  assert.equal(box.attrs['data-opening'], '');
});

test('the router script: an in-site arrival at the homepage decides on the incoming document', () => {
  const box = sandbox({ readyState: 'complete', seen: '1' });
  vm.runInContext(V.reelRouterScript(), box.ctx);
  const swap = (target, to, navigationType) => {
    const incoming = {};
    const e = { to: new URL(to, 'http://site'), navigationType, newDocument: { documentElement: { setAttribute: (k, v) => { incoming[k] = v; } } } };
    target.listeners['astro:before-swap'].forEach((fn) => fn(e));
    return incoming;
  };
  assert.deepEqual(swap(box, '/', 'push'), { 'data-reel': 'skip' }, 'the wordmark');
  assert.deepEqual(swap(box, '/', 'traverse'), { 'data-reel': 'skip' }, 'back');
  assert.deepEqual(swap(box, '/about', 'push'), {}, 'not the homepage');
  const fresh = sandbox({ readyState: 'complete', seen: null });
  vm.runInContext(V.reelRouterScript(), fresh.ctx);
  assert.deepEqual(swap(fresh, '/', 'push'), { 'data-reel': 'reel', 'data-opening': '' }, 'not seen yet: the film');
});

// The router script's arrival at `to`, on a sandbox already set up.
const swapOn = (box, to, navigationType) => {
  const incoming = {};
  const e = { to: new URL(to, 'http://site'), navigationType, newDocument: { documentElement: { setAttribute: (k, v) => { incoming[k] = v; } } } };
  box.listeners['astro:before-swap'].forEach((fn) => fn(e));
  return plain(incoming);
};
const routed = (opts) => {
  const box = sandbox({ readyState: 'complete', ...opts });
  vm.runInContext(V.reelRouterScript(), box.ctx);
  return box;
};
const head = (opts) => {
  const box = sandbox(opts);
  vm.runInContext(HEAD, box.ctx);
  return plain(box.attrs);
};

test('the way back: once the pass is torn, a later view opens on the globe; a new tab with nothing remembered starts from the film', () => {
  // plan × torn → where the page opens.
  assert.equal(V.homeOpening('skip', true), 'explorer');
  assert.equal(V.homeOpening('skip', false), 'entrance', 'not torn yet: the entrance and its pass');
  assert.equal(V.homeOpening('play', true), 'entrance', 'the film plays: it lands on the entrance');
  assert.equal(V.homeOpening('play', false), 'entrance');
  // The place kept, if it is still on the map.
  assert.equal(V.restoredPlace('zion', ['miami', 'zion']), 'zion');
  assert.equal(V.restoredPlace('atlantis', ['miami', 'zion']), null);
  assert.equal(V.restoredPlace('', ['miami']), null);
  assert.equal(V.restoredPlace(null, ['miami']), null);
  // The head script (a full load).
  assert.deepEqual(head({ seen: '1', torn: '1', nav: 'navigate' }), { 'data-reel': 'skip', 'data-home': 'explorer' }, 'the wordmark from a page loaded whole');
  assert.deepEqual(head({ seen: '1', torn: '1', nav: 'back_forward' }), { 'data-reel': 'skip', 'data-home': 'explorer' }, 'Back from another site');
  assert.deepEqual(head({ seen: '1', torn: null, nav: 'back_forward' }), { 'data-reel': 'skip' }, 'not torn: the entrance');
  assert.deepEqual(head({ seen: '1', torn: '1', nav: 'reload' }), { 'data-reel': 'skip', 'data-home': 'explorer' }, 'a reload on the globe: the globe');
  assert.deepEqual(head({ seen: '1', torn: '1', nav: 'navigate', histLength: 1 }), { 'data-reel': 'reel', 'data-opening': '' }, 'a new tab, nothing remembered: its first view');
  assert.deepEqual(head({ seen: '1', torn: '1', storageThrows: true }), { 'data-reel': 'reel', 'data-opening': '' }, 'storage denied: the first view');
  // The router script (an in-site arrival: the nav, a story's way home, Back).
  const box = routed({ seen: '1', torn: '1' });
  assert.deepEqual(swapOn(box, '/', 'push'), { 'data-reel': 'skip', 'data-home': 'explorer' }, 'the wordmark');
  assert.deepEqual(swapOn(box, '/', 'traverse'), { 'data-reel': 'skip', 'data-home': 'explorer' }, 'Back');
  assert.deepEqual(swapOn(box, '/about', 'push'), {}, 'not the homepage');
  assert.deepEqual(swapOn(routed({ seen: '1', torn: null }), '/', 'push'), { 'data-reel': 'skip' }, 'not torn: the entrance');
});

test('remembered (owner, 2026-10-16: 对 记住看过的人): a returning reader in a new tab opens on the globe; ?film=1 plays the opening again', () => {
  // A new tab, another day: nothing in this session, both flags remembered.
  assert.deepEqual(head({ remembered: '1', keptTorn: '1', nav: 'navigate', histLength: 1 }), { 'data-reel': 'skip', 'data-home': 'explorer' }, 'a new tab: the globe');
  assert.deepEqual(head({ remembered: '1', keptTorn: '1', nav: 'reload', histLength: 1 }), { 'data-reel': 'skip', 'data-home': 'explorer' }, 'its reload: the globe');
  // Seen but never torn: no film, the entrance composed and its pass.
  assert.deepEqual(head({ remembered: '1', nav: 'navigate', histLength: 1 }), { 'data-reel': 'skip' }, 'seen, not torn: the entrance');
  assert.deepEqual(head({ remembered: '1', nav: 'reload' }), { 'data-reel': 'skip' }, 'a reload before the tear: no film');
  // The quiet way to see it again: the film, then the entrance and a new pass.
  assert.deepEqual(head({ remembered: '1', keptTorn: '1', search: '?film=1', histLength: 1 }), { 'data-reel': 'reel', 'data-opening': '' }, '?film=1');
  assert.deepEqual(head({ remembered: '1', keptTorn: '1', search: '?filmT=3' }), { 'data-reel': 'reel', 'data-opening': '' }, 'the review seek');
  assert.deepEqual(head({ remembered: '1', keptTorn: '1', search: '?film=1', nav: 'back_forward' }), { 'data-reel': 'skip', 'data-home': 'explorer' }, 'Back to an entry opened with ?film=1: no film');
  // The memory denied (the session still holds): as before.
  assert.deepEqual(head({ seen: '1', torn: '1', remembered: '1', keptTorn: '1', localThrows: true, nav: 'navigate' }), { 'data-reel': 'skip', 'data-home': 'explorer' });
  assert.deepEqual(head({ seen: '1', remembered: '1', localThrows: true, histLength: 1 }), { 'data-reel': 'reel', 'data-opening': '' }, 'nothing remembered: a new tab plays');
  // The router script reads the memory too (a returning reader who opened
  // /about first, then the wordmark).
  assert.deepEqual(swapOn(routed({ remembered: '1', keptTorn: '1' }), '/', 'push'), { 'data-reel': 'skip', 'data-home': 'explorer' });
  assert.deepEqual(swapOn(routed({ remembered: '1' }), '/', 'push'), { 'data-reel': 'skip' });
  assert.deepEqual(swapOn(routed({ remembered: '1', keptTorn: '1' }), '/?film=1', 'push'), { 'data-reel': 'reel', 'data-opening': '' }, 'a link to /?film=1');
  assert.deepEqual(swapOn(routed({ remembered: '1', keptTorn: '1' }), '/?film=1', 'traverse'), { 'data-reel': 'skip', 'data-home': 'explorer' });
});

test("a story's own page, then home (its Back, the wordmark): the globe with that place in hand, no film, no pass", () => {
  assert.equal(V.storyPlace({ querySelector: () => ({ getAttribute: () => 'zion' }) }), 'zion');
  assert.equal(V.storyPlace({ querySelector: () => ({ getAttribute: () => '' }) }), null);
  assert.equal(V.storyPlace({ querySelector: () => null }), null);
  assert.equal(V.storyPlace(null), null);
  // A fresh tab on a shared story link: nothing seen, nothing remembered.
  const box = routed({ storyMeta: 'zion' });
  for (const nav of ['push', 'replace', 'traverse']) {
    assert.deepEqual(swapOn(box, '/', nav), { 'data-reel': 'skip', 'data-home': 'explorer' }, nav);
  }
  // The session goes on as if he had come in by the pass, the place in hand
  // kept for the way back; nothing written to the memory (he has not seen
  // the film).
  assert.equal(box.sessionStorage.getItem(V.REEL_SEEN_KEY), '1');
  assert.equal(box.sessionStorage.getItem(V.PASS_TORN_KEY), '1');
  assert.equal(box.sessionStorage.getItem(V.EXPLORER_PLACE_KEY), 'zion');
  assert.equal(box.localStorage.data.size, 0);
  // Somewhere else than home: nothing.
  assert.deepEqual(swapOn(routed({ storyMeta: 'zion' }), '/about', 'push'), {});
  // Storage denied: still the globe (with nothing in hand).
  assert.deepEqual(swapOn(routed({ storyMeta: 'zion', storageThrows: true }), '/', 'push'), { 'data-reel': 'skip', 'data-home': 'explorer' });
});

test('the memory: the flags and the place kept both ways; localStorage holds these three keys and nothing else', () => {
  const session = store();
  const local = store();
  globalThis.sessionStorage = session;
  globalThis.localStorage = local;
  try {
    V.markReelSeen();
    V.markPassTorn();
    V.keepExplorerPlace('zion');
    for (const s of [session, local]) {
      assert.equal(s.getItem(V.REEL_SEEN_KEY), '1');
      assert.equal(s.getItem(V.PASS_TORN_KEY), '1');
      assert.equal(s.getItem(V.EXPLORER_PLACE_KEY), 'zion');
    }
    assert.deepEqual([...local.data.keys()].sort(), [V.EXPLORER_PLACE_KEY, V.PASS_TORN_KEY, V.REEL_SEEN_KEY].sort());
    assert.equal(V.keptExplorerPlace(), 'zion');
    // Let go of in this session ('' — nothing in hand): the session's word
    // stands over the memory.
    V.keepExplorerPlace(null);
    assert.equal(V.keptExplorerPlace(), null);
    // A new tab: the session is empty, the memory holds the last place.
    globalThis.sessionStorage = store();
    local.setItem(V.EXPLORER_PLACE_KEY, 'miami');
    assert.equal(V.keptExplorerPlace(), 'miami');
    // One store denied: the other still written and read.
    globalThis.sessionStorage = store({}, true);
    V.keepExplorerPlace('page');
    assert.equal(local.getItem(V.EXPLORER_PLACE_KEY), 'page');
    assert.equal(V.keptExplorerPlace(), 'page');
    const sessionOnly = store();
    globalThis.sessionStorage = sessionOnly;
    globalThis.localStorage = store({}, true);
    V.markPassTorn();
    assert.equal(sessionOnly.getItem(V.PASS_TORN_KEY), '1');
    // Both denied: nothing thrown, nothing kept.
    globalThis.sessionStorage = store({}, true);
    assert.doesNotThrow(() => {
      V.markReelSeen();
      V.markPassTorn();
      V.keepExplorerPlace('zion');
    });
    assert.equal(V.keptExplorerPlace(), null);
  } finally {
    delete globalThis.sessionStorage;
    delete globalThis.localStorage;
  }
});
