import { describe, expect, it } from 'vitest';
import { DAY, dayOf } from '../core/state';
import { Actions } from './actions';
import { DATA, draft, game } from './fixture';
import { announce, calendar, lineSeason, nextHoliday, onHoliday } from './season';
import { AIR, SCHOOL } from './season-data';
import type { Itin } from './network';
import { Sim } from './sim';
import { World } from './world';

const day = (iso: string) => Math.round((Date.parse(iso) - Date.UTC(2026, 0, 1)) / 86_400_000);
const show = (d: number) => new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
const year = (y: number) => Array.from({ length: 365 }, (_, i) => day(`${y}-01-01`) + i);

describe('school holidays', () => {
  it('cover every day of 2026 and 2027 for all ten countries', () => {
    expect(Object.keys(SCHOOL)).toHaveLength(10);
    for (const s of Object.values(SCHOOL)) expect([...s.matchAll(/\d+/g)].reduce((a, m) => a + Number(m[0]), 0)).toBe(730);
  });
  it('match the published dates', () => {
    // Belgium, Dutch-speaking schools: 6-19 April and 1 July-31 August 2026
    expect(onHoliday('BE', day('2026-04-10'))).toBeGreaterThan(0.5);
    for (const cc of Object.keys(SCHOOL)) {
      expect(onHoliday(cc, day('2026-12-26')), cc).toBeGreaterThan(0.9);
      expect(onHoliday(cc, day('2026-08-05')), cc).toBeGreaterThan(0.6);
      expect(onHoliday(cc, day('2026-11-24')), cc).toBeLessThan(0.1);
    }
    expect(onHoliday('BE', day('2026-07-20'))).toBe(1);
    expect(onHoliday('BE', day('2026-03-10'))).toBeLessThan(0.1);
    expect(nextHoliday('LU', day('2026-03-02'))).toMatchObject({ name: 'easter', from: day('2026-03-28'), to: day('2026-04-12'), spread: false });
    expect(nextHoliday('FR', day('2026-01-20'))).toMatchObject({ name: 'winter', spread: true });
    expect(nextHoliday('PT', day('2026-07-15'))).toMatchObject({ name: 'summer' });
    expect(nextHoliday('NL', day('2026-11-20'))).toMatchObject({ name: 'christmas' });
  });
  it('go on in later years, with spring following Easter', () => {
    for (const y of [2028, 2031, 2040]) for (const cc of Object.keys(SCHOOL)) {
      const n = year(y).reduce((a, d) => a + onHoliday(cc, d), 0);
      const known = year(2027).reduce((a, d) => a + onHoliday(cc, d), 0);
      expect(Math.abs(n - known), `${cc} ${y}`).toBeLessThan(12);
      expect(onHoliday(cc, day(`${y}-12-28`)), `${cc} ${y}`).toBeGreaterThan(0.9);
      let d = day(`${y}-01-15`);
      // never the same holiday twice, never stuck
      for (let i = 0; i < 8; i++) {
        const h = nextHoliday(cc, d)!;
        expect(h.to).toBeGreaterThanOrEqual(h.from);
        expect(h.to).toBeGreaterThanOrEqual(d);
        d = h.to + 1;
      }
    }
    // Easter 2028 is on 16 April
    expect(onHoliday('LU', day('2028-04-16'))).toBe(1);
  });
});

const world = new World({ ...DATA, airports: [...DATA.airports, { ...DATA.airports[0], id: 'PMI', name: 'Palma', cc: 'ES', lat: 39.55, lon: 2.73 }, { ...DATA.airports[0], id: 'INN', name: 'Innsbruck', cc: 'AT', lat: 47.26, lon: 11.34 }], rail: { ...DATA.rail, nodes: [...DATA.rail.nodes, { id: 'S', name: 'Oostende', lat: 51.228, lon: 2.926, cc: 'BE', pax: 7000 }, { id: 'T', name: 'St. Anton', lat: 47.13, lon: 10.268, cc: 'AT', pax: 900 }] } });
const trip = (kind: Itin['kind'], o: string, d: string) => ({ kind, o, d, legs: [], base: 1 }) as unknown as Itin;
const on = (kind: Itin['kind'], o: string, d: string, iso: string) => world.seasons.at(trip(kind, o, d), day(iso));

