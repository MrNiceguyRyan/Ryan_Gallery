// The site's own basics, the ones a reader meets before any page (wf50):
// the 404 a missing address gets, the sitemap robots.txt names, the icon a
// phone puts on its home screen.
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
