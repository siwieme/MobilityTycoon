import { describe, expect, it } from 'vitest';
import { DAY, dayOf } from '../core/state';
import type { Charter } from '../core/types';
import { Rng } from '../core/util';
import { Actions } from './actions';
import { Charters } from './charters';
import { DATA, draft, game } from './fixture';
import { Sim } from './sim';

const make = (x: Partial<Charter> = {}) => {
  const s = game();
  const sim = new Sim(DATA, s);
  const act = new Actions(sim);
  sim.events.surprise = () => null;
  sim.charters.request = () => null;
  const c: Charter = {
    id: 'h1', kind: 'school', mode: 'coach', client: 'school:BE:Atown', again: 0, from: { name: 'Atown', lat: 51, lon: 3.7 }, to: { name: 'Btown', lat: 50.95, lon: 4 }, people: 200, size: 4, km: 40, min: 45,
    leave: (dayOf(s.min) + 3) * DAY + 480, stay: 360, until: (dayOf(s.min) + 2) * DAY + 1200, pay: 6000, state: 'offer', own: [], hired: 0, hire: 0, cost: 0, late: 0, ...x,
  };
  s.charters.push(c);
  s.depots.push({ id: 'd', kind: 'road', place: 'A', level: 3 }, { id: 'd2', kind: 'rail', place: 'A', level: 3 });
  // nothing goes wrong unless a test wants it
  sim.rng.next = () => 0.99;
  // what private trips brought, apart from everything else that costs money
  const earned = () => [...s.ledger, s.today].reduce((a, d) => a + (d.charter ?? 0), 0);
  return { s, sim, act, c, earned };
};

describe('private trips', () => {
  it('can be done with hired vehicles only, for a small profit', () => {
    const { s, sim, c, earned } = make();
    const i = sim.charters.info('h1');
    expect(i.hired).toBe(4);
    expect(i.profit).toBeGreaterThan(0);
    expect(i.profit).toBeLessThan(c.pay * 0.25);
    sim.charters.accept('h1', i.picks);
    sim.advance(Charters.end(c) + 60);
    expect(s.charters).toHaveLength(0);
    expect(earned()).toBeCloseTo(i.profit);
    expect(s.clients['school:BE:Atown']).toBe(1);
    expect(s.news[0].key).toBe('news.charter');
  });
  it('uses our own free buses, keeps them out of service, and gives them back', () => {
    const { s, sim, act, c, earned } = make();
    act.buy('bus', 5, false);
    const i = sim.charters.info('h1');
    expect(i.picks).toEqual({ bus: 3 });
    expect(i.hired).toBe(0);
    expect(i.profit).toBeGreaterThan(sim.charters.info('h1', { bus: 1 }).profit);
    sim.charters.accept('h1', i.picks);
    const own = s.vehicles.filter((v) => v.charter === 'h1');
    expect(own).toHaveLength(3);
    expect(() => act.sell([own[0].id])).toThrow('charter');
    expect(s.vehicles).toHaveLength(5);
    expect(() => act.assign([own[0].id], null)).toThrow('charter');
    sim.advance(c.leave + 60);
    expect(c.state).toBe('out');
    sim.advance(Charters.end(c) + 60);
    expect(s.vehicles.filter((v) => v.charter)).toHaveLength(0);
    expect(own[0].km).toBeCloseTo(80);
    expect(earned()).toBe(6000);
  });
  it('takes only trains a line can spare, and returns them to it', () => {
    const { s, sim, act, c } = make({ kind: 'fans', mode: 'train', people: 600, size: 2, from: { name: 'A', lat: 51, lon: 3.7, id: 'A' }, to: { name: 'C', lat: 50.85, lon: 4.35, id: 'C' }, km: 52, min: 40, pay: 15000 });
    const id = act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 1, { plan: { peak: 60, day: 60, eve: 60, first: 330, last: 1350 } }));
    const need = sim.net.rts.get(id)!.need;
    act.buy('emu3', need, false, id);
    // one more than needed
    expect(sim.charters.info('h1').picks).toEqual({ emu3: 1 });
    expect(sim.charters.info('h1').hired).toBe(1);
    sim.charters.accept('h1', { emu3: 1 });
    sim.advance(c.leave + 60);
    expect(s.vehicles.filter((v) => v.line === id)).toHaveLength(need);
    sim.advance(Charters.end(c) + 60);
    expect(s.vehicles.filter((v) => v.line === id)).toHaveLength(need + 1);
    const { gen, done, lost } = sim.count;
    expect(Math.abs(gen - done - lost - sim.inSystem())).toBeLessThan(gen * 1e-3 + 1);
  });
  it('survives a line that closes and a save in the middle of the trip', () => {
    const { s, sim, act, c } = make({ kind: 'fans', mode: 'train', people: 300, size: 1, from: { name: 'A', lat: 51, lon: 3.7, id: 'A' }, to: { name: 'C', lat: 50.85, lon: 4.35, id: 'C' } });
    const id = act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 9, { plan: { peak: 60, day: 60, eve: 60, first: 330, last: 1350 } }));
    sim.charters.accept('h1', { emu3: 1 });
    sim.advance(c.leave + 60);
    act.closeLine(id);
    const again = new Sim(DATA, JSON.parse(JSON.stringify(sim.save())));
    again.advance(Charters.end(c) + 120);
    expect(again.s.charters).toHaveLength(0);
    expect(again.s.vehicles.every((v) => !v.charter && !v.line)).toBe(true);
    expect(s.charters).toHaveLength(1);
  });
  it('pays less and disappoints when it is late', () => {
    const { s, sim, c, earned } = make();
    sim.charters.accept('h1', {});
    sim.rng.next = () => 0.001;
    sim.advance(c.leave + DAY);
    expect(c.late).toBeGreaterThan(30);
    expect(earned()).toBeCloseTo(c.pay * 0.85 - c.hire);
    expect(s.clients['school:BE:Atown']).toBeUndefined();
  });
  it('disappears when nobody answers, and can be declined', () => {
    const { s, sim, c } = make();
    sim.advance(c.until + 60);
    expect(s.charters).toHaveLength(0);
    expect(() => sim.charters.accept('h1', {})).toThrow('expired');
    const b = make();
    b.sim.charters.decline('h1');
    expect(b.s.charters).toHaveLength(0);
  });
});

