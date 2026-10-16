// Run offline: node --experimental-strip-types --test scripts/lightbox-pull.test.mjs
//
// The photo viewer's pull down to close (wf50: U1 #11, U2 #13). On a touch
// screen a photograph drawn down follows the finger and, let go far enough
// down or flicked, flies home into its frame from where it was let go; let
// go early it settles back. Left and right still page. Held here: the
// numbers (src/lib/lightboxPull.ts) and their wiring in the viewer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  PULL_MIN_PX,
  pullAxis,
  pullCloses,
  pullGive,
  pullSpeed,
} from '../src/lib/lightboxPull.ts';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a drag is a pull only once it is plainly downward; sideways stays a page turn', () => {
  assert.equal(pullAxis(3, 6), null, 'not yet either');
  assert.equal(pullAxis(4, 30), true, 'down');
  assert.equal(pullAxis(-80, 40), false, 'mostly sideways: the page turn');
  assert.equal(pullAxis(30, 30), false, 'a diagonal is not a pull');
  assert.equal(pullAxis(2, -40), false, 'up is not a pull');
});

test('the photograph follows the finger: 1:1 down, shrinking a little; the field thins; the controls go', () => {
  const h = 844;
  const rest = pullGive(0, h);
  assert.deepEqual(rest, { y: 0, scale: 1, field: 0.97, chrome: 0 });
  const g = pullGive(200, h);
  assert.equal(g.y, 200, 'with the finger');
  assert.ok(g.scale < 1 && g.scale > 0.95, `a little smaller (${g.scale})`);
  assert.ok(g.field < 0.97 && g.field > 0.3, `the field thinner (${g.field})`);
  assert.equal(g.chrome, 1, 'the controls gone by a sixth of the screen');
  const up = pullGive(-100, h);
  assert.equal(up.y, -20, 'upward it barely gives');
  assert.equal(up.scale, 1);
  assert.ok(pullGive(h * 2, h).scale >= 0.84 - 1e-9, 'never smaller than its floor');
});

test('let go far enough down, or flicked, it closes; let go early it settles back', () => {
  const h = 844;
  assert.equal(pullCloses(72, 0, h), false, 'a short pull settles back');
  assert.equal(pullCloses(Math.max(PULL_MIN_PX, h * 0.14), 0, h), true, 'far enough down');
  assert.equal(pullCloses(80, 1.2, h), true, 'a flick');
  assert.equal(pullCloses(20, 2, h), false, 'a twitch is not a flick');
  // The flick's speed: over the finger's last 100 ms, nothing if it was held.
  const samples = [{ t: 0, y: 400 }, { t: 30, y: 420 }, { t: 60, y: 450 }, { t: 90, y: 480 }];
  assert.equal(pullSpeed(samples, 95), 80 / 90);
  assert.equal(pullSpeed(samples, 300), 0, 'held still before letting go');
  assert.equal(pullSpeed([{ t: 0, y: 0 }, { t: 400, y: 100 }, { t: 450, y: 160 }], 455), 60 / 50, 'only the last 100 ms');
});

test('the viewer wires it: touch move, the field as a value, the flight home from the pull', () => {
  const box = source('src/components/shared/Lightbox.tsx');
  assert.match(box, /onTouchMove=\{handleTouchMove\}/);
  assert.match(box, /style=\{\{ cursor: 'zoom-out', backgroundColor: field \}\}/, 'the field is a motion value the close carries on from');
  assert.match(box, /endPull\(pullCloses\(pull\.y, pullSpeed\(pull\.samples, e\.timeStamp\), window\.innerHeight\)\);/);
  assert.match(box, /const dy = target\.box\.y \+ target\.box\.height \/ 2 - \(box\.y \+ box\.height \/ 2 - pullY\);/, 'the flight home is set from the stage\'s own place');
  assert.match(box, /const restWidth = box\.width \/ pullScale;/);
  assert.match(box, /const settleMs = reduce \? 0 : 280;/, 'reduced motion: the same settle, at once');
  // Left and right still page as they did.
  assert.match(box, /if \(Math\.abs\(diffX\) > 50 && Math\.abs\(diffX\) > Math\.abs\(diffY\) \* 1\.25\) \{/);
  const css = source('src/styles/global.css');
  assert.match(css, /#lightbox\[data-pull="move"\] \.lightbox-chrome,\n#lightbox\[data-pull="close"\] \.lightbox-chrome \{\n  opacity: calc\(1 - var\(--lb-pull, 0\)\);/);
  assert.ok(css.indexOf('#lightbox[data-pull="close"]') < css.indexOf('#lightbox[data-closing="true"] .lightbox-chrome'), 'the close\'s own fade comes after, and wins');
});
