import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Cities } from '../src/city/city';
import { DIFFS, newGame, DAY } from '../src/core/state';
import type { CityStop, GameData, Mode, RoadLeg } from '../src/core/types';
import { Actions, type Draft } from '../src/sim/actions';
import { DEFAULT_PLAN } from '../src/sim/schedule';
import { Sim } from '../src/sim/sim';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'));
const data: GameData = { rail: read('rail'), airports: read('airports'), airpairs: read('airpairs'), cities: read('cities'), vehicles: read('vehicles') };
type Level = 'relaxed' | 'normal' | 'hard' | 'realistic';
const start = (city: string, cc: string, level: Level = 'normal', live: 'off' | 'sim' = 'off') => {
  const c = data.cities.find((x) => x[0] === city && x[1] === cc)!;
  const s = newGame({ mode: 'career', name: 'Bot', color: '#fff', cc, city, lat: c[2], lon: c[3], diff: DIFFS[level], live: { trains: live, weather: live, roads: live }, seed: 11 });
  const sim = new Sim(data, s);
  return { sim, s, act: new Actions(sim), c };
};
const st = (name: string) => data.rail.nodes.find((x) => x.name === name)!.id;
const blank = (mode: Mode, stops: string[], x: Partial<Draft> = {}): Draft => ({ mode, name: '1', color: '#fff', stops, plan: { ...DEFAULT_PLAN[mode] }, fare: 1, type: null, count: 1, lease: false, ...x });

/** Suggested city lines are kept in a file so that the test runs without the map server. */
const LINES = new URL('./city-lines.json', import.meta.url);
const lines: Record<string, { stops: CityStop[]; road: RoadLeg[] }> = existsSync(LINES) ? JSON.parse(readFileSync(LINES, 'utf8')) : {};
async function cityLine(city: string, cc: string, mode: 'bus' | 'tram') {
  const key = `${cc}:${city}:${mode}`;
  if (!lines[key]) {
    const c = data.cities.find((x) => x[0] === city && x[1] === cc)!;
    let n = 0;
    const cities = new Cities(() => ({ name: city, cc, lat: c[2], lon: c[3], pop: c[4] }));
    lines[key] = await cities.suggest(c[2], c[3], mode, [], () => `${key}${n++}`);
    mkdirSync(new URL('.', LINES), { recursive: true });
    writeFileSync(LINES, JSON.stringify(lines));
  }
  return lines[key];
}
const eur = (x: number) => `${Math.round(x / 100) / 10}k`;

function first(sim: Sim, act: Actions, d: Draft) {
  const best = act.tune(d);
  if (!best) return null;
  Object.assign(d, best);
  const f = act.forecast(d);
  const q = act.quote(d);
  const veh = q.total;
  return { d, f, q, veh, payback: f.profit > 0 ? veh / f.profit : Infinity };
}

const net = (h: { rev: number; cost: number }[]) => h.reduce((a, d) => a + d.rev - d.cost, 0);
/** BALANCE_OUT=folder writes the full tables there. */
const report = (name: string, x: string) => process.env.BALANCE_OUT && writeFileSync(`${process.env.BALANCE_OUT}/${name}.txt`, x);

describe('playing the first two months on Normal', () => {
  const play = (name: string, sim: Sim, act: Actions, d: Draft, days = 60) => {
    const r = first(sim, act, d)!;
    for (const p of r.q.problems) if (p.key === 'licence') act.licence(String(p.args!.cc));
    const paid = act.quote(d).total;
    const id = act.openLine(d);
    const t = Date.now();
    sim.advance(sim.s.min + days * DAY);
    const l = sim.line(id);
    const w = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => net(l.hist.slice(i * 7, i * 7 + 7)) / 7);
    const all = sim.s.ledger.slice(-7).reduce((a, x) => a + x.tickets + x.subsidy + x.shops - x.running - x.crew - x.access - x.upkeep - x.other, 0) / 7;
    report(name, `${name}: forecast ${eur(r.f.profit)}/day, weekly averages ${w.map(eur).join(' ')}, company ${eur(all)}/day, paid ${(paid / 1e6).toFixed(2)}M, payback ${Math.round(paid / all)} days, pax ${l.hist.slice(-5).map((x) => Math.round(x.pax)).join(' ')} (forecast ${Math.round(r.f.pax)}), punct ${l.punct.toFixed(2)}, ${Date.now() - t} ms`);
    expect(Math.max(...w.slice(0, 5))).toBeGreaterThan(0);
    expect(paid / all).toBeGreaterThan(25);
    expect(paid / all).toBeLessThan(900);
  };
  it('bus in Ghent', async () => { const { sim, act } = start('Gent', 'BE'); const l = await cityLine('Gent', 'BE', 'bus'); play('bus', sim, act, blank('bus', l.stops.map((x) => x.id), { newStops: l.stops, road: l.road })); });
  it('tram in Graz', async () => { const { sim, act } = start('Graz', 'AT'); const l = await cityLine('Graz', 'AT', 'tram'); play('tram', sim, act, blank('tram', l.stops.map((x) => x.id), { newStops: l.stops, road: l.road })); });
  it('train from Ghent to Brussels', () => { const { sim, act } = start('Gent', 'BE'); play('train', sim, act, blank('train', ['Gent-Sint-Pieters', 'Aalst', 'Brussel-Zuid', 'Brussel-Centraal', 'Brussel-Noord'].map(st))); });
  it('flight from Brussels to Madrid', () => { const { sim, act } = start('Brussel', 'BE'); play('plane', sim, act, blank('plane', ['BRU', 'MAD'], { lease: true })); });
});

