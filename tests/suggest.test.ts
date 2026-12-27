import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Cities } from '../src/city/city';
import { haversineKm } from '../src/core/geo';
import { DIFFS, newGame } from '../src/core/state';
import type { GameData } from '../src/core/types';
import { Actions, type Draft } from '../src/sim/actions';
import { DEFAULT_PLAN } from '../src/sim/schedule';
import { Sim } from '../src/sim/sim';

/** Reads the real map, so only with LIVE=1: the line the game itself suggests must earn money on Normal. */
const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'));
const START: [string, string][] = [['Gent', 'BE'], ['Utrecht', 'NL'], ['Lyon', 'FR'], ['Leipzig', 'DE'], ['Porto', 'PT'], ['Zaragoza', 'ES'], ['Graz', 'AT'], ['Basel', 'CH'], ['Leeds', 'GB'], ['Luxembourg', 'LU']];
describe.runIf(process.env.LIVE)('the suggested bus line', () => {
  const data: GameData = { rail: read('rail'), airports: read('airports'), airpairs: read('airpairs'), cities: read('cities'), vehicles: read('vehicles') };
  it.concurrent.each(START)('%s', async (city, cc) => {
    const c = data.cities.find((x) => x[0] === city && (x[1] === cc || (cc === 'GB' && x[1] === 'UK')))!;
    const s = newGame({ mode: 'career', name: 'Bot', color: '#fff', cc: c[1], city, lat: c[2], lon: c[3], diff: DIFFS.normal, live: { trains: 'off', weather: 'off', roads: 'off' }, seed: 11 });
    const act = new Actions(new Sim(data, s));
    const at = (la: number, lo: number) => {
      const near = data.cities.filter((x) => Math.abs(x[2] - la) < 0.1 && haversineKm(la, lo, x[2], x[3]) < 5).sort((a, b) => b[4] - a[4])[0];
      return near ? { name: near[0], cc: near[1], lat: near[2], lon: near[3], pop: near[4] } : null;
    };
    const out: string[] = [];
    let n = 0;
    const profit = async (la: number, lo: number) => {
      const l = await new Cities(at).suggest(la, lo, 'bus', [], () => `t${n++}`);
      const d: Draft = { mode: 'bus', name: '1', color: '#fff', stops: l.stops.map((x) => x.id), newStops: l.stops, road: l.road, plan: { ...DEFAULT_PLAN.bus }, fare: 1, type: null, count: 1, lease: false };
      Object.assign(d, act.tune(d));
      const f = act.forecast(d);
      out.push(`${Math.round(f.profit)}/day, ${Math.round(f.pax)} pax, ${d.count}x ${d.type}, every ${d.plan.peak}/${d.plan.day}/${d.plan.eve}, ${l.stops.length} stops`);
      return f.profit;
    };
    const mid = await profit(c[2], c[3]);
    await profit(c[2] - 0.022, c[3]).catch(() => out.push('no line'));
    console.log(`${city}: centre ${out[0]} | 2.4 km south ${out[1]}`);
    expect(mid).toBeGreaterThan(0);
  }, 60_000);
});
