import { describe, expect, it } from 'vitest';
import { DAY, DIFFS, dayOf, modernize } from '../core/state';
import { TEXTS } from '../core/texts';
import type { GameState, TravelEvent } from '../core/types';
import { Rng } from '../core/util';
import { Actions } from './actions';
import { CALENDAR, EXTRA_ROOM, calendarDay } from './events';
import { DATA, draft, game } from './fixture';
import { Sim } from './sim';

/** Two of the same game: one with an event at A from Tuesday to Friday, one without. */
const run = (x: Partial<TravelEvent> | null, days = 6, seed = 7) => {
  const s = game({ seed });
  const sim = new Sim(DATA, s);
  const act = new Actions(sim);
  const id = act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 30, { plan: { peak: 6, day: 6, eve: 10, first: 330, last: 1350 } }));
  const today = dayOf(s.min);
  if (x) s.events.push({ id: 'e1', kind: 'concert', city: 'Atown', lat: 51, lon: 3.7, radius: 5, start: (today + 1) * DAY, end: (today + 4) * DAY, mult: 2, pax: 0, income: 0, ...x });
  sim.events.changed();
  // only the event under test
  sim.events.surprise = () => null;
  return { sim, act, s, id, go: () => sim.advance((today + days) * DAY) };
};

describe('travel events', () => {
  it('bring extra travellers while they last, and report what they brought', () => {
    const a = run(null);
    const b = run({});
    const before = b.sim.events.info('e1')!;
    expect(before.pax).toBeGreaterThan(100);
    a.go();
    b.go();
    const pax = (r: typeof a) => r.sim.line(r.id).hist.map((h) => h.pax);
    const [p, q] = [pax(a), pax(b)];
    expect(q[2] / p[2]).toBeGreaterThan(1.25);
    expect(Math.abs(q[4] / p[4] - 1)).toBeLessThan(0.12);
    expect(b.s.events).toHaveLength(0);
    const n = b.s.news.find((x) => x.key === 'news.eventOver')!;
    expect(Number(n.args!.n)).toBeGreaterThan(before.pax * 0.5);
    expect(Number(n.args!.income)).toBeGreaterThan(0);
    const { gen, done, lost } = b.sim.count;
    expect(Math.abs(gen - done - lost - b.sim.inSystem())).toBeLessThan(gen * 1e-3 + 1);
  });
  it('leave the forecast for an ordinary weekday alone', () => {
    const { sim, act, s } = run({});
    const d = draft('train', ['A', 'D', 'C'], 'emu3', 2);
    const quiet = [act.expect(s.lines[0].id)!.pax, act.forecast(d).others];
    sim.advance((dayOf(s.min) + 1) * DAY + 60);
    s.lines[0].fame = 0.6;
    sim.net.volumes();
    expect(sim.events.on(s.events[0])).toBe(true);
    expect(act.expect(s.lines[0].id)!.pax / quiet[0]).toBeGreaterThan(0.9);
    expect(act.expect(s.lines[0].id)!.pax / quiet[0]).toBeLessThan(1.1);
    expect(Math.abs(act.forecast(d).others - quiet[1])).toBeLessThan(Math.abs(quiet[1]) * 0.15 + 20);
  });
  it('can be advertised and helped with hired vehicles, once and for money', () => {
    const { sim, s } = run({});
    const a = sim.events.info('e1')!;
    const cash = s.cash;
    sim.events.support('e1', 'promo');
    expect(s.cash).toBe(cash - a.promo);
    expect(sim.events.info('e1')!.pax / a.pax).toBeCloseTo(1.5, 1);
    expect(() => sim.events.support('e1', 'promo')).toThrow('have');
    sim.events.support('e1', 'room');
    expect(sim.events.room(['A', 'C'])).toBe(1);
    sim.advance((dayOf(s.min) + 1) * DAY + 60);
    expect(sim.events.room(['A', 'C'])).toBe(EXTRA_ROOM);
    expect(sim.events.room(['E'])).toBe(1);
    s.cash = 0;
    s.events.push({ ...s.events[0], id: 'e2', promo: false });
    expect(() => sim.events.support('e2', 'promo')).toThrow('money');
  });
  it('announces smaller events a few days ahead in cities we serve', () => {
    const { sim, s } = run(null);
    const fresh = Object.getPrototypeOf(sim.events).surprise as typeof sim.events.surprise;
    for (let i = 0; i < 40; i++) {
      s.events = [];
      const e = fresh.call(sim.events, new Rng(i))!;
      expect(e.start - s.min).toBeGreaterThan(DAY);
      expect(e.end).toBeGreaterThan(e.start);
      expect(['Atown', 'Ctown', '']).toContain(e.city);
      expect(e.mult).toBeGreaterThan(1.1);
    }
  });
  it('knows the yearly calendar, also around New Year', () => {
    expect(calendarDay(1, 1, 3)).toBe(0);
    expect(calendarDay(1, 1, 365)).toBe(365);
    for (const [key, , , , , m, d, days, mult] of CALENDAR) {
      expect(TEXTS[`event.${key}`], key).toBeTruthy();
      expect(new Date(Date.UTC(2026, m - 1, d)).getUTCDate(), key).toBe(d);
      expect(days).toBeGreaterThan(0);
      expect(mult).toBeGreaterThan(1);
    }
    for (const k of ['match', 'concert', 'fair', 'festival', 'sale', 'fuel']) expect(TEXTS[`event.${k}`], k).toBeTruthy();
  });
});

describe('a game saved before events existed', () => {
  it('opens with the current balance and no events', () => {
    const old = JSON.parse(JSON.stringify(game())) as GameState;
    delete (old as Partial<GameState>).events;
    old.diff = { ...DIFFS.relaxed, demand: 1.25, cost: 0.85 };
    const s = modernize(old);
    expect(s.events).toEqual([]);
    expect(s.diff).toEqual(DIFFS.relaxed);
    const own = modernize({ ...old, diff: { ...old.diff, id: 'custom', demand: 1.7 } });
    expect(own.diff.demand).toBe(1.7);
    const sim = new Sim(DATA, s);
    new Actions(sim).openLine(draft('train', ['A', 'C'], 'emu3', 2));
    sim.advance(s.min + 2 * DAY);
    expect(s.ledger.length).toBe(2);
  });
});
