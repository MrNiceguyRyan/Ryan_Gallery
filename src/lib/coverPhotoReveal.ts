import { CSS_EASE } from './motion.ts';

/** Let the photograph develop at its final size, after its pixels are ready.
 * The animation owns opacity only; its caller owns cancellation. */
export function revealCoverPhoto(print: HTMLElement): Animation {
  const animation = print.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 800,
    easing: CSS_EASE.travel,
    fill: 'backwards',
  });
  animation.pause();
  animation.currentTime = 0;
  const image = print.querySelector('img');
  const ready = image?.decode ? image.decode().catch(() => {}) : Promise.resolve();
  void ready.then(() => {
    // A new place or an unmount may have cancelled this while decoding.
    if (animation.playState === 'paused' && print.isConnected) animation.play();
  });
  return animation;
}
