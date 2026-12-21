import assert from 'node:assert/strict';
import test from 'node:test';
import { revealCoverPhoto } from '../src/lib/coverPhotoReveal.ts';

function fixture() {
  let resolve, reject;
  const decoded = new Promise((yes, no) => { resolve = yes; reject = no; });
  const animation = {
    playState: 'running', currentTime: null, plays: 0,
    pause() { this.playState = 'paused'; },
    play() { this.playState = 'running'; this.plays++; },
    cancel() { this.playState = 'idle'; },
  };
  const print = {
    isConnected: true,
    animate: () => animation,
    querySelector: () => ({ decode: () => decoded }),
  };
  return { print, animation, resolve, reject };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('a slow photo keeps the entire reveal available until decoding completes', async () => {
  const f = fixture();
  revealCoverPhoto(f.print);
  await flush();
  assert.equal(f.animation.playState, 'paused');
  assert.equal(f.animation.currentTime, 0);
  assert.equal(f.animation.plays, 0);
  f.resolve();
  await flush();
  assert.equal(f.animation.plays, 1);
});

test('a newer selection or detached cover cannot be revived by late image decoding', async () => {
  for (const cancel of [true, false]) {
    const f = fixture();
    const animation = revealCoverPhoto(f.print);
    if (cancel) animation.cancel();
    else f.print.isConnected = false;
    f.resolve();
    await flush();
    assert.equal(f.animation.plays, 0);
  }
});

test('a decode rejection does not leave the cover permanently hidden', async () => {
  const f = fixture();
  revealCoverPhoto(f.print);
  f.reject(new Error('decode interrupted'));
  await flush();
  assert.equal(f.animation.plays, 1);
});
