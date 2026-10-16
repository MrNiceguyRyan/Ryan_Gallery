// Run offline: node --experimental-strip-types --test scripts/story-hero.test.mjs
//
// A story's frame 01 on a slow line (wf50, U2 #5: on Fast 3G its box was a
// flat grey box for ~7 s while the map page's terrain — decoration — was
// fetched first, preloaded as high as the photograph). Now frame 01 is asked
// for first, the terrain only once frame 01 is in (it develops when it
// comes), and frame 01's box stands in as the same photograph while it
// loads: the cover already drawn on the page the story opened from, else
// Sanity's blurred thumbnail, over its dominant colour.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { heroStandIn } from '../src/lib/storyPlan.ts';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const A = 'https://cdn.sanity.io/images/p/production/f48098bfe8a7bfa3d148b936b8031f61fa4e78bc-7728x5152.jpg';
const B = 'https://cdn.sanity.io/images/p/production/a3d8f40802881f085f913030bfcff742dd2db367-7728x5152.jpg';

test('the stand-in is the same photograph, or nothing', () => {
  const story = { coverImageUrl: A, coverLqip: 'data:image/jpeg;base64,xx', coverColor: '#0c0c04' };
  assert.deepEqual(heroStandIn({ imageUrl: A }, story), { image: 'data:image/jpeg;base64,xx', color: '#0c0c04' }, 'the blurred thumbnail over the colour');
  assert.deepEqual(heroStandIn({ imageUrl: A }, story, `${A}?auto=format&w=640`), { image: `${A}?auto=format&w=640`, color: '#0c0c04' }, 'the cover as drawn on the page it opened from comes first');
  assert.deepEqual(heroStandIn({ imageUrl: A }, story, `${B}?w=640`), { image: 'data:image/jpeg;base64,xx', color: '#0c0c04' }, 'another picture drawn is never used');
  assert.equal(heroStandIn({ imageUrl: B }, story), null, 'frame 01 that is not the cover has no stand-in');
  assert.equal(heroStandIn(undefined, story), null);
  assert.deepEqual(heroStandIn({ imageUrl: A }, { coverImageUrl: A, coverColor: '#123456' }), { image: '', color: '#123456' }, 'the colour alone');
  assert.equal(heroStandIn({ imageUrl: A }, { coverImageUrl: A }), null);
});

test('frame 01 first: the terrain is never preloaded, and is asked for once frame 01 is in', () => {
  const story = source('src/components/home/MagazineLayout.tsx');
  const spread = story.slice(story.indexOf('function OpeningSpread('), story.indexOf('/* ── The end page'));
  assert.match(spread, /src=\{fetchTerrain \? terrain : undefined\}/);
  assert.match(spread, /fetchPriority="low"/);
  assert.doesNotMatch(spread, /fetchPriority="high"/, 'React preloads a high-priority image ahead of everything');
  assert.match(spread, /useState\(!!terrain && \(entering \|\| !fetchTerrain\)\)/, 'held, the map develops when it comes');
  assert.match(story, /const fetchTerrain = !terrain \|\| !openerPhoto \|\| heroInId === storyId \|\| terrainDecoded\(terrain\);/);
  assert.match(story, /standIn=\{heroStandIn\(openerPhoto, collection, coverStandIn\)\}\n\s*onSettled=\{onHeroIn\}/);
  assert.match(story, /const standInStyle: CSSProperties \| null = standIn && !loaded && !hasError/, 'the stand-in goes once the file has painted');
  const page = source('src/pages/works/[slug].astro');
  assert.match(page, /"coverLqip": coverImage\.asset->metadata\.lqip,\n\s*"coverColor": coverImage\.asset->metadata\.palette\.dominant\.background,/);
  const home = source('src/components/home/HomePage.tsx');
  assert.match(home, /coverStandIn=\{storySharedImageUrlRef\.current \|\| undefined\}/, 'the overlay stands in as the cover the reader opened');
});
