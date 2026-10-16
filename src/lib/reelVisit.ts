// ── The opening film on a second view, and the way back to the globe ──
// The film (src/components/home/OpeningFilm.tsx) plays once. A later
// homepage load in the same tab — back from /about or a story, the wordmark
// from another page, the browser's back button, a reload — skips it.
//
// Remembered across visits (owner, 2026-10-16: 对 记住看过的人): the film seen
// and the pass torn are also kept in localStorage (the same keys, and the
// place in hand beside them — nothing else), so a reader who comes back in a
// new tab, another day, waits for neither: no film, and once he has torn the
// pass, straight on the globe with the place he left in hand, as the way
// back in the same session already does (below). Before, a new tab and a
// reload before the tear played the film again: film, pass, tear and
// descent, about 10 s (14 s on a slow line) before the map. The opening can
// still be seen again, quietly: `/?film=1` plays it from the start (and the
// review's `?filmT=` seek plays it too), on the entrance and a new pass.
//
// A reader who came in on a story's own page (/works/<slug>/, a shared
// link) and goes home from it — its Back, the wordmark — lands on the globe
// with THAT place in hand, no film and no pass (the story page marks the
// place it stands for: <meta name="rx:place">). The rest of his session goes
// on from there, as if he had come in by the pass.
//
// Where such a later load opens (owner, 2026-09-30: 从其他地区回到home的时候，
// 直接回到地球处，不需要再一次撕开机票了): once the reader has torn the boarding
// pass in this tab's session (PASS_TORN_KEY, set by the tear), straight on
// the explorer — the globe, the place last in hand with its cover up
// (EXPLORER_PLACE_KEY, kept by HomePage), else nothing in hand — under a
// short veil that lifts once the map is still with its tiles in: no film, no
// pass, no tear, no descent (`homeOpening`: data-home="explorer" on <html>).
// Before the tear it opens on the first screen (the entrance's opening words
// and the pass, EntranceIntro). The film asked for (`?film=1`) opens on the
// entrance and a new pass: the journey from the start (the owner's way to
// review it, which a reload used to be; the film lands its words on the
// entrance).
//
// The decision is made before the first paint and written on <html>:
// data-reel="skip" (no film), or data-reel="reel" with data-opening (the
// film plays; CSS shows its fixed layer and holds the first screen's
// entrance under it) — by index.astro's head script on a full load, and by
// Layout's ClientRouter listener (astro:before-swap, on the incoming
// document) on an in-site arrival. OpeningFilm and HomePage read it at mount.
//
// The film lies OVER the page (a fixed layer) and takes no room on it, so a
// saved scroll position means the same place with or without it. Only a
// position saved under the old scroll-pinned reel (history entries that
// carry `reelOffset`) is moved back by that offset, once. A full load that
// would restore a position below the first screen (a reload deep in the
// archive) skips the film: the reader keeps his place.
//
// Everything here is pure; the inline scripts are built from these very
// functions (their source text), so scripts/reel-visit.test.mjs holds the
// shipped decision to account.

// Each flag is kept twice under one key: in sessionStorage (this tab's
// session) and in localStorage (remembered across visits). localStorage
// holds these three and nothing else.
/** The film has been on screen (seen, or skipped). */
export const REEL_SEEN_KEY = 'rx:reel-seen';
/** The boarding pass has been torn. */
export const PASS_TORN_KEY = 'rx:pass-torn';
/** The explorer's place in hand as the reader left it ('' for none). */
export const EXPLORER_PLACE_KEY = 'rx:explorer-place';
/** A story page's own mark: the place it stands for (a collection's id). */
export const STORY_PLACE_META = 'rx:place';

export type ReelPlan = 'play' | 'skip';

/** Play or skip the film. `seen`: the flag in sessionStorage (the film has
 *  been on screen in this tab's session). `navigation`: the full load's
 *  PerformanceNavigationTiming type ('navigate' | 'reload' | 'back_forward' |
 *  'prerender'), or a ClientRouter arrival's navigationType ('push' |
 *  'replace' | 'traverse'). `firstEntry`: the tab's history holds only this
 *  page (a new tab, even one that was handed its opener's session).
 *  `remembered`: the flag in localStorage (seen on an earlier visit).
 *  `asked`: the address asks for the film (`filmAsked`). */