describe('a year on Hard, with disruptions', () => {
  it('is survivable for a careful player', () => {
    const { sim, act, s } = start('Gent', 'BE', 'hard', 'sim');
    const plans: string[][] = [
      ['Gent-Sint-Pieters', 'Aalst', 'Brussel-Zuid', 'Brussel-Centraal', 'Brussel-Noord'], ['Gent-Sint-Pieters', 'Brugge', 'Oostende'], ['Antwerpen-Centraal', 'Mechelen', 'Brussel-Noord', 'Brussel-Centraal', 'Brussel-Zuid'],
      ['Brussel-Zuid', 'Brussel-Centraal', 'Brussel-Noord', 'Leuven', 'Liège-Guillemins'], ['Brussel-Noord', 'Brussel-Centraal', 'Brussel-Zuid', 'Namur'], ['Gent-Sint-Pieters', 'Lokeren', 'Sint-Niklaas', 'Antwerpen-Centraal'],
    ];
    const log: string[] = [];
    let low = Infinity;
    const t = Date.now();
    for (let day = 0; day < 365; day++) {
      if (plans.length && day % 20 === 0) {
        const d = blank('train', plans[0].map(st), { name: `${day}` });
        const r = first(sim, act, d);
        if (r && !r.q.problems.length && r.f.profit > 0 && s.cash - r.q.total > 1.5e6) {
          act.openLine(d);
          plans.shift();
          log.push(`day ${day}: ${d.stops.length} stops, ${d.count}x ${d.type}, ${(r.q.total / 1e6).toFixed(1)}M, forecast ${eur(r.f.profit)}`);
        }
      }
      // a careful player picks the option that loses the least
      for (let h = 0; h < 4; h++) {
        sim.advance(s.min + DAY / 4);
        for (const x of s.disruptions) for (const hit of x.hits) if (!x.answer[hit.line]) {
          const o = sim.dis.options(x, hit.line).filter((y) => y.ok).sort((p, q) => p.cost + p.lost * 12 + p.delay * 60 - (q.cost + q.lost * 12 + q.delay * 60))[0];
          if (o) act.answer(x.id, hit.line, o.id);
        }
      }
      low = Math.min(low, s.cash);
      if (day % 60 === 59) log.push(`day ${day + 1}: cash ${(s.cash / 1e6).toFixed(1)}M, ${s.lines.length} lines, rep ${s.rep.toFixed(0)}, ${Math.round(s.ledger.at(-1)!.pax)} passengers, solved ${s.totals.solved}`);
    }
    report('hard', `${log.join('\n')}\nlowest cash ${(low / 1e6).toFixed(1)}M, ${Date.now() - t} ms`);
    expect(low).toBeGreaterThan(0);
    expect(s.cash).toBeGreaterThan(5e6);
    expect(s.lines.length).toBeGreaterThan(1);
  });
});

describe('speed', () => {
  it('runs 1,000 vehicles smoothly', async () => {
    const s = newGame({ mode: 'free', name: 'Big', color: '#fff', cc: 'BE', city: 'Gent', lat: 51.05, lon: 3.72, diff: DIFFS.normal, rich: true, live: { trains: 'sim', weather: 'sim', roads: 'sim' }, seed: 3 });
    const sim = new Sim(data, s);
    const act = new Actions(sim);
    for (const key of Object.keys(lines)) {
      const l = lines[key];
      const mode = key.split(':')[2] as Mode;
      act.openLine(blank(mode, l.stops.map((x) => x.id), { newStops: l.stops, road: l.road, type: mode === 'bus' ? 'citaro' : 'citadis302', count: 34, plan: { peak: 5, day: 5, eve: 5, first: 240, last: 1430 } }));
    }
    const big = data.rail.nodes.filter((n) => n.cc === 'BE' && n.pax > 5000).sort((a, b) => b.pax - a.pax);
    for (let i = 0; s.vehicles.length < 1000 && i < big.length - 1; i++) {
      const d = blank('train', [big[i].id, big[i + 1].id], { type: 'am08', count: 14, plan: { peak: 10, day: 10, eve: 10, first: 240, last: 1430 } });
      if (act.forecast(d).ok) act.openLine(d);
    }
    sim.advance(s.min + DAY);
    const t = performance.now();
    sim.advance(s.min + DAY);
    const ms = performance.now() - t;
    report('speed', `${s.vehicles.length} vehicles on ${s.lines.length} lines: one day takes ${Math.round(ms)} ms, ${Math.round(s.ledger.at(-1)!.pax)} passengers`);
    expect(s.vehicles.length).toBeGreaterThanOrEqual(900);
    // the fastest speed plays a day in 24 seconds
    expect(ms).toBeLessThan(6000);
  });
});

