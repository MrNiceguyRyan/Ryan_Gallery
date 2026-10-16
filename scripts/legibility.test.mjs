// Small things a reader meets (wf50): the small labels' ink reads at 4.5:1
// at their own size, a keyboard ring is the house's lime, the Chinese dek has
// room between its lines, under reduced motion the film's still is the first
// thing painted (no olive page and wordmark first, no empty page after), and
// on /about the nav never sits on the page's own name (its band, once the
// page has moved).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = source('src/styles/global.css');

const channel = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const hex = (h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
const rgba = (s) => {
  const m = /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(s);
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: Number(m[4]) };
};
/** The contrast of an ink at its alpha over a ground. */
function contrast(ink, ground) {
  const { rgb, a } = rgba(ink);
  const mixed = rgb.map((v, i) => v * a + ground[i] * (1 - a));
  const [hi, lo] = [lum(mixed), lum(ground)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** The body of the first rule whose selector line is exactly `selector`. */
function rule(sheet, selector) {
  const at = sheet.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `no rule ${selector}`);
  return sheet.slice(at, sheet.indexOf('}', at));
}

test('the story\'s small labels read at 4.5:1 on its paper (they were 3.8:1)', () => {
  const tokens = rule(css, '.story,\n.story-grow');
  const paper = hex(/--story-paper: (#[0-9a-f]{6});/.exec(tokens)[1]);
  const ink3 = /--story-ink-3: (rgba\([^)]+\));/.exec(tokens)[1];
  assert.ok(contrast(ink3, paper) >= 4.5, `${ink3}: ${contrast(ink3, paper).toFixed(2)}:1`);
  // The labels keep their size and face: only the ink moved.
  const dt = rule(css, '.story-credits dt');
  assert.match(dt, /font-size: 10px;/);
  assert.match(dt, /color: var\(--story-ink-3\);/);
});

test('/travel: the frame ranges read at 4.5:1 on the rail, at 9px still', () => {
  const range = rule(css, '.travel-index__range');
  assert.match(range, /font-size: 9px;/);
  const ink = /color: (rgba\([^)]+\));/.exec(range)[1];
  // The rail's own ground (MapboxMap.tsx: bg-[#30352a]).
  assert.match(source('src/components/MapboxMap.tsx'), /flex h-full min-h-0 flex-col bg-\[#30352a\]/);
  assert.ok(contrast(ink, hex('#30352a')) >= 4.5, `${ink}: ${contrast(ink, hex('#30352a')).toFixed(2)}:1`);
});

test('/travel: the zoom buttons\' keyboard ring is the house\'s lime, not Mapbox\'s blue, and the rail never lies over them', () => {
  // The rail overlaps the map by 48px (lg) and 80px (xl): the buttons stand
  // clear of it (they sat under its fade and under the aside's clicks).
  const map = source('src/components/MapboxMap.tsx');
  assert.match(map, /className="relative z-10 -ml-12 hidden h-full min-h-0 w-\[340px\] flex-col pl-12 lg:flex xl:-ml-20 xl:w-\[420px\] xl:pl-20"/);
  assert.match(css, /@media \(min-width: 1024px\) \{\s*\.atlas-map-workspace \.mapboxgl-ctrl-bottom-right \{ right: 48px; \}\s*\}/);
  assert.match(css, /@media \(min-width: 1280px\) \{\s*\.atlas-map-workspace \.mapboxgl-ctrl-bottom-right \{ right: 80px; \}\s*\}/);
  assert.match(css, /\.atlas-map-workspace \.mapboxgl-ctrl-group button:focus \{\s*box-shadow: none;\s*\}/);
  assert.match(css, /\.atlas-map-workspace \.mapboxgl-ctrl-group button:focus-visible \{\s*outline: 2px solid #d2ff00;\s*outline-offset: -2px;\s*\}/);
});

test('中: the story dek is set at 1.6, and on the map page a soft veil of the ground lies behind it', () => {
  const dek = rule(css, '.story-dek');
  assert.match(dek, /line-height: 1\.28;/, 'the Latin keeps its leading');
  assert.match(dek, /--zh-leading: 1\.6;/);
  // The Chinese line reads its leading from --zh-leading.
  assert.match(css, /\[data-l='zh'\] \{[^}]*line-height: var\(--zh-leading/);
  const veil = css.slice(css.indexOf("html[data-lang='zh'] [data-zh-scope] .story-spread__meta .story-dek::before"));
  assert.match(veil, /^[^}]*z-index: -1;[^}]*pointer-events: none;[^}]*background: var\(--dek-ground\);[^}]*opacity: 0\.6;[^}]*mask-composite: intersect;/);
  // Desktop only, Chinese only (inside a story, the one place 中 reads); the ground's own colour (no darker page).
  const head = css.slice(0, css.indexOf("html[data-lang='zh'] [data-zh-scope] .story-spread__meta .story-dek::before"));
  assert.match(head.slice(head.lastIndexOf('@media')), /^@media \(min-width: 1024px\) \{/);
  assert.match(veil, /--dek-ground: color-mix\(in srgb, var\(--story-spread-paper\) 78%, #0a0a09\);/);
});

test('reduced motion: the still is the first paint — the failsafe keeps its 12 s, the cover is there at the cut', () => {
  const opening = source('src/styles/opening.css');
  const reduce = opening.slice(opening.lastIndexOf('@media (prefers-reduced-motion: reduce) {'));
  // global.css's guard zeroes every animation delay under reduced motion …
  assert.match(css, /animation-delay: 0s !important;/);
  // … but the failsafe is a wait: its 12 s are kept (the pill's own entrance
  // still cuts in at once), so the still is not let through to the page.
  assert.match(opening, /html\[data-opening=''\]:not\(\[data-reel='skip'\]\) \.opening \{\s*animation: of-failsafe 600ms var\(--ease-fade\) 12s both;/);
  assert.match(reduce, /html\[data-opening=''\]:not\(\[data-reel='skip'\]\) \.opening \{ animation-delay: 12s !important; \}/);
  assert.match(reduce, /html\[data-opening=''\]:not\(\[data-reel='skip'\]\) \.of-skip \{ animation-delay: 0s, 12s !important; \}/);
  assert.match(reduce, /html\[data-opening=''\]\[data-reel='reel'\] nav\[data-site-nav\] \{ animation-delay: 12s !important; \}/);
  assert.match(reduce, /html\[data-opening=''\] body \{ background-color: #171b15; \}/);
  // The cover waits under the (opaque) still in values only: shown.
  const entrance = source('src/styles/entrance.css');
  const still = entrance.slice(entrance.indexOf('@media (prefers-reduced-motion: reduce) {'));
  assert.match(still, /\.entrance\[data-compose='wait'\] :is\(\.ec-w, \.ec-p, \.ec-found:not\(\[data-flown\]\)\) \{\s*opacity: 1;/);
  assert.match(still, /\.ec-pass:not\(\[data-assembling\]\) \{\s*visibility: visible;/);
});

test('/about: the nav takes a band once the page has moved, never before', () => {
  const nav = source('src/components/Nav.tsx');
  assert.match(source('src/pages/about.astro'), /<Nav client:load currentPath=\{currentPath\} scrim="scrolled" \/>/);
  // Read from the scroll position, written only on a change; no layout read.
  assert.match(nav, /const next = window\.scrollY > NAV_BAND_SCROLL;\s*if \(next === under\) return;/);
  assert.match(nav, /nav\.toggleAttribute\('data-under', next\)/);
  assert.doesNotMatch(nav, /getBoundingClientRect/);
  // The always-on band (map, notes) is unchanged.
  assert.match(nav, /scrim === true\s*\? 'bg-\[linear-gradient\(180deg,rgba\(40,44,32,0\.96\)_0%,rgba\(40,44,32,0\.84\)_72%,transparent_100%\)\] backdrop-blur-\[2px\]'/);
  // The scrolled band: the page's olive on its own layer, faded; full behind
  // the nav's line (to 72%), feathered only below it.
  const band = rule(css, '.site-nav--band::before');
  assert.match(band, /background: linear-gradient\(180deg, rgba\(40, 44, 32, 0\.98\) 0%, rgba\(40, 44, 32, 0\.98\) 72%, rgba\(40, 44, 32, 0\) 100%\);/);
  assert.match(band, /z-index: -1;/);
  assert.match(band, /opacity: 0;/);
  assert.match(rule(css, '.site-nav--band[data-under]::before'), /opacity: 1;/);
  // The wordmark stays bone on it (no difference blend against the band).
  assert.match(rule(css, '.site-nav--band .nav-wordmark'), /mix-blend-mode: normal;/);
});
