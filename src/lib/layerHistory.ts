// ── Back closes what is open, and never leaves the site with it ──
// wf50 (the phone audit's worst finding, U1 #1): a story, the photo viewer
// and the places panel opened without a history entry, so an iPhone's
// edge-swipe Back — or the browser's — left the site from inside an open
// story. Now each open layer is an entry: Back closes the top one, with its
// own close, then the next; Forward opens it again.
//
// The entries sit on the page's own router entry. Astro's ClientRouter
// listens to `popstate` for its page-to-page Back and Forward, and a
// traversal between two entries of one page would read to it as a visit to
// a page (it fetches and swaps the page in again). So Layout's inline script
// — run before the router's module — hands every popstate here first, and a
// traversal that stays on this document is taken (stopImmediatePropagation)
// and never reaches the router. An entry of ours is told by the router's
// own `index`, which ours copy: the router gives every page visit its own,
// so two entries with the same index are one page and its layers.
//
// The address bar: a story's own page, /works/<slug>/ (the page exists,
// server-drawn, and is the share target): copy it and the link opens that
// story; reload and the story page opens — Back from there is the globe,
// the place still in hand (rx:explorer-place). The viewer and the panel keep
// the address under them.
//
// Every close the reader makes in the page (a close button, Esc, a row
// chosen, a tap outside) closes at once and steps the history back over its
// entry (`popLayer`), so no dead entry is left for a later Back to spend.
// The popstate that step brings is only bookkeeping. A traversal that lands
// on an entry with nothing left to close (one left by a path that could not
// say) goes on one more step the same way, so a Back is never spent on
// nothing.
//
// Pure helpers first (scripts/layer-history.test.mjs holds them, and the
// runtime against a stand-in history), then the runtime.

/** What an entry has open, bottom first. */
export type Layer =
  | { k: 'panel' }
  | { k: 'story'; id: string; slug?: string }
  | { k: 'frame'; i: number };

export type LayerKind = Layer['k'];

/** history.state as the router writes it, with our fields beside its own. */
export interface LayerState {
  index?: number;
  scrollX?: number;
  scrollY?: number;
  /** The layers open at this entry. */
  rxLayers?: Layer[];
  /** How many layers deep this entry is on its page (0: the page itself). */
  rxPos?: number;
  /** The page (its path) that made this entry. */
  rxDoc?: string;
  [key: string]: unknown;
}

export interface DocEntry {
  /** The path of the document actually loaded (not the address shown). */
  path: string;
  /** Its router index. */
  index: number | undefined;
}

/** How a popstate came: a step the page took itself (`programmatic`). */
export interface PopCue { programmatic: boolean }

/** Applies an entry's layers; says whether anything opened or closed. */
export type LayerApply = (layers: readonly Layer[], cue: PopCue) => boolean;

export const normPath = (path: string): string => {
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  return trimmed || '/';
};

const asState = (state: unknown): LayerState | null => (state && typeof state === 'object' ? (state as LayerState) : null);

export function layersOf(state: unknown): Layer[] {
  const layers = asState(state)?.rxLayers;
  return Array.isArray(layers) ? layers.filter((layer) => !!layer && typeof layer === 'object' && typeof layer.k === 'string') : [];
}

export function posOf(state: unknown): number {
  const pos = asState(state)?.rxPos;
  return typeof pos === 'number' && Number.isFinite(pos) && pos > 0 ? pos : 0;
}

/** Whether an entry belongs to the document loaded: the router's index is
 *  this page's, and its address is this page's — or this page made it (a
 *  story's address over the homepage). */
export function ownsEntry(state: unknown, destPath: string, doc: DocEntry): boolean {
  const entry = asState(state);
  if (!entry || typeof entry.index !== 'number' || entry.index !== doc.index) return false;
  if (normPath(destPath) === normPath(doc.path)) return true;
  return typeof entry.rxDoc === 'string' && normPath(entry.rxDoc) === normPath(doc.path);
}

