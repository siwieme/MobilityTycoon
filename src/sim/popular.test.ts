import { describe, expect, it } from 'vitest';
import { DAY, dayOf, dayType, modernize } from '../core/state';
import type { Line } from '../core/types';
import { Actions } from './actions';
import { DATA, draft, game } from './fixture';
import { ADS, FADE, FREE_PAUSE, Promotion, adLift, hype, mood, nextWeekend, popularity } from './popular';
import { Sim } from './sim';
import { result, summary } from './summary';

const run = (n = 30) => {
  const s = game();
  const sim = new Sim(DATA, s);
  const act = new Actions(sim);
  const id = act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', n, { plan: { peak: 6, day: 6, eve: 10, first: 330, last: 1350 } }));
  sim.events.surprise = () => null;
  sim.charters.request = () => null;
  const l = () => sim.line(id);
  return { s, sim, act, id, l, pr: new Promotion(sim), days: (d: number) => sim.advance((dayOf(s.min) + d) * DAY) };
};
const pax = (l: Line, n: number) => l.hist.slice(-n).reduce((a, h) => a + h.pax, 0);

describe('regulars', () => {
  it('grow while passengers are satisfied, bring more people, and leave again after bad days', () => {
    const { l, days, sim } = run();
    l().fame = 1;
    days(8);
    const early = pax(l(), 7);
    days(63);
    expect(l().regulars).toBeGreaterThan(0.3);
    expect(pax(l(), 7) / early).toBeGreaterThan(1.1);
    const top = l().regulars;
    // two weeks of late trains and crowds
    for (let i = 0; i < 14; i++) {
      l().punct = 0.5;
      l().crowd = 1.2;
      days(1);
    }
    expect(l().regulars).toBeLessThan(top * 0.75);
    expect(l().regulars).toBeGreaterThan(0);
    sim.net.volumes();
  });
  it('depend on punctuality, room, price and comfort', () => {
    const { l } = run();
    const base = { ...l(), punct: 0.95, crowd: 0.5, hist: [] };
    const at = (x: Partial<Line>, c = 3) => mood({ ...base, ...x }, c).goal;
    expect(at({})).toBeCloseTo(0.6);
    for (const x of [{ punct: 0.7 }, { crowd: 1.1 }, { fare: 1.5 }]) expect(at(x)).toBeLessThan(at({}) - 0.05);
    expect(at({}, 1)).toBeLessThan(at({}));
    expect(at({ deals: ['pass'] })).toBeGreaterThan(at({}));
  });
});

describe('campaigns', () => {
  it('cost money, bring extra passengers, and fade', () => {
    const a = run();
    const b = run();
    for (const x of [a, b]) x.days(2);
    const offer = popularity(b.sim, b.id)!.ads.find((x) => x.kind === 'big')!;
    expect(offer.pax).toBeGreaterThan(0);
    const cash = b.s.cash;
    b.pr.advertise(b.id, 'big');
    expect(cash - b.s.cash).toBe(offer.cost);
    expect(() => b.pr.advertise(b.id, 'local')).toThrow('have');
    expect(adLift(b.l(), b.s.min + 1)).toBeCloseTo(ADS.big.lift);
    for (const x of [a, b]) x.days(5);
    expect(b.l().fame).toBeGreaterThan(a.l().fame + 0.05);
    for (const x of [a, b]) x.days(15);
    expect(pax(b.l(), 14) / pax(a.l(), 14)).toBeGreaterThan(1.12);
    for (const x of [a, b]) x.days(ADS.big.days + FADE - 18);
    expect(hype(b.l(), b.s.min)).toBe(1);
    expect(b.s.news.some((n) => n.key === 'news.adOver')).toBe(true);
    expect(b.l().ad!.pax).toBeGreaterThan(offer.pax * 0.3);
    // people have just seen it: a repeat works less well
    expect(popularity(b.sim, b.id)!.fresh).toBeLessThan(0.75);
    const { gen, done, lost } = b.sim.count;
    expect(Math.abs(gen - done - lost - b.sim.inSystem())).toBeLessThan(gen * 1e-3 + 1);
  });
  it('do not change the forecast for an ordinary day', () => {
    const { act, id, pr, days } = run();
    days(2);
    const before = act.expect(id)!.pax;
    pr.advertise(id, 'big');
    expect(act.expect(id)!.pax).toBeCloseTo(before, 3);
  });
  it('are refused without money', () => {
    const { s, id, pr, days } = run();
    days(1);
    s.cash = 10;
    expect(() => pr.advertise(id, 'big')).toThrow('money');
    expect(s.cash).toBe(10);
  });
});

describe('offers', () => {
  it('make a weekend free: many people, no ticket income, more regulars', () => {
    const [a, b] = [run(), run()];
    for (const x of [a, b]) x.days(1);
    b.pr.freeWeekend(b.id);
    const sat = nextWeekend(b.s.min);
    expect(dayType(dayOf(sat))).toBe(1);
    expect(b.l().free).toEqual({ start: sat, end: sat + 2 * DAY });
    for (const x of [a, b]) x.sim.advance(sat + 2 * DAY);
    const i = b.l().hist.length - 2;
    expect(b.l().hist[i].pax / a.l().hist[i].pax).toBeGreaterThan(1.4);
    expect(b.s.ledger.at(-1)!.tickets).toBeLessThan(a.s.ledger.at(-1)!.tickets * 0.05);
    expect(b.l().regulars).toBeGreaterThan(a.l().regulars);
    expect(() => b.pr.freeWeekend(b.id)).toThrow('soon');
    b.s.min += FREE_PAUSE * DAY;
    expect(() => b.pr.freeWeekend(b.id)).not.toThrow();
  });
  it('lower the price with season tickets, and can be switched off', () => {
    const { sim, id, pr, l, days } = run();
    days(1);
    const fare = () => sim.net.itins[0].legs[0].fare;
    const f = fare();
    pr.deal(id, 'pass', true);
    expect(fare() / f).toBeCloseTo(0.83);
    pr.deal(id, 'pass', true);
    expect(l().deals).toEqual(['pass']);
    pr.deal(id, 'pass', false);
    expect(fare()).toBeCloseTo(f);
  });
});

describe('daily summary', () => {
  it('counts the day like the ledger and points to what matters', () => {
    const { sim, s, id, days } = run(2);
    expect(summary(sim).day).toBeNull();
    days(3);
    const x = summary(sim);
    expect(x.result).toBeCloseTo(result(s.ledger.at(-1)!));
    // two trains cannot run a six-minute timetable
    expect(x.bad.some((p) => p.key === 'short' && p.line === id)).toBe(true);
    expect(x.next.key).toBe('short');
  });
  it('works without lines and with every line closed', () => {
    const { sim, act, id, days } = run();
    days(2);
    act.closeLine(id);
    expect(summary(sim).next.key).toBe('start');
  });
});

it('opens games from before regulars and charters', () => {
  const { s, sim, days } = run();
  days(3);
  const old = JSON.parse(JSON.stringify(sim.save()));
  delete old.charters;
  delete old.clients;
  for (const l of old.lines) {
    delete l.regulars;
    for (const h of l.hist) delete h.known, delete h.regs;
  }
  for (const d of old.ledger) delete d.charter;
  const again = new Sim(DATA, modernize(old));
  again.advance(old.min + 3 * DAY);
  expect(again.s.lines[0].regulars).toBeGreaterThanOrEqual(0);
  expect(Number.isFinite(again.s.cash)).toBe(true);
  expect(Number.isFinite(summary(again).usual)).toBe(true);
  expect(s.lines).toHaveLength(1);
});