describe('requests', () => {
  it('come by themselves once a line runs, and stay limited', () => {
    const s = game({ seed: 3 });
    const sim = new Sim(DATA, s);
    new Actions(sim).openLine(draft('train', ['A', 'B', 'C'], 'emu3', 9));
    let seen = 0;
    let most = 0;
    for (let d = 0; d < 40; d++) {
      const before = new Set(s.charters.map((c) => c.id));
      sim.advance((dayOf(s.min) + 1) * DAY);
      seen += s.charters.filter((c) => !before.has(c.id)).length;
      most = Math.max(most, s.charters.filter((c) => c.state === 'offer').length);
      if (d === 2) expect(seen).toBeGreaterThan(0);
    }
    expect(seen).toBeGreaterThan(5);
    expect(most).toBeLessThanOrEqual(4);
  });
  it('are always sensible: a destination elsewhere, a fair price, time to answer', () => {
    const s = game();
    const sim = new Sim(DATA, s);
    const act = new Actions(sim);
    act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 9));
    act.openLine(draft('plane', ['BRU', 'MAD'], 'jet', 2));
    const rng = new Rng(4);
    const modes = new Set<string>();
    for (let i = 0; i < 120; i++) {
      s.charters = [];
      const c = sim.charters.request(rng);
      if (!c) continue;
      modes.add(c.mode);
      expect(c.from.name).not.toBe(c.to.name);
      expect(c.km).toBeGreaterThan(8);
      expect(c.until).toBeGreaterThan(s.min + DAY);
      expect(c.pay).toBeGreaterThan(500);
      expect(sim.charters.info(c.id).profit).toBeGreaterThan(0);
      for (const t of DATA.vehicles.filter((v) => v.kind === c.mode)) expect(Number.isFinite((sim.charters as unknown as { runCost: (c: Charter, t: unknown) => number }).runCost(c, t))).toBe(true);
    }
    expect([...modes].sort()).toEqual(['coach', 'plane', 'train']);
  });
  it('include shuttle buses for events nearby', () => {
    const s = game();
    const sim = new Sim(DATA, s);
    new Actions(sim).openLine(draft('train', ['A', 'B', 'C'], 'emu3', 9));
    const d = dayOf(s.min);
    s.events.push({ id: 'e1', kind: 'festival', city: 'Atown', lat: 51.03, lon: 3.72, radius: 5, start: (d + 3) * DAY, end: (d + 5) * DAY, mult: 1.5, pax: 0, income: 0 });
    const c = (sim.charters as unknown as { shuttle: (e: string, r: Rng) => Charter }).shuttle('e1', new Rng(2));
    expect(c.kind).toBe('shuttle');
    expect(c.leave).toBeGreaterThan(s.events[0].start);
    expect(Charters.end(c)).toBeLessThanOrEqual(s.events[0].end);
    expect(sim.charters.info(c.id).profit).toBeGreaterThan(0);
  });
});