/** The entry one layer up: the router's fields kept (its index above all). */
export function withLayer(state: unknown, layer: Layer, docPath: string): LayerState {
  const entry = asState(state) ?? {};
  return { ...entry, rxLayers: [...layersOf(entry), layer], rxPos: posOf(entry) + 1, rxDoc: normPath(docPath) };
}

/** The same entry with its top layer of `kind` replaced (a story turned to
 *  the next, the viewer paged on). Unchanged when it has none. */
export function withReplaced(state: unknown, kind: LayerKind, layer: Layer): LayerState | null {
  const entry = asState(state);
  if (!entry) return null;
  const layers = layersOf(entry);
  const at = lastOf(layers, kind);
  if (at < 0) return null;
  const next = layers.slice();
  next[at] = layer;
  return { ...entry, rxLayers: next };
}

/** The entry without its layers (kept in its place: rxPos stays, so a later
 *  traversal still knows which way it went). */
export function withoutLayers(state: unknown): LayerState | null {
  const entry = asState(state);
  if (!entry || !layersOf(entry).length) return null;
  const { rxLayers: _layers, ...rest } = entry;
  return rest;
}

function lastOf(layers: readonly Layer[], kind: LayerKind): number {
  for (let at = layers.length - 1; at >= 0; at -= 1) if (layers[at].k === kind) return at;
  return -1;
}

/** How many entries back closes the top layer of `kind` (and any above it). */
export function stepsBack(layers: readonly Layer[], kind: LayerKind): number {
  const at = lastOf(layers, kind);
  return at < 0 ? 0 : layers.length - at;
}

export const storyPath = (slug: string): string => `/works/${encodeURIComponent(slug)}/`;

/** A programmatic step's popstate is due within this long; until then a
 *  traversal that changes nothing is not stepped on (it may be that one). */
export const PROGRAMMATIC_WINDOW_MS = 3000;
/** At most this many steps on in a row over entries with nothing to close. */
export const MAX_SKIPS = 4;

// ── The runtime ──

interface Queued { layer: Layer; url?: string }

const appliers = new Set<LayerApply>();
let installed = false;
let doc: DocEntry = { path: '/', index: undefined };
let pos = 0;
let pendingBacks = 0;
let lastProgrammaticAt = -Infinity;
let backTimer: ReturnType<typeof setTimeout> | undefined;
let queued: Queued[] = [];
let skips = 0;

const hasWindow = () => typeof window !== 'undefined' && typeof window.history !== 'undefined';
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function readDoc() {
  doc = { path: window.location.pathname, index: asState(window.history.state)?.index };
  pos = posOf(window.history.state);
  pendingBacks = 0;
  queued = [];
  skips = 0;
}

function install(): boolean {
  if (!hasWindow()) return false;
  if (installed) return true;
  installed = true;
  readDoc();
  // Layout's inline popstate guard calls this first (see its comment).
  (window as unknown as { __rxLayerPop?: (event: PopStateEvent) => boolean }).__rxLayerPop = takePopstate;
  // A page arriving by the router is a new document: its own path and index.
  document.addEventListener('astro:after-swap', readDoc);
  return true;
}

function flushQueue() {
  const waiting = queued;
  queued = [];
  waiting.forEach(({ layer, url }) => push(layer, url));
}

function push(layer: Layer, url?: string) {
  try {
    const next = withLayer(window.history.state, layer, doc.path);
    window.history.pushState(next, '', url ?? window.location.href);
    pos = next.rxPos ?? pos + 1;
    skips = 0;
  } catch {
    // A history that refuses (a browser's rate limit) leaves the layer open
    // without its entry: it still closes by its own controls.
  }
}

function settleBacks() {
  pendingBacks = 0;
  backTimer = undefined;
  flushQueue();
}

