// The site's own basics, the ones a reader meets before any page (wf50):
// the 404 a missing address gets, the sitemap robots.txt names, the icon a
// phone puts on its home screen, the one face the homepage preloads.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const bytes = (path) => readFileSync(new URL(`../${path}`, import.meta.url));

test('a missing address gets the site\'s own 404 page, in production and preview', () => {
  const config = source('wrangler.jsonc');
  assert.equal((config.match(/"not_found_handling": "404-page"/g) || []).length, 2);
  // The page it serves is the build's own 404.html (src/pages/404.astro).
  assert.match(source('src/pages/404.astro'), /<Layout/);
});

test('robots.txt names the sitemap on the site\'s own domain', () => {
  const robots = source('public/robots.txt');
  const site = /site: '([^']+)'/.exec(source('astro.config.mjs'))[1];
  assert.equal(site, 'https://ryanxugallery.com');
  const sitemaps = robots.match(/^Sitemap: .*$/gm);
  assert.deepEqual(sitemaps, [`Sitemap: ${site}/sitemap-index.xml`]);
});

test('the apple-touch-icon: a 180×180 opaque PNG, linked from every page', () => {
  const png = bytes('public/apple-touch-icon.png');
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
  // IHDR: width, height, then bit depth and colour type (2 = RGB, no alpha).
  assert.equal(png.readUInt32BE(16), 180);
  assert.equal(png.readUInt32BE(20), 180);
  assert.equal(png[25], 2, 'opaque: a transparent corner shows black on iOS');
  assert.match(source('src/layouts/Layout.astro'), /<link rel="apple-touch-icon" sizes="180x180" href="\/apple-touch-icon\.png" \/>/);
});

test('one face preloaded, on the homepage only: Fraunces roman latin, the film\'s first word', () => {
  const home = source('src/pages/index.astro');
  assert.match(home, /import frauncesRomanLatin from '\.\.\/assets\/fonts\/fraunces-roman-latin\.woff2\?url';/);
  const preloads = home.match(/<link rel="preload"[^>]*as="font"[^>]*\/>/g) || [];
  assert.deepEqual(preloads, ['<link rel="preload" href={frauncesRomanLatin} as="font" type="font/woff2" crossorigin />']);
  // The file the stylesheet names for the film's face (roman, the whole
  // weight axis, latin) — so the preload is the request the page uses.
  assert.match(source('src/styles/fonts.css'), /font-style: normal;\s*font-weight: 400 900;\s*font-display: swap;\s*src: url\('\.\.\/assets\/fonts\/fraunces-roman-latin\.woff2'\)/);
  // No other page and no other face (every face at once cost first paint).
  assert.doesNotMatch(source('src/layouts/Layout.astro'), /as="font"/);
});