describe('seasons', () => {
  it('bring as many people over a year as before', () => {
    for (const t of [trip('local', 'A', 'B'), trip('rail', 'A', 'C'), trip('rail', 'A', 'S'), trip('rail', 'A', 'T'), trip('air', 'BRU', 'MAD'), trip('air', 'BRU', 'PMI'), trip('air', 'BRU', 'INN')])
      for (const y of [2026, 2027, 2030]) {
        const avg = year(y).reduce((a, d) => a + world.seasons.at(t, d), 0) / 365;
        expect(avg, `${t.o}-${t.d} ${y}`).toBeGreaterThan(0.93);
        expect(avg, `${t.o}-${t.d} ${y}`).toBeLessThan(1.09);
      }
  });
  it('are quiet in town, busy at the coast and in the mountains at the right time', () => {
    expect(on('local', 'A', 'B', '2026-07-22')).toBeLessThan(0.87);
    expect(on('local', 'A', 'B', '2026-10-07')).toBeGreaterThan(1.03);
    expect(on('rail', 'A', 'S', '2026-07-22')).toBeGreaterThan(1.4);
    expect(on('rail', 'A', 'S', '2026-01-20')).toBeLessThan(0.85);
    expect(on('rail', 'A', 'T', '2026-02-10')).toBeGreaterThan(1.5);
    expect(on('rail', 'A', 'T', '2026-05-12')).toBeLessThan(0.75);
  });
  it('follow the real months of each airport', () => {
    expect(Object.keys(AIR).length).toBeGreaterThan(150);
    expect(on('air', 'BRU', 'PMI', '2026-07-22') / on('air', 'BRU', 'PMI', '2026-01-20')).toBeGreaterThan(4);
    expect(on('air', 'BRU', 'INN', '2026-02-10')).toBeGreaterThan(2);
    const madrid = on('air', 'BRU', 'MAD', '2026-07-22');
    expect(madrid).toBeGreaterThan(1.1);
    expect(madrid).toBeLessThan(1.45);
  });
  it('change gradually, except when a school holiday begins', () => {
    for (const t of [trip('rail', 'A', 'S'), trip('air', 'BRU', 'PMI')])
      for (const d of year(2026)) {
        const jump = Math.abs(onHoliday('BE', d) - onHoliday('BE', d + 1)) + Math.abs(onHoliday('ES', d) - onHoliday('ES', d + 1));
        if (!jump) expect(Math.abs(world.seasons.at(t, d + 1) - world.seasons.at(t, d)), show(d)).toBeLessThan(0.05);
      }
  });
});

describe('in the game', () => {
  const open = () => {
    const s = game();
    const sim = new Sim(DATA, s);
    const act = new Actions(sim);
    sim.events.surprise = () => null;
    sim.charters.request = () => null;
    const id = act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 30, { plan: { peak: 6, day: 6, eve: 10, first: 330, last: 1350 } }));
    return { s, sim, act, id };
  };
  it('leave the forecast alone but change who travels', () => {
    const { s, sim, act, id } = open();
    const l = sim.line(id);
    l.fame = 1;
    const set = (iso: string) => {
      s.min = day(iso) * DAY;
      sim.net.volumes();
      return [act.expect(id)!.pax, sim.net.itins.reduce((a, it) => a + it.daily, 0)];
    };
    const [a, x] = set('2026-07-22');
    const [b, y] = set('2026-10-07');
    expect(a).toBeCloseTo(b, 3);
    expect(x / y).toBeLessThan(0.9);
    const z = lineSeason(sim, id)!;
    expect(z.year).toHaveLength(12);
    expect(z.now).toBeGreaterThan(1);
    expect(z.year[6]).toBeLessThan(z.year[9]);
    const f = act.forecast(draft('plane', ['BRU', 'MAD'], 'jet', 2));
    expect(f.year[7]).toBeGreaterThan(f.year[0]);
    expect(Number.isFinite(f.now)).toBe(true);
  });
  it('are announced once, four days ahead', () => {
    const { s, sim } = open();
    const h = nextHoliday('BE', dayOf(s.min))!;
    sim.advance((h.from + 2) * DAY);
    const n = s.news.filter((x) => x.key === 'news.holiday' && x.args?.cc === 'BE');
    expect(n).toHaveLength(1);
    expect(n[0].args).toMatchObject({ holiday: h.name, day: h.from * DAY });
    expect(calendar(sim).holidays[0].from).toBeLessThanOrEqual(dayOf(s.min));
    announce(sim);
  });
  it('work without any line', () => {
    const sim = new Sim(DATA, game());
    expect(calendar(sim).lines).toEqual([]);
    expect(calendar(sim).holidays).toHaveLength(1);
    expect(lineSeason(sim, 'x')).toBeNull();
  });
});
