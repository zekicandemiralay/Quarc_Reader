// A fast eraser for large notebooks. Excalidraw's own eraser tests every
// element of the drawing, point by point, several times for each movement of
// the pen — at a few thousand strokes it runs at about one frame a second.
// Here the elements are sorted into a grid once, when a gesture starts, so
// each movement only looks at the strokes under the eraser.

import { getCuttableOutline } from './selectionCut.js';

// Excalidraw renders freedraw with perfect-freehand at size = strokeWidth *
// 4.25 (confirmed in its source), so a stroke previewed at `size` screen px
// is committed with strokeWidth = size / (4.25 * zoom).
export const EXCALIDRAW_FREEDRAW_SIZE_FACTOR = 4.25;

function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// Does an eraser circle (scene coords) touch this element?
export function eraserHits(el, p, radius, outlineOf = getCuttableOutline) {
  if (el.isDeleted || el.locked) return false;
  const pad = radius + (el.strokeWidth || 1) * 2;
  const diag = Math.hypot(el.width || 0, el.height || 0);
  // Cheap reject on a generous box (covers any rotation).
  const cx = el.x + (el.width || 0) / 2;
  const cy = el.y + (el.height || 0) / 2;
  if (Math.abs(p.x - cx) > diag / 2 + pad || Math.abs(p.y - cy) > diag / 2 + pad) return false;

  const outline = outlineOf(el);
  if (!outline) {
    // Text, images, ...: anywhere inside the box.
    return p.x >= el.x - radius && p.x <= el.x + el.width + radius && p.y >= el.y - radius && p.y <= el.y + el.height + radius;
  }
  const reach = radius + (el.type === 'freedraw' ? el.strokeWidth * EXCALIDRAW_FREEDRAW_SIZE_FACTOR * 0.5 : (el.strokeWidth || 1) / 2);
  if (outline.length === 1) return Math.hypot(p.x - outline[0].x, p.y - outline[0].y) <= reach;
  for (let i = 1; i < outline.length; i++) {
    if (distToSegment(p, outline[i - 1], outline[i]) <= reach) return true;
  }
  return false;
}

const CELL = 64; // scene px
const BIG = 64; // an element over more cells than this is just always tested

const key = (cx, cy) => `${cx}:${cy}`;

export function createEraser(elements) {
  const grid = new Map();
  const big = [];
  const outlines = new Map(); // element -> outline, computed when first needed

  for (const el of elements) {
    if (el.isDeleted || el.locked) continue;
    // A box that holds the element at any rotation, plus the reach of its ink.
    const half = Math.hypot(el.width || 0, el.height || 0) / 2 + (el.strokeWidth || 1) * 3;
    const cx = el.x + (el.width || 0) / 2;
    const cy = el.y + (el.height || 0) / 2;
    const x0 = Math.floor((cx - half) / CELL);
    const x1 = Math.floor((cx + half) / CELL);
    const y0 = Math.floor((cy - half) / CELL);
    const y1 = Math.floor((cy + half) / CELL);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > BIG) {
      big.push(el);
      continue;
    }
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const k = key(gx, gy);
        const list = grid.get(k);
        if (list) list.push(el);
        else grid.set(k, [el]);
      }
    }
  }

  const outlineOf = (el) => {
    let o = outlines.get(el);
    if (o === undefined) outlines.set(el, (o = getCuttableOutline(el)));
    return o;
  };

  return {
    // Adds to `found` (id -> element) everything a circle at `p` touches.
    // Returns the elements it added.
    touch(p, radius, found) {
      const added = [];
      const test = (el) => {
        if (found.has(el.id) || !eraserHits(el, p, radius, outlineOf)) return;
        found.set(el.id, el);
        added.push(el);
      };
      const x0 = Math.floor((p.x - radius) / CELL);
      const x1 = Math.floor((p.x + radius) / CELL);
      const y0 = Math.floor((p.y - radius) / CELL);
      const y1 = Math.floor((p.y + radius) / CELL);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gy = y0; gy <= y1; gy++) {
          for (const el of grid.get(key(gx, gy)) || []) test(el);
        }
      }
      for (const el of big) test(el);
      return added;
    },
  };
}

// What Excalidraw's eraser tool removes along with the touched elements:
// the rest of their group, and text bound inside them.
export function withCompanions(elements, ids) {
  const groups = new Set();
  for (const el of elements) if (ids.has(el.id) && el.groupIds?.length) groups.add(el.groupIds[el.groupIds.length - 1]);
  const out = new Set(ids);
  for (const el of elements) {
    if (el.isDeleted || el.locked) continue;
    if (el.groupIds?.some((g) => groups.has(g)) || (el.containerId && ids.has(el.containerId))) out.add(el.id);
  }
  return out;
}
