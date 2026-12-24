// Run: npm test (from frontend/)
// excalidrawPerf.js edits Excalidraw's minified build; after an upgrade the
// names it looks for may be gone, which would silently lose the speed-up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { PATCHES } from '../excalidrawPerf.js';

const dir = new URL('../node_modules/@excalidraw/excalidraw/dist/prod/', import.meta.url);
const sources = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(f, dir), 'utf8'));

test('the installed Excalidraw still has the two functions the speed-up edits, once each', () => {
  for (const { find } of PATCHES) {
    const count = sources.reduce((n, s) => n + s.split(find).length - 1, 0);
    assert.equal(count, 1, `found ${count}x: ${find}`);
  }
});
