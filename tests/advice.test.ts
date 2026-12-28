import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DAY, DIFFS, newGame } from '../src/core/state';
import { TEXTS } from '../src/core/texts';
import type { GameData } from '../src/core/types';
import { Actions, type Draft } from '../src/sim/actions';
import { Advisor, between } from '../src/sim/advice';
import { DEFAULT_PLAN } from '../src/sim/schedule';
import { Sim } from '../src/sim/sim';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'));
const data: GameData = { rail: read('rail'), airports: read('airports'), airpairs: read('airpairs'), cities: read('cities'), vehicles: read('vehicles') };
const st = (n: string) => data.rail.nodes.find((x) => x.name === n)!.id;
const start = (cc: string, city: string, level: 'relaxed' | 'normal') => {
  const c = data.cities.find((x) => x[0] === city && x[1] === cc)!;
  const s = newGame({ mode: 'career', name: 'Bot', color: '#fff', cc, city, lat: c[2], lon: c[3], diff: DIFFS[level], live: { trains: 'sim', weather: 'sim', roads: 'sim' }, seed: 5 });
  const sim = new Sim(data, s);
  const act = new Actions(sim);
  return { s, sim, act, adv: new Advisor(sim, act), c };
};
const blank = (stops: string[]): Draft => ({ mode: 'train', name: '1', color: '#fff', stops, plan: { ...DEFAULT_PLAN.train }, fare: 1, type: null, count: 1, lease: false });
const now = async () => {};

describe('train lines on Relaxed', () => {
  const lines = [['Gent-Sint-Pieters', 'Kortrijk'], ['Kortrijk', 'Brugge'], ['Charleroi-Central', 'Brussel-Zuid'], ['Namur', 'Liège-Guillemins'], ['Mechelen', 'Leuven'], ['Brugge', 'Oostende'], ['Aalst', 'Gent-Sint-Pieters'], ['Gent-Sint-Pieters', 'Antwerpen-Centraal']];
  it.each(lines)('%s – %s earns money as drawn', (a, b) => {
    const { act } = start('BE', 'Gent', 'relaxed');
    const d = blank([st(a), st(b)]);
    Object.assign(d, act.tune(d));
    expect(act.forecast(d).profit).toBeGreaterThan(2000);
  });
  it('a modest line already earns in its first week, close to the forecast', () => {
    const { act, sim, s } = start('BE', 'Gent', 'relaxed');
    const d = blank([st('Gent-Sint-Pieters'), st('Kortrijk')]);
    Object.assign(d, act.tune(d));
    const f = act.forecast(d);
    const id = act.openLine(d);
    sim.advance(s.min + 35 * DAY);
    const week = (i: number) => sim.line(id).hist.slice(i * 7, i * 7 + 7).reduce((x, h) => x + h.rev - h.cost, 0) / 7;
    expect(week(0)).toBeGreaterThan(0);
    expect(week(4)).toBeGreaterThan(f.profit * 0.6);
  });
});

describe('the adviser', () => {
  const cities: [string, string][] = [['BE', 'Gent'], ['NL', 'Utrecht'], ['FR', 'Lyon'], ['DE', 'Leipzig'], ['PT', 'Porto'], ['ES', 'Zaragoza'], ['AT', 'Graz'], ['CH', 'Basel'], ['GB', 'Leeds'], ['LU', 'Luxembourg']];
  it.each(cities)('suggests train lines that earn money in %s %s', async (cc, city) => {
    const { adv, act, s, c } = start(cc, city, 'relaxed');
    const list = await adv.propose(c[2], c[3], blank([]), now);
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) {
      expect(new Set(p.stops).size).toBe(p.stops.length);
      const d = { ...blank(p.stops), type: p.type, plan: p.plan, count: p.count };
      expect(act.forecast(d).profit).toBeGreaterThan(0);
      const q = act.quote(d);
      expect(q.problems).toEqual([]);
      expect(q.total).toBeLessThan(s.cash);
    }
  }, 30_000);
  it('turns a losing line into a good one, and each tip does what it says', async () => {
    const { adv, act } = start('BE', 'Gent', 'normal');
    const d = blank([st('Charleroi-Central'), st('Brussel-Zuid')]);
    Object.assign(d, act.tune(d));
    const was = act.forecast(d);
    expect(was.profit).toBeLessThan(0);
    const tips = await adv.improve(d, now);
    expect(tips.length).toBeGreaterThan(0);
    for (const x of tips) {
      expect(TEXTS[`tip.${x.key}`], x.key).toBeTruthy();
      expect(act.forecast({ ...d, ...x.patch }).profit - was.profit).toBeGreaterThanOrEqual(x.gain - 1);
    }
    expect(act.forecast({ ...d, ...tips[0].patch }).profit).toBeGreaterThan(0);
  });
  it('helps a line that already runs, and only buys the vehicles that are missing', async () => {
    const { adv, act, sim, s } = start('BE', 'Gent', 'relaxed');
    const d = blank([st('Gent-Sint-Pieters'), st('Brugge')]);
    Object.assign(d, act.tune(d));
    const id = act.openLine(d);
    const l = sim.line(id);
    const e: Draft = { id, mode: 'train', name: l.name, color: l.color, stops: [...l.stops], plan: { ...l.plan }, fare: 1, type: null, count: 0, lease: false };
    const tip = (await adv.improve(e, now)).find((x) => x.patch.stops)!;
    const next = { ...e, ...tip.patch };
    const f = act.forecast(next);
    expect(f.have).toBe(f.need);
    const cash = s.cash;
    act.openLine(next);
    expect(cash - s.cash).toBeCloseTo(tip.cost, 0);
    expect(sim.line(id).stops.length).toBeGreaterThan(2);
  });
  it('never adds a station twice on the way', () => {
    const { sim } = start('BE', 'Gent', 'relaxed');
    for (const [a, b] of [['Kortrijk', 'Brussel-Noord'], ['Lyon Part-Dieu', 'Paris Nord'], ['Leeds', 'London Paddington'], ['Oostende', 'Liège-Guillemins']]) {
      const l = between(sim.world, [st(a), st(b)], null);
      expect(new Set(l).size, `${a} ${b}`).toBe(l.length);
      expect([l[0], l.at(-1)]).toEqual([st(a), st(b)]);
    }
  });
});
