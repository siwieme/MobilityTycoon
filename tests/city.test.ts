import { describe, expect, it } from 'vitest';
import { catchment } from '../src/city/city';
import { Streets } from '../src/city/streets';
import type { TileData } from '../src/city/tiles';
import { parseFile } from '../src/core/save';
import { game } from '../src/sim/fixture';

// a block of streets of about 700 by 1100 m, with tram track along the south side
type P = [number, number];
const [W, E, S, N] = [3.7, 3.71, 51, 51.01];
const road = (cls: string, ...pts: P[]) => ({ cls, name: cls, pts });
const tile = (x: Partial<TileData> = {}): TileData => ({
  z: 14, trams: [], works: [], stops: [], names: [], blocks: [],
  roads: [road('primary', [W, S], [E, S]), road('minor', [E, S], [E, N]), road('minor', [W, S], [W, N]), road('minor', [W, N], [E, N])],
  ...x,
});

describe('streets', () => {
  it('follow the streets, not a straight line', () => {
    const r = new Streets([tile()], 'bus').route([W, S], [E, N])!;
    expect(r.km).toBeGreaterThan(1.7);
    expect(r.km).toBeLessThan(1.95);
    expect(r.min).toBeGreaterThan(3);
  });
  it('join small gaps between two map tiles', () => {
    const gap = 0.00002;
    const west = tile({ roads: [road('primary', [W, S], [3.705 - gap, S])] });
    const east = tile({ roads: [road('primary', [3.705 + gap, S], [E, S])] });
    expect(new Streets([west, east], 'bus').route([W, S], [E, S])).not.toBeNull();
  });
  it('give nothing across a real gap', () => {
    const t = tile({ roads: [road('primary', [W, S], [E, S]), road('primary', [W, S + 0.05], [E, S + 0.05])] });
    expect(new Streets([t], 'bus').route([W, S], [E, S + 0.05])).toBeNull();
  });
  it('trams use existing track for free and pay for the rest', () => {
    const t = tile({ trams: [[[W, S], [E, S]]] });
    const s = new Streets([t], 'tram');
    expect(s.route([W, S], [E, S])!.newKm).toBeLessThan(0.05);
    const up = s.route([W, S], [E, N])!;
    expect(up.newKm).toBeGreaterThan(1);
    expect(up.newKm).toBeLessThan(1.3);
  });
});

it('people near a stop count, those far away do not', () => {
  const blocks = [{ p: [W, S] as P, pop: 1000, jobs: 100 }, { p: [W, S + 0.02] as P, pop: 5000, jobs: 5000 }];
  expect(catchment([tile({ blocks })], S, W, 200000)).toEqual({ pop: 1000, jobs: 70 });
  // a village cannot have more than its own people
  expect(catchment([tile({ blocks })], S, W, 1000).pop).toBe(550);
});

it('a save file comes back the same, and other files are refused', () => {
  const s = game();
  expect(parseFile(JSON.stringify(s))).toEqual(JSON.parse(JSON.stringify(s)));
  for (const bad of ['{}', 'null', '[]', '{"v":1}', JSON.stringify({ ...s, v: 99 }), JSON.stringify({ ...s, cash: 'x' })]) expect(() => parseFile(bad)).toThrow('badfile');
});
