import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTURES, DEFAULT_TEXTURE, EDGE, TILE, textureTile, resolveTexture, edgeShadow } from '../src/reader/paperTexture.js';

const SIZE = 128;

test('the default texture is one of the textures, and is not the smooth one', () => {
  assert.ok(TEXTURES.includes(DEFAULT_TEXTURE));
  assert.notEqual(DEFAULT_TEXTURE, 'plain');
  assert.ok(TEXTURES.includes('plain'));
});

test('dark paper is smooth; an unknown or missing setting is the default', () => {
  for (const paper of ['sepia', 'white']) {
    assert.equal(resolveTexture('linen', paper), 'linen');
    assert.equal(resolveTexture('plain', paper), 'plain');
    assert.equal(resolveTexture(undefined, paper), DEFAULT_TEXTURE);
    assert.equal(resolveTexture('marble', paper), DEFAULT_TEXTURE);
  }
  for (const t of TEXTURES) assert.equal(resolveTexture(t, 'dark'), 'plain');
});

test('smooth paper has no tile and no edge shading', () => {
  assert.equal(textureTile('plain', SIZE), null);
  assert.equal(textureTile('nothing', SIZE), null);
  assert.equal(edgeShadow('plain'), 'none');
});

test('every texture is a subtle layer: visible, never so strong that it hides the print', () => {
  for (const id of TEXTURES.filter((t) => t !== 'plain')) {
    const data = textureTile(id, SIZE);
    assert.equal(data.length, SIZE * SIZE * 4, id);
    let sum = 0;
    let max = 0;
    let seen = new Set();
    for (let i = 3; i < data.length; i += 4) {
      sum += data[i];
      max = Math.max(max, data[i]);
      seen.add(data[i]);
    }
    const mean = sum / (SIZE * SIZE);
    assert.ok(mean > 2 && mean < 40, `${id}: mean alpha ${mean}`);
    assert.ok(max <= 128, `${id}: strongest alpha ${max}`);
    assert.ok(seen.size > 20, `${id}: it is a texture, not a flat tint (${seen.size} levels)`);
    assert.ok(EDGE[id].alpha > 0 && edgeShadow(id).startsWith('inset'), id);
  }
});

test('the tiles are the same every time, and each texture is its own', () => {
  const made = TEXTURES.filter((t) => t !== 'plain').map((id) => Buffer.from(textureTile(id, SIZE)).toString('base64'));
  assert.equal(Buffer.from(textureTile('grain', SIZE)).toString('base64'), made[0]);
  assert.equal(new Set(made).size, made.length);
});

test('a tile wraps around: its opposite edges join without a seam', () => {
  // the jump across the edge is no bigger than the jumps between neighbouring columns inside the tile
  for (const id of TEXTURES.filter((t) => t !== 'plain')) {
    const data = textureTile(id); // (the real size: the fine lines only mean something there)
    const alpha = (x, y) => data[(y * TILE + x) * 4 + 3];
    for (const [name, at] of [['left/right', alpha], ['top/bottom', (x, y) => alpha(y, x)]]) {
      const step = (a, b) => {
        let sum = 0;
        for (let y = 0; y < TILE; y += 1) sum += Math.abs(at(a, y) - at(b, y));
        return sum / TILE;
      };
      let inside = 0;
      for (let x = 1; x < TILE; x += 1) inside = Math.max(inside, step(x - 1, x));
      assert.ok(step(TILE - 1, 0) <= inside * 1.25, `${id} ${name}: seam ${step(TILE - 1, 0)} against ${inside}`);
    }
  }
});
