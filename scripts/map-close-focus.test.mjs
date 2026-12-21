// Exercise the production close callbacks with a real DOM focus target.
// Mapbox camera drawing and motion are outside this focused regression.
// Run: node --test scripts/map-close-focus.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../src/components/MapboxMap.tsx', import.meta.url), 'utf8');
const between = (start, end) => {
  const at = source.indexOf(start);
  const until = source.indexOf(end, at);
  assert.ok(at >= 0 && until > at, `production callback exists: ${start}`);
  return source.slice(at, until);
};
const closeCallbacks = between('  const clearSelection = useCallback(', '\n  // A chapter chosen again');
const escapeEffect = between('  useEffect(() => {\n    const onKey = (event: KeyboardEvent)', '\n  // A mark is only a target');
const closeControl = between('              {mobileSheet === \'detail\' && selectedChapter && (', '\n            </div>\n            {/* Both languages');
const clickHandler = closeControl.match(/onClick=\{([^\n]+)\}/)?.[1];
assert.ok(clickHandler, 'the mobile detail close button has an activation handler');
const overviewMs = Number(source.match(/const OVERVIEW_MS = (\d+);/)?.[1]);
assert.ok(overviewMs > 0);

const dom = new JSDOM('<!doctype html><body><button id="outside">Outside</button><div id="root"></div>', { url: 'http://localhost/travel?place=miami' });
for (const name of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent']) {
  globalThis[name] = dom.window[name];
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Keep the production closure, event binding and Escape effect intact. Only
// their surrounding state and camera dependencies are supplied by the fixture.
const code = transformSync(`
  import React, { useState, useRef, useCallback, useEffect } from 'react';
  const OVERVIEW_MS = ${overviewMs};
  export default function CloseFixture({ calls }) {
    const workspaceRef = useRef(null);
    const selectedRef = useRef('miami');
    const landedRef = useRef('miami');
    const sheetFramedRef = useRef('detail');
    const [selectedSlug, setSelectedSlug] = useState('miami');
    const [mobileSheet, setMobileSheet] = useState('detail');
    const setLandedSlug = () => {};
    const setArrivedSlug = () => {};
    const setLandmarkSlug = () => {};
    const setFlight = () => {};
    const updatePlaceUrl = useCallback(value => calls.push(['place', value]), [calls]);
    const beginFlight = useCallback((slug, duration) => {
      calls.push(['begin', slug, duration]);
      return 'flight';
    }, [calls]);
    const frameArchiveOverview = useCallback((duration, flight) => calls.push(['overview', duration, flight]), [calls]);
    ${closeCallbacks}
    ${escapeEffect}
    return <>
      <div id="workspace" ref={workspaceRef} tabIndex={-1}><button id="map-control">Map control</button></div>
      {mobileSheet === 'detail' && selectedSlug && <button id="close" onClick={${clickHandler}}>Close Miami</button>}
    </>;
  }
`, { loader: 'tsx', format: 'cjs', jsx: 'automatic' }).code;
const filename = fileURLToPath(new URL('./map-close-fixture.cjs', import.meta.url));
const compiled = new Module(filename);
compiled.filename = filename;
compiled.paths = Module._nodeModulePaths(fileURLToPath(new URL('..', import.meta.url)));
compiled._compile(code, filename);
const CloseFixture = compiled.exports.default;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

async function mount(context) {
  const calls = [];
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(CloseFixture, { calls })));
  context.after(async () => { await act(async () => root.unmount()); });
  const workspace = document.getElementById('workspace');
  const focus = workspace.focus.bind(workspace);
  workspace.focus = options => { calls.push(['focus', options]); focus(options); };
  return { calls, workspace, close: document.getElementById('close') };
}

function assertClosed(calls) {
  assert.equal(document.getElementById('close'), null, 'the focused detail control was unmounted');
  assert.deepEqual(calls.filter(([type]) => type !== 'focus'), [
    ['place', null], ['begin', null, overviewMs], ['overview', overviewMs, 'flight'],
  ], 'closing still clears the place and starts exactly one unchanged overview flight');
}

test('keyboard/assistive activation returns focus before the X is removed, without scrolling', async context => {
  const { close, workspace, calls } = await mount(context);
  close.focus();
  await act(async () => close.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })));
  assertClosed(calls);
  assert.equal(document.activeElement, workspace);
  assert.deepEqual(calls.filter(([type]) => type === 'focus'), [['focus', { preventScroll: true }]]);
});

test('pointer/touch activation preserves the existing no-programmatic-focus behavior', async context => {
  const { close, calls } = await mount(context);
  const outside = document.getElementById('outside');
  outside.focus();
  await act(async () => close.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
  assertClosed(calls);
  assert.equal(document.activeElement, outside, 'the close does not move pointer-origin focus');
  assert.equal(calls.some(([type]) => type === 'focus'), false);
});

test('Escape still returns focus and cannot launch a second flight after closing', async context => {
  const { close, workspace, calls } = await mount(context);
  close.focus();
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assertClosed(calls);
  assert.equal(document.activeElement, workspace);
  const count = calls.length;
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal(calls.length, count, 'there is no selected place to close twice');
});