/** The popstate, before the router sees it. True: it was ours (taken). */
export function takePopstate(event: PopStateEvent): boolean {
  if (!installed || !appliers.size) return false;
  const state = event.state;
  if (!ownsEntry(state, window.location.pathname, doc)) return false;
  const from = pos;
  const to = posOf(state);
  pos = to;
  if (pendingBacks > 0) {
    // The page's own step back over a layer it has already closed.
    pendingBacks -= 1;
    if (!pendingBacks) {
      if (backTimer !== undefined) clearTimeout(backTimer);
      backTimer = undefined;
      flushQueue();
    }
    return true;
  }
  const layers = layersOf(state);
  let changed = false;
  appliers.forEach((apply) => {
    try {
      if (apply(layers, { programmatic: false })) changed = true;
    } catch (error) {
      console.error('[layerHistory]', error);
    }
  });
  if (changed) {
    skips = 0;
  } else if (to !== from && skips < MAX_SKIPS && now() - lastProgrammaticAt > PROGRAMMATIC_WINDOW_MS) {
    // Nothing to close here: on, the same way, so the press is not spent.
    skips += 1;
    try { window.history.go(to < from ? -1 : 1); } catch { /* nothing further */ }
  }
  return true;
}

/** A layer opened by the reader: an entry for it (at `url`, else the
 *  address as it is). Waits for a step back still under way. */
export function pushLayer(layer: Layer, url?: string): void {
  if (!install()) return;
  if (pendingBacks > 0) {
    queued.push({ layer, url });
    return;
  }
  push(layer, url);
}

/** A layer closed in the page: step back over its entry (and any above it).
 *  The caller closes it at once; the popstate that follows only keeps count.
 *  True when a step was taken. */
export function popLayer(kind: LayerKind): boolean {
  if (!install()) return false;
  // Opened and closed before an earlier step back had landed: its entry was
  // never made.
  for (let at = queued.length - 1; at >= 0; at -= 1) {
    if (queued[at].layer.k === kind) {
      queued = queued.slice(0, at);
      return true;
    }
  }
  const state = window.history.state;
  if (!ownsEntry(state, window.location.pathname, doc)) return false;
  const steps = stepsBack(layersOf(state), kind);
  if (!steps) return false;
  pendingBacks += 1;
  lastProgrammaticAt = now();
  if (backTimer !== undefined) clearTimeout(backTimer);
  // A step that never lands (none should) must not hold later pushes.
  backTimer = setTimeout(settleBacks, PROGRAMMATIC_WINDOW_MS);
  try {
    window.history.go(-steps);
  } catch {
    settleBacks();
    return false;
  }
  return true;
}

/** The top layer of `kind` changed in place (no new entry): a story turned
 *  to the next, the viewer paged on. */
export function replaceLayer(kind: LayerKind, layer: Layer, url?: string): void {
  if (!install() || pendingBacks > 0) return;
  const state = window.history.state;
  if (!ownsEntry(state, window.location.pathname, doc)) return;
  const next = withReplaced(state, kind, layer);
  if (!next) return;
  try {
    window.history.replaceState(next, '', url ?? window.location.href);
  } catch {
    // Rate-limited: the entry keeps its last word.
  }
}

/** The layers the entry now showing has open (this page's entries only). */
export function currentLayers(): Layer[] {
  if (!install()) return [];
  const state = window.history.state;
  return ownsEntry(state, window.location.pathname, doc) ? layersOf(state) : [];
}

/** A page arriving on an entry with layers it does not open again: the entry
 *  is put back to the page alone (its place in the history kept). */
export function settleEntry(): void {
  if (!install()) return;
  const state = window.history.state;
  if (!ownsEntry(state, window.location.pathname, doc)) return;
  const next = withoutLayers(state);
  if (!next) return;
  try {
    window.history.replaceState(next, '');
  } catch {
    // Left as it is: a later Back over it steps on (takePopstate).
  }
}

/** Listen for Back and Forward over this page's layers. */
export function subscribeLayers(apply: LayerApply): () => void {
  if (!install()) return () => {};
  appliers.add(apply);
  return () => {
    appliers.delete(apply);
  };
}
