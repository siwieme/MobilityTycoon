import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DAY, DIFFS, newGame } from '../src/core/state';
import type { AdKind, GameData, Mode } from '../src/core/types';
import { Actions, type Draft } from '../src/sim/actions';
import { ADS, FADE, Promotion, popularity } from '../src/sim/popular';
import { DEFAULT_PLAN } from '../src/sim/schedule';
import { Sim } from '../src/sim/sim';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'));
const data: GameData = { rail: read('rail'), airports: read('airports'), airpairs: read('airpairs'), cities: read('cities'), vehicles: read('vehicles') };
const lines = JSON.parse(readFileSync(new URL('./city-lines.json', import.meta.url), 'utf8'));
const st = (n: string) => data.rail.nodes.find((x) => x.name === n)!.id;

function open(mode: Mode, stops: string[], x: Partial<Draft> = {}) {
  const c = data.cities.find((y) => y[0] === 'Gent' && y[1] === 'BE')!;
  const s = newGame({ mode: 'career', name: 'B', color: '#fff', cc: 'BE', city: 'Gent', lat: c[2], lon: c[3], diff: { ...DIFFS.normal, cash: 5e8 }, live: { trains: 'off', weather: 'off', roads: 'off' }, seed: 11 });
  const sim = new Sim(data, s);
  sim.events.surprise = () => null;
  const act = new Actions(sim);
  const d: Draft = { mode, name: '1', color: '#fff', stops, plan: { ...DEFAULT_PLAN[mode] }, fare: 1, type: null, count: 1, lease: false, ...x };
  Object.assign(d, act.tune(d)!);
  for (const p of act.quote(d).problems) if (p.key === 'licence') act.licence(String(p.args!.cc));
  const id = act.openLine(d);
  sim.advance(3 * DAY + 60);
  return { sim, s, id };
}
const bus = () => { const l = lines['BE:Gent:bus']; return open('bus', l.stops.map((x: { id: string }) => x.id), { newStops: l.stops, road: l.road }); };

describe('a campaign brings about what its forecast says', () => {
  const cases: [string, AdKind, () => ReturnType<typeof open>][] = [
    ['bus in Ghent', 'online', bus],
    ['bus in Ghent', 'big', bus],
    ['train Ghent–Kortrijk', 'online', () => open('train', ['Gent-Sint-Pieters', 'Deinze', 'Waregem', 'Kortrijk'].map(st))],
    ['flight Brussels–Madrid', 'local', () => open('plane', ['BRU', 'MAD'], { lease: true })],
  ];
  it.each(cases)('%s, %s', { timeout: 60_000 }, (_name, kind, make) => {
    const { sim, s, id } = make();
    const x = popularity(sim, id)!.ads.find((a) => a.kind === kind)!;
    new Promotion(sim).advertise(id, kind);
    sim.advance(s.min + (ADS[kind].days + FADE + 1) * DAY);
    const ad = sim.line(id).ad!;
    expect(ad.pax / x.pax).toBeGreaterThan(0.6);
    expect(ad.pax / x.pax).toBeLessThan(1.8);
    expect(ad.income / x.income).toBeGreaterThan(0.6);
    expect(ad.income / x.income).toBeLessThan(1.8);
  });
});
