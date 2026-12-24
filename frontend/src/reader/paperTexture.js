// The "feel" of the paper: a seamless tile of grain, fibres and stains laid over the page's colour. It is separate from the colour
// (sepia, white): a texture goes on top of either. Everything here is generated (no image files), the same every time (a fixed seed),
// and laid on with ordinary alpha, so it costs no blend mode — on a canvas (the PDF) and as a CSS background (an EPUB's sheets).
// Dark paper stays smooth (see resolveTexture).

export const TEXTURES = ['grain', 'laid', 'linen', 'aged', 'plain'];
export const DEFAULT_TEXTURE = 'grain';

export const TILE = 512; // px of the generated square
export const TILE_CSS = 384; // px of page (at 100 % zoom) that one tile covers

// How dark the edge of a sheet is, shading into the middle (alpha), and how far in it reaches (px at 100 %).
export const EDGE = {
  grain: { alpha: 0.07, width: 40 },
  laid: { alpha: 0.07, width: 40 },
  linen: { alpha: 0.06, width: 34 },
  aged: { alpha: 0.22, width: 90 },
  plain: { alpha: 0, width: 0 },
};
export const EDGE_COLOR = [92, 62, 24];

/** The texture to show: the setting (an unknown or missing one is the default), none on dark paper. */
export function resolveTexture(setting, paper) {
  if (paper === 'dark') return 'plain';
  return TEXTURES.includes(setting) ? setting : DEFAULT_TEXTURE;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (t) => t * t * (3 - 2 * t);

// Soft blotches that wrap around the tile: a grid of `cells` x `rows` random values, smoothly in between. Returns -0.5..0.5.
// (Unequal numbers make streaks: many across and few down are threads running down the sheet.)
function noise(random, cells, size, rows = cells) {
  const grid = Float32Array.from({ length: cells * rows }, () => random() - 0.5);
  return (x, y) => {
    const fx = (x / size) * cells;
    const fy = (y / size) * rows;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = smooth(fx - x0);
    const ty = smooth(fy - y0);
    const at = (i, j) => grid[(((j % rows) + rows) % rows) * cells + (((i % cells) + cells) % cells)];
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return top + (bottom - top) * ty;
  };
}

// Short curved fibres, darker or lighter than the sheet, wrapped around the tile's edges.
function fibres(random, field, size, { count, length, dark, light }) {
  for (let f = 0; f < count; f += 1) {
    let x = random() * size;
    let y = random() * size;
    let angle = random() * Math.PI * 2;
    const bend = (random() - 0.5) * 0.25;
    const n = length[0] + random() * (length[1] - length[0]);
    const strength = random() < 0.6 ? dark[0] + random() * (dark[1] - dark[0]) : -(light[0] + random() * (light[1] - light[0]));
    for (let k = 0; k < n; k += 1) {
      const i = ((Math.floor(y) % size) + size) % size;
      const j = ((Math.floor(x) % size) + size) % size;
      field[i * size + j] += strength * Math.sin((Math.PI * (k + 0.5)) / n); // (thinner at both ends)
      x += Math.cos(angle);
      y += Math.sin(angle);
      angle += bend;
    }
  }
}

const SEEDS = { grain: 7, laid: 19, linen: 31, aged: 43 };

/**
 * One tile as RGBA bytes (size x size), or null for 'plain'. Positive "darkness" is brown ink over the paper with that alpha;
 * negative is white light with that alpha (a fleck, a ridge catching the light).
 */
export function textureTile(id, size = TILE) {
  if (!SEEDS[id]) return null;
  const random = rng(SEEDS[id]);
  const dark = new Float32Array(size * size); // signed darkness
  const tint = new Float32Array(size * size); // share of the brown stain (aged)

  const blotch = noise(random, 8, size);
  const mottle = noise(random, 32, size);
  const fine = noise(random, 128, size);
  const speckle = () => random() - 0.5;
  const warp = id === 'linen' ? noise(random, 160, size, 14) : null;
  const weft = id === 'linen' ? noise(random, 14, size, 160) : null;

  const scale = size / TILE;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = y * size + x;
      let d = 0.012;
      if (id === 'grain') d += blotch(x, y) * 0.075 + mottle(x, y) * 0.055 + fine(x, y) * 0.045 + speckle() * 0.09;
      else if (id === 'laid') {
        d += blotch(x, y) * 0.04 + mottle(x, y) * 0.025 + speckle() * 0.05;
        // the wires of the mould: fine lines across, and every so often a heavier "chain line" down the sheet
        d += Math.cos((y / (8 * scale)) * Math.PI * 2) * 0.03 + fine(x, y) * 0.03; // (the periods divide the tile: no seam)
        const chain = x % Math.round(64 * scale);
        if (chain < Math.max(1, Math.round(2 * scale))) d += 0.065 + mottle(x, y) * 0.03;
      } else if (id === 'linen') {
        d += blotch(x, y) * 0.03 + speckle() * 0.04;
        d += warp(x, y) * 0.085 + weft(x, y) * 0.085; // threads each way
        d += (Math.cos((x / (4 * scale)) * Math.PI * 2) + Math.cos((y / (4 * scale)) * Math.PI * 2)) * 0.008; // (4: divides the tile)
      } else if (id === 'aged') {
        d += blotch(x, y) * 0.16 + mottle(x, y) * 0.08 + fine(x, y) * 0.04 + speckle() * 0.08;
        tint[i] = Math.max(0, blotch(y, x) * 1.4);
      }
      dark[i] = d;
    }
  }

  const length = [6 * scale, 22 * scale];
  const count = Math.round((id === 'linen' ? 120 : 900) * scale * scale);
  fibres(random, dark, size, { count, length, dark: [0.07, 0.17], light: [0.07, 0.13] });

  if (id === 'aged') {
    // foxing: the small brown spots old paper gets
    for (let s = 0; s < Math.round(70 * scale * scale); s += 1) {
      const cx = random() * size;
      const cy = random() * size;
      const r = (1.2 + random() ** 3 * 7) * scale;
      const strength = 0.08 + random() * 0.24;
      for (let y = Math.floor(cy - r); y <= cy + r; y += 1) {
        for (let x = Math.floor(cx - r); x <= cx + r; x += 1) {
          const dist = Math.hypot(x - cx, y - cy) / r;
          if (dist >= 1) continue;
          const i = (((y % size) + size) % size) * size + (((x % size) + size) % size);
          dark[i] += strength * (1 - dist * dist);
          tint[i] = Math.min(1, tint[i] + 1 - dist);
        }
      }
    }
  }

  const out = new Uint8ClampedArray(size * size * 4);
  const ink = id === 'aged' ? [122, 84, 36] : [94, 68, 38];
  const stain = [150, 82, 24];
  for (let i = 0; i < size * size; i += 1) {
    const d = dark[i];
    const k = i * 4;
    if (d >= 0) {
      const t = Math.min(1, tint[i]);
      out[k] = ink[0] + (stain[0] - ink[0]) * t;
      out[k + 1] = ink[1] + (stain[1] - ink[1]) * t;
      out[k + 2] = ink[2] + (stain[2] - ink[2]) * t;
      out[k + 3] = Math.min(0.5, d) * 255;
    } else {
      out[k] = 255;
      out[k + 1] = 253;
      out[k + 2] = 246;
      out[k + 3] = Math.min(0.5, -d) * 255;
    }
  }
  return out;
}