export function reelPlan(seen: boolean, navigation: string, firstEntry: boolean, remembered = false, asked = false): ReelPlan {
  // Asked for: the film — but not on a step back through history (the entry
  // still carries the query it was opened with).
  if (asked && navigation !== 'back_forward' && navigation !== 'traverse') return 'play';
  // Seen on an earlier visit: never again unasked, in any tab, on any load.
  if (remembered) return 'skip';
  if (!seen) return 'play';
  // Seen in this session: a reload is no first view either (it used to play
  // the film again: the owner's review, now `?film=1`).
  if (navigation === 'reload') return 'skip';
  if (navigation === 'back_forward' || navigation === 'traverse') return 'skip';
  if (navigation === 'navigate' || navigation === 'push' || navigation === 'replace') return firstEntry ? 'play' : 'skip';
  return 'play';
}

/** The address asks for the film: `?film=1` (the quiet way to see the
 *  opening again) or the review's `?filmT=<s>` seek. Self-contained: the
 *  inline scripts carry its source. */
export function filmAsked(search: string): boolean {
  return /[?&](?:film=1(?:&|$)|filmT=)/.test(search || '');
}

/** The place a story page stands for (its <meta name="rx:place">), or null
 *  on any other page. Self-contained: the inline scripts carry its source. */
export function storyPlace(doc: { querySelector: (selector: string) => { getAttribute: (name: string) => string | null } | null } | null | undefined): string | null {
  var meta = doc && doc.querySelector('meta[name="rx:place"]');
  var id = meta ? meta.getAttribute('content') : null;
  return id ? id : null;
}

/** A history entry's scroll, as this page lays out now: an entry saved under
 *  the old scroll-pinned reel had the reel's length above the first screen. */
export function restoredScroll(scrollY: number, reelOffset: unknown): number {
  var offset = typeof reelOffset === 'number' && reelOffset > 0 ? reelOffset : 0;
  return Math.max(0, Math.round(scrollY - offset));
}

/** A restored position this far down (a share of the viewport) is a reader
 *  going back into the archive, not an arrival: no film. */
export const DEEP_RESTORE = 0.5;

export type HomeOpening = 'entrance' | 'explorer';

/** Where a homepage load opens: on the entrance (the opening words and the
 *  pass) or straight on the explorer — only when the film does not play and
 *  the pass has been torn (in this session, or remembered). */
export function homeOpening(plan: ReelPlan, torn: boolean): HomeOpening {
  return plan === 'skip' && torn ? 'explorer' : 'entrance';
}

/** The place to restore: the one kept, if it is still one of the explorer's
 *  (`order`), else none. */
export function restoredPlace(kept: string | null | undefined, order: readonly string[]): string | null {
  return kept && order.includes(kept) ? kept : null;
}

/** Keep a value both ways: for this tab's session and remembered. Each store
 *  on its own: one denied (a private window may) leaves the other. */
function keep(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Denied: the session's own way back is lost; the memory may hold.
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    // Denied: nothing is remembered; a new visit starts from the film.
  }
}

/** The pass is torn (the reader is on the way to the globe). */
export function markPassTorn() {
  keep(PASS_TORN_KEY, '1');
}

/** Keep the explorer's place in hand (null: nothing in hand). */
export function keepExplorerPlace(id: string | null) {
  keep(EXPLORER_PLACE_KEY, id ?? '');
}

/** The place kept, raw (null: none): this session's, else the one
 *  remembered from the last visit. */
export function keptExplorerPlace(): string | null {
  try {
    const session = sessionStorage.getItem(EXPLORER_PLACE_KEY);
    if (session !== null) return session || null;
  } catch {
    // Denied: the memory, if any.
  }
  try {
    return localStorage.getItem(EXPLORER_PLACE_KEY) || null;
  } catch {
    return null;
  }
}

/** Mark the film as seen (this session, and remembered). */
export function markReelSeen() {
  keep(REEL_SEEN_KEY, '1');
}

