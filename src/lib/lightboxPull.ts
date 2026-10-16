// ── The photo viewer's pull down to close (wf50: U1 #11, U2 #13) ──
// On a touch screen a photograph is put away as it is in a phone's own
// photos: drawn down, it follows the finger (shrinking a little, the field
// thinning behind it, the controls going); let go far enough down — or
// flicked — it flies home into its frame as any close does, from where the
// finger left it; let go early, it settles back. Left and right still page
// (src/components/shared/Lightbox.tsx). Pure: scripts/lightbox-pull.test.mjs.

/** A drag is read as a pull once it has gone this far… */
export const PULL_START_PX = 10;
/** …mostly downward: at least this many times its sideways travel. */
export const PULL_AXIS_RATIO = 1.2;
/** Let go past this share of the screen's height (at least PULL_MIN_PX) and
 *  it closes… */
export const PULL_CLOSE_SHARE = 0.14;
export const PULL_MIN_PX = 96;
/** …or flicked down this fast (px per ms) over at least PULL_FLICK_PX. */
export const PULL_FLICK_SPEED = 0.55;
export const PULL_FLICK_PX = 28;
/** The flick's speed is read over the finger's last this-many ms… */
export const PULL_SPEED_WINDOW_MS = 100;
/** …and a finger held still this long before it lets go has no speed. */
export const PULL_STILL_MS = 90;
/** At a full screen's pull the photograph is this much smaller. */
export const PULL_SHRINK = 0.16;

/** Whether a drag that has gone (dx, dy) is a pull (true), a page turn
 *  (false), or not yet either (null). */
export function pullAxis(dx: number, dy: number): boolean | null {
  if (Math.abs(dy) < PULL_START_PX && Math.abs(dx) < PULL_START_PX) return null;
  return dy > 0 && dy > Math.abs(dx) * PULL_AXIS_RATIO;
}

/** A pull's give at `y` px down a screen `height` px tall: where the
 *  photograph is and its scale, the field's density, and how far the
 *  controls have gone (0–1). Upward it barely gives. */
export function pullGive(y: number, height: number) {
  const down = Math.max(0, y);
  const tall = Math.max(1, height);
  return {
    y: y >= 0 ? y : y * 0.2,
    scale: 1 - PULL_SHRINK * Math.min(1, down / tall),
    field: 0.97 * (1 - 0.72 * Math.min(1, down / (tall * 0.5))),
    chrome: Math.min(1, down / (tall * 0.18)),
  };
}

export interface PullSample { t: number; y: number }

/** The finger's speed down (px per ms) at `at`, the moment it lets go. */
export function pullSpeed(samples: readonly PullSample[], at: number): number {
  const last = samples[samples.length - 1];
  if (!last || at - last.t > PULL_STILL_MS) return 0;
  let first = last;
  for (let index = samples.length - 1; index >= 0; index -= 1) {
    if (last.t - samples[index].t > PULL_SPEED_WINDOW_MS) break;
    first = samples[index];
  }
  const dt = last.t - first.t;
  return dt > 0 ? (last.y - first.y) / dt : 0;
}

/** Whether a pull let go at `y` px, moving down at `speed` px/ms, closes. */
export function pullCloses(y: number, speed: number, height: number): boolean {
  if (y >= Math.max(PULL_MIN_PX, height * PULL_CLOSE_SHARE)) return true;
  return y >= PULL_FLICK_PX && speed >= PULL_FLICK_SPEED;
}
