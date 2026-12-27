import type { Mode } from '../core/types';

/** Vehicle markers seen from above, pointing up. The body takes the line colour. */
export function vehicleIcon(mode: Mode, color: string, size = 72): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.scale(size / 36, size / 36);
  g.lineJoin = 'round';
  if (mode === 'plane') {
    g.translate(18, 18);
    const p = new Path2D('M0,-15 C1.8,-15 2.4,-11 2.4,-8 L2.4,-4 L14,4 L14,7.4 L2.4,3.6 L1.9,9.6 L5.6,12.6 L5.6,14.8 L0,13.2 L-5.6,14.8 L-5.6,12.6 L-1.9,9.6 L-2.4,3.6 L-14,7.4 L-14,4 L-2.4,-4 L-2.4,-8 C-2.4,-11 -1.8,-15 0,-15 Z');
    g.lineWidth = 2.6;
    g.strokeStyle = '#0a0f16';
    g.stroke(p);
    g.fillStyle = color;
    g.fill(p);
    g.fillStyle = 'rgba(255,255,255,.75)';
    g.fillRect(-1.1, -12, 2.2, 2.4);
    return c.getContext('2d')!.getImageData(0, 0, size, size);
  }
  const [w, h] = { train: [9, 27], tram: [8.5, 22], bus: [9.5, 19], coach: [9.5, 20] }[mode];
  const x = 18 - w / 2;
  const y = 18 - h / 2;
  g.beginPath();
  if (mode === 'train') {
    g.moveTo(x, y + h);
    g.lineTo(x, y + 9);
    g.quadraticCurveTo(x, y, 18, y);
    g.quadraticCurveTo(x + w, y, x + w, y + 9);
    g.lineTo(x + w, y + h);
    g.closePath();
  } else g.roundRect(x, y, w, h, mode === 'tram' ? [4, 4, 2.5, 2.5] : 2.6);
  g.strokeStyle = '#0a0f16';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = color;
  g.fill();
  // windscreen and roof
  g.fillStyle = 'rgba(8,14,22,.82)';
  g.beginPath();
  g.roundRect(x + 1.6, y + (mode === 'train' ? 4.2 : 1.8), w - 3.2, 3, 1.2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,.34)';
  if (mode === 'train') for (const k of [10, 16.5]) g.fillRect(x + 2.4, y + k, w - 4.8, 4.2);
  else if (mode === 'tram') for (const k of [7, 14]) g.fillRect(x + 2.2, y + k, w - 4.4, 5);
  else g.fillRect(x + 2.4, y + 7.5, w - 4.8, h - 11);
  return g.getImageData(0, 0, size, size);
}
