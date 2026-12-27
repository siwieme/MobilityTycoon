import { describe, expect, it } from 'vitest';
import { DAY } from '../core/state';
import type { Disruption, Response, Weather } from '../core/types';
import { Actions } from './actions';
import { DATA, cityRoad, cityStops, draft, game } from './fixture';
import { Sim } from './sim';

/** Every kind of disruption with every answer: possible answers work, and the line recovers. */
const SNOW: Weather = { wind: 14, gust: 22, vis: 10, snow: 1.5, storm: false, temp: -2 };
const GALE: Weather = { wind: 60, gust: 190, vis: 8, snow: 0, storm: false, temp: 8 };
type Kind = 'rail closed' | 'rail slow' | 'tram closed' | 'tram slow' | 'bus closed' | 'bus slow' | 'breakdown' | 'snow' | 'gale';
const KINDS: Kind[] = ['rail closed', 'rail slow', 'tram closed', 'tram slow', 'bus closed', 'bus slow', 'breakdown', 'snow', 'gale'];

function scene(kind: Kind) {
  const sim = new Sim(DATA, game({ live: { trains: 'off', weather: kind === 'snow' || kind === 'gale' ? 'sim' : 'off', roads: 'off' } }));
  const act = new Actions(sim);
  const s = sim.s;
  const st = cityStops(8);
  const road = { newStops: st, road: cityRoad(st) };
  const mode = kind === 'snow' || kind === 'gale' ? 'plane' : kind.startsWith('tram') ? 'tram' : kind.startsWith('bus') ? 'bus' : 'train';
  const id =
    mode === 'plane' ? act.openLine(draft('plane', ['BRU', 'MAD'], 'jet', 2))
    : mode === 'train' ? act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 5))
    : act.openLine(draft(mode, st.map((x) => x.id), mode, 5, road));
  if (kind === 'breakdown') act.buy('emu3', 1, false);
  sim.advance(5 * DAY + 6.5 * 60);
  const rt = sim.net.rts.get(id)!;
  const add = (x: object) => (sim.dis as unknown as { add: (x: object, h: number) => Disruption }).add({ src: 'sim', cause: 'signal', hits: [], lat: 50.9, lon: 4.2, ...x }, 6);
  const closed = kind.endsWith('closed');
  let d: Disruption;
  if (kind === 'breakdown') {
    while (![...sim.runs.values()].some((r) => r.phase === 'move')) sim.advance(s.min + 1);
    d = sim.dis.breakdown([rt], 5)!;
  } else if (mode === 'plane') {
    for (const x of [...s.disruptions]) x.end = s.min;
    sim.advance(s.min + 1);
    s.weather.BRU = { ...(kind === 'snow' ? SNOW : GALE) };
    while (!s.disruptions.some((x) => x.airport === 'BRU') && s.min < 6 * DAY) sim.advance(s.min + 10);
    d = s.disruptions.find((x) => x.airport === 'BRU')!;
  } else if (mode === 'train') d = add({ kind: closed ? 'block' : 'slow', closed, mult: closed ? 1 : 2, edges: [sim.world.edges[rt.legs[1].path!.edges[0]].key] });
  else d = add({ kind: 'road', closed, mult: closed ? 1 : 2.2, hits: [{ line: id, leg: 4 }] });
  return { sim, act, s, id, d };
}

const seen = new Set<Response>();
describe.each(KINDS)('%s', (kind) => {
  const first = scene(kind);
  const all = first.sim.dis.options(first.d, first.id);
  it('offers something', () => {
    expect(all.filter((o) => o.ok).length).toBeGreaterThan(1);
    for (const o of all) {
      expect([o.delay, o.cost, o.lost].every((x) => Number.isFinite(x) && x >= 0), `${o.id}: ${o.delay} ${o.cost} ${o.lost}`).toBe(true);
      expect(o.ok || !!o.why, o.id).toBe(true);
    }
  });
  it.each(all.filter((o) => o.ok).map((o) => o.id))('%s', (r) => {
    const { sim, act, s, id, d } = scene(kind);
    seen.add(r);
    const rep = s.rep;
    act.answer(d.id, id, r);
    expect(d.answer[id]).toBe(r);
    expect(s.rep).toBeGreaterThan(rep);
    sim.advance(s.min + 2 * DAY);
    expect(s.disruptions.includes(d), 'is over').toBe(false);
    expect(s.totals.solved).toBeGreaterThan(0);
    // nobody lost or doubled, and vehicles carry people again
    const { gen, done, lost } = sim.count;
    expect(Math.abs(gen - done - lost - sim.inSystem())).toBeLessThan(gen * 1e-3 + 1);
    const before = s.totals.pax;
    sim.advance(s.min + DAY);
    expect(s.totals.pax - before).toBeGreaterThan(20);
  });
});
it('every kind of answer was tried', () => {
  expect([...seen].sort()).toEqual(['bus', 'cancel', 'deice', 'detour', 'divert', 'reduce', 'rescue', 'spare', 'turn', 'wait']);
});
