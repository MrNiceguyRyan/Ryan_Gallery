import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lightboxImageSources } from '../src/lib/lightboxImage.ts';

const imageUrl = (shape) => `https://cdn.sanity.io/images/project/production/frame-${shape}.jpg`;

test('portrait sizes follow the height-limited viewer in both compositions', () => {
  const { sizes } = lightboxImageSources(imageUrl('2000x3000'));
  const match = sizes.match(/^\(orientation: landscape\) and \(max-height: 520px\) min\(76vw, ([\d.]+)dvh\), min\(92vw, ([\d.]+)dvh\)$/);
  assert.ok(match, 'short landscape needs its own media condition before the default');
  const [, shortHeightShare, heightShare] = match.map(Number);
  // A 2:3 portrait at 1440x900 occupies 468px, not the old 1324.8px.
  assert.equal(Math.min(1440 * 0.92, 900 * heightShare / 100), 468);
  // At 844x390 the short landscape composition reserves space for metadata.
  assert.ok(Math.abs(Math.min(844 * 0.76, 390 * shortHeightShare / 100) - 150.8) < 0.0001);
});

test('landscape and square sources retain the same CSS width limits', () => {
  assert.equal(lightboxImageSources(imageUrl('3000x2000')).sizes,
    '(orientation: landscape) and (max-height: 520px) min(76vw, 87dvh), min(92vw, 117dvh)');
  assert.equal(lightboxImageSources(imageUrl('2000x2000')).sizes,
    '(orientation: landscape) and (max-height: 520px) min(76vw, 58dvh), min(92vw, 78dvh)');
});

test('unknown or invalid dimensions keep the conservative previous selection', () => {
  for (const url of ['https://images.test/photo.jpg', imageUrl('0x3000'), imageUrl('3000x0')]) {
    assert.equal(lightboxImageSources(url).sizes, '92vw');
  }
});

test('responsive correction preserves every image candidate and quality setting', () => {
  const url = imageUrl('3000x2000');
  const { src, srcSet } = lightboxImageSources(url);
  assert.equal(src, `${url}?auto=format&w=1400&q=88`);
  assert.equal(srcSet, `${url}?auto=format&w=900&q=88 900w, ${url}?auto=format&w=1400&q=88 1400w, ${url}?auto=format&w=2000&q=85 2000w`);
});