describe('first lines on Normal', () => {
  const bus: [string, string][] = [['Gent', 'BE'], ['Aalst', 'BE'], ['Utrecht', 'NL'], ['Lyon', 'FR'], ['Leipzig', 'DE'], ['Porto', 'PT'], ['Zaragoza', 'ES'], ['Graz', 'AT'], ['Basel', 'CH'], ['Leeds', 'GB'], ['Luxembourg', 'LU'], ['Madrid', 'ES'], ['Oudenaarde', 'BE']];
  const tram: [string, string][] = [['Gent', 'BE'], ['Lyon', 'FR'], ['Leipzig', 'DE'], ['Porto', 'PT'], ['Graz', 'AT'], ['Basel', 'CH']];
  const rail: [string, string, ...string[]][] = [
    ['Gent', 'BE', 'Gent-Sint-Pieters', 'Aalst', 'Brussel-Zuid', 'Brussel-Centraal', 'Brussel-Noord'], ['Gent', 'BE', 'Gent-Sint-Pieters', 'Brugge', 'Oostende'], ['Gent', 'BE', 'Gent-Sint-Pieters', 'Deinze', 'Waregem', 'Kortrijk'],
    ['Utrecht', 'NL', 'Utrecht Centraal', 'Amersfoort Centraal'], ['Porto', 'PT', 'Porto - Campanhã', 'Espinho', 'Ovar', 'Aveiro'], ['Leeds', 'GB', 'Leeds', 'York'], ['Graz', 'AT', 'Graz Hauptbahnhof', 'Bruck an der Mur'], ['Zaragoza', 'ES', 'Madrid-Puerta de Atocha', 'Barcelona - Sants'],
  ];
  const air: [string, string, string, string][] = [['Brussel', 'BE', 'BRU', 'MAD'], ['Lisboa', 'PT', 'LIS', 'OPO'], ['Lyon', 'FR', 'LYS', 'LIS'], ['London', 'GB', 'LHR', 'EDI'], ['Leipzig', 'DE', 'LEJ', 'MUC'], ['Wien', 'AT', 'VIE', 'ZRH']];
  const rows: string[] = [];
  const show = (name: string, r: ReturnType<typeof first>) => {
    if (!r) return rows.push(`${name}: no vehicle`);
    const { d, f, q } = r;
    rows.push(`${name}: ${d.count}x ${d.type} ${d.plan.peak}/${d.plan.day}/${d.plan.eve} pax ${Math.round(f.pax)} left ${Math.round(f.left)} rev ${eur(f.rev)} run ${eur(f.running)} crew ${eur(f.crew)} acc ${eur(f.access)} up ${eur(f.upkeep)} => ${eur(f.profit)} peak ${f.peak.toFixed(2)} pay ${Math.round(r.payback)}d ${d.lease ? 'lease ' : ''}total ${(q.total / 1e6).toFixed(2)}M ${q.problems.map((p) => p.key).join()}`);
  };
  it('shows a table', async () => {
    for (const [c, cc] of bus) { const { sim, act } = start(c, cc); const l = await cityLine(c, cc, 'bus'); show(`bus ${c}`, first(sim, act, blank('bus', l.stops.map((x) => x.id), { newStops: l.stops, road: l.road }))); }
    for (const [c, cc] of tram) { const { sim, act } = start(c, cc); const l = await cityLine(c, cc, 'tram'); show(`tram ${c}`, first(sim, act, blank('tram', l.stops.map((x) => x.id), { newStops: l.stops, road: l.road }))); }
    for (const [c, cc, ...s] of rail) { const { sim, act } = start(c, cc); show(`train ${s[0]}-${s.at(-1)}`, first(sim, act, blank('train', s.map(st)))); }
    for (const [c, cc, a, b] of air) { const { sim, act } = start(c, cc); show(`plane ${a}-${b}`, first(sim, act, blank('plane', [a, b], { lease: true }))); }
    report('survey', rows.join('\n'));
    expect(rows.length).toBe(bus.length + tram.length + rail.length + air.length);
  });
});