// ----- in the browser ------------------------------------------------------------------------------------------------------

const canvases = new Map();
const urls = new Map();

/** The tile as a canvas (made once per texture), or null for 'plain'. */
export function textureCanvas(id) {
  if (canvases.has(id)) return canvases.get(id);
  const data = textureTile(id);
  let canvas = null;
  if (data) {
    canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    canvas.getContext('2d').putImageData(new ImageData(data, TILE, TILE), 0, 0);
  }
  canvases.set(id, canvas);
  return canvas;
}

/** The tile as a `url(...)` for CSS, or 'none'. */
export function textureUrl(id) {
  if (!urls.has(id)) {
    const canvas = textureCanvas(id);
    urls.set(id, canvas ? `url("${canvas.toDataURL('image/png')}")` : 'none');
  }
  return urls.get(id);
}

/** The inner shading of a sheet's edges for CSS (`box-shadow: inset ...`), or 'none'. */
export function edgeShadow(id) {
  const e = EDGE[id] || EDGE.plain;
  if (!e.alpha) return 'none';
  return `inset 0 0 ${e.width}px rgba(${EDGE_COLOR.join(',')},${e.alpha})`;
}

/** Lays the texture and the edge shading over one page on a canvas: (sx, sy, w, h) is the page in canvas units, `zoom` its scale. */
export function drawTexture(ctx, id, sx, sy, w, h, zoom) {
  const tile = textureCanvas(id);
  if (!tile) return;
  const pattern = ctx.createPattern(tile, 'repeat');
  const k = (TILE_CSS / TILE) * zoom;
  pattern.setTransform(new DOMMatrix([k, 0, 0, k, sx, sy])); // (fixed to the page: it moves and grows with it)
  ctx.save();
  ctx.fillStyle = pattern;
  ctx.fillRect(sx, sy, w, h);

  const { alpha, width } = EDGE[id];
  const band = Math.min(width * zoom, w / 2, h / 2);
  if (alpha && band > 1) {
    const color = (a) => `rgba(${EDGE_COLOR.join(',')},${a})`;
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
      [sx, sy, sx + band, sy, sx, sy, band, h],
      [sx + w, sy, sx + w - band, sy, sx + w - band, sy, band, h],
      [sx, sy, sx, sy + band, sx, sy, w, band],
      [sx, sy + h, sx, sy + h - band, sx, sy + h - band, w, band],
    ]) {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, color(alpha));
      g.addColorStop(0.35, color(alpha * 0.4));
      g.addColorStop(1, color(0));
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    }
  }
  ctx.restore();
}
