import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import { shapeOutline } from '../lib/shapeRecognition';

import { EXCALIDRAW_FREEDRAW_SIZE_FACTOR, eraserHits } from './eraser';
export { EXCALIDRAW_FREEDRAW_SIZE_FACTOR, eraserHits };

// Visible width (screen px) of a perfect-freehand stroke at a given
// pressure with our STROKE_OPTIONS — measured: 2 * size * ease(0.5 - 0.6 * (0.5 - p)).
export function inkWidth(size, pressure = 0.5) {
  return 2 * size * Math.sin((Math.PI / 2) * (0.5 - 0.6 * (0.5 - pressure)));
}

const TAU = Math.PI * 2;
const normAngle = (a) => ((a % TAU) + TAU) % TAU;

// A recognized shape (screen coords, see lib/shapeRecognition.js) as real
// Excalidraw elements in scene coords — lines, rectangles and ellipses stay
// editable afterwards (drag a line's ends, resize/rotate a rectangle).
// Clean geometry (roughness 0), same colour/width/opacity as the ink.
export function shapeToElements(shape, toScene, style) {
  const common = {
    strokeColor: style.color,
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: style.strokeWidth,
    strokeStyle: 'solid',
    roughness: 0,
    opacity: style.opacity ?? 100,
    roundness: null,
  };
  const linear = (pts) => {
    const scene = pts.map(toScene);
    const o = scene[0];
    return { type: 'line', x: o.x, y: o.y, points: scene.map((p) => [p.x - o.x, p.y - o.y]), ...common };
  };
  let skeleton;
  switch (shape.type) {
    case 'line':
    case 'polyline':
      skeleton = linear(shape.points);
      break;
    case 'arc':
      skeleton = linear(shapeOutline(shape).filter((_, i, a) => i % 2 === 0 || i === a.length - 1));
      break;
    case 'polygon':
      skeleton = linear(shapeOutline(shape));
      break;
    case 'rectangle': {
      const c = toScene({ x: shape.cx, y: shape.cy });
      const w = shape.w / style.zoom;
      const h = shape.h / style.zoom;
      skeleton = { type: 'rectangle', x: c.x - w / 2, y: c.y - h / 2, width: w, height: h, angle: normAngle(shape.angle), ...common };
      break;
    }
    case 'ellipse': {
      const c = toScene({ x: shape.cx, y: shape.cy });
      const rx = shape.rx / style.zoom;
      const ry = shape.ry / style.zoom;
      skeleton = { type: 'ellipse', x: c.x - rx, y: c.y - ry, width: 2 * rx, height: 2 * ry, angle: normAngle(shape.angle), ...common };
      break;
    }
    default:
      return [];
  }
  return convertToExcalidrawElements([skeleton], { regenerateIds: true });
}