const source = () =>
  `var REEL_SEEN_KEY=${JSON.stringify(REEL_SEEN_KEY)};` +
  `var PASS_TORN_KEY=${JSON.stringify(PASS_TORN_KEY)};` +
  `var EXPLORER_PLACE_KEY=${JSON.stringify(EXPLORER_PLACE_KEY)};` +
  `var DEEP_RESTORE=${DEEP_RESTORE};` +
  `var reelPlan=${reelPlan.toString()};` +
  `var filmAsked=${filmAsked.toString()};` +
  `var homeOpening=${homeOpening.toString()};` +
  `var restoredScroll=${restoredScroll.toString()};` +
  // A flag in this session; one remembered from an earlier visit.
  "function flag(k){try{return sessionStorage.getItem(k)==='1';}catch(e){return false;}}" +
  "function kept(k){try{return localStorage.getItem(k)==='1';}catch(e){return false;}}";

/** index.astro's <head> script: on a full load, decide before the first
 *  paint. (Astro's router restores history.state.scrollY as its module runs,
 *  after this: an old entry's position is corrected here first.) An in-site
 *  arrival runs it again after the swap, by then decided: it steps aside. */
export function reelHeadScript() {
  return (
    '(function(){' +
    source() +
    'var root=document.documentElement;' +
    "if(document.readyState!=='loading')return;" +
    "var nav='navigate';" +
    "try{var entry=performance.getEntriesByType('navigation')[0];if(entry&&entry.type)nav=entry.type;}catch(e){}" +
    'var plan=reelPlan(flag(REEL_SEEN_KEY),nav,history.length<=1,kept(REEL_SEEN_KEY),filmAsked(location.search));' +
    'try{var st=history.state;' +
    "if(st&&typeof st.scrollY==='number'){" +
    'var y=restoredScroll(st.scrollY,st.reelOffset);' +
    "if(y!==st.scrollY||typeof st.reelOffset==='number'){var next=Object.assign({},st,{scrollY:y});delete next.reelOffset;history.replaceState(next,'');}" +
    "if(plan==='play'&&y>innerHeight*DEEP_RESTORE)plan='skip';" +
    '}}catch(e){}' +
    "root.setAttribute('data-reel',plan==='skip'?'skip':'reel');" +
    "if(plan==='play')root.setAttribute('data-opening','');" +
    "if(homeOpening(plan,flag(PASS_TORN_KEY)||kept(PASS_TORN_KEY))==='explorer')root.setAttribute('data-home','explorer');" +
    '})();'
  );
}

/** Layout's script (every page): on an in-site arrival at the homepage,
 *  decide on the incoming document before it is swapped in. From a story's
 *  own page (the page being left carries its place, STORY_PLACE_META) the
 *  homepage opens on the globe with that place in hand, and the session goes
 *  on as if the reader had come in by the pass. */
export function reelRouterScript() {
  return (
    '(function(){' +
    source() +
    `var storyPlace=${storyPlace.toString()};` +
    'function url(v){try{return new URL(v,location.origin);}catch(e){return location;}}' +
    "document.addEventListener('astro:before-swap',function(e){" +
    "if(!e||!e.newDocument||url(e.to).pathname!=='/')return;" +
    'var el=e.newDocument.documentElement;' +
    'var story=storyPlace(document);' +
    'if(story){' +
    "try{sessionStorage.setItem(REEL_SEEN_KEY,'1');sessionStorage.setItem(PASS_TORN_KEY,'1');sessionStorage.setItem(EXPLORER_PLACE_KEY,story);}catch(err){}" +
    "el.setAttribute('data-reel','skip');" +
    "el.setAttribute('data-home','explorer');" +
    'return;}' +
    'var plan=reelPlan(flag(REEL_SEEN_KEY),e.navigationType,false,kept(REEL_SEEN_KEY),filmAsked(url(e.to).search));' +
    "el.setAttribute('data-reel',plan==='skip'?'skip':'reel');" +
    "if(plan==='play')el.setAttribute('data-opening','');" +
    "if(homeOpening(plan,flag(PASS_TORN_KEY)||kept(PASS_TORN_KEY))==='explorer')el.setAttribute('data-home','explorer');" +
    '});' +
    '})();'
  );
}
