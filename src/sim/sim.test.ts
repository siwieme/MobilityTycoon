import { describe, expect, it } from 'vitest';
import { DAY } from '../core/state';
import { Actions } from './actions';
import { DATA, cityRoad, cityStops, draft, game } from './fixture';
import { Sim } from './sim';
import type { Response } from '../core/types';
import { nextSlot, slots } from './schedule';

const start = (o = {}) => {
  const sim = new Sim(DATA, game(o));
  return { sim, act: new Actions(sim), s: sim.s };
};
const balanced = (sim: Sim) => {
  const { gen, done, lost } = sim.count;
  const inside = sim.inSystem();
  expect(gen).toBeGreaterThan(0);
  expect(Math.abs(gen - done - lost - inside)).toBeLessThan(gen * 1e-3 + 1);
};

describe('track', () => {
  it('needs the right voltage and gauge', () => {
    const { act } = start();
    expect(act.forecast(draft('train', ['A', 'C'], 'emu3', 2)).ok).toBe(true);
    expect(act.forecast(draft('train', ['A', 'E'], 'emu3', 2)).err).toBe('volts');
    expect(act.forecast(draft('train', ['A', 'E'], 'emu25', 2)).ok).toBe(true);
    expect(act.forecast(draft('train', ['E', 'F'], 'dmu', 2)).err).toBe('gauge');
    expect(act.forecast(draft('train', ['E', 'F'], 'wide', 2)).ok).toBe(true);
  });
  it('opens up after electrifying', () => {
    const { sim, act, s } = start();
    const q = act.quoteProject('electrify', 'E', 'F');
    expect(q.ok).toBe(true);
    act.startProject('electrify', 'E', 'F');
    expect(sim.world.edges[5].v).toBe(0);
    sim.advance(s.min + (q.days + 1) * DAY);
    expect(sim.world.edges[5].v).toBeGreaterThan(0);
    expect(s.projects).toHaveLength(0);
  });
});

describe('timetable', () => {
  it('has departures in order and hands each one out once', () => {
    const x = slots({ peak: 15, day: 30, eve: 60, first: 330, last: 1380 });
    expect(x[0]).toBe(330);
    expect([...x].sort((a, b) => a - b)).toEqual(x);
    let t = -1;
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
      t = nextSlot(x, 400, t);
      expect(seen.has(t)).toBe(false);
      seen.add(t);
    }
  });
  it('runs about the planned number of trips', () => {
    const { sim, act, s } = start();
    const f = act.forecast(draft('train', ['A', 'B', 'C'], 'emu3', 3));
    const id = act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', f.need));
    sim.advance(s.min + 3 * DAY);
    const h = sim.line(id).hist.at(-1)!;
    expect(h.trips).toBeGreaterThan(f.trips * 0.88);
    expect(h.trips).toBeLessThan(f.trips * 1.1);
    expect(h.late / h.trips).toBeLessThan(0.3);
  });
});

describe('passengers', () => {
  it('are never lost or doubled, also with transfers and line changes', () => {
    const { sim, act, s } = start();
    const st = cityStops(7);
    const id = act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 4));
    act.openLine(draft('bus', st.map((x) => x.id), 'bus', 6, { newStops: st, road: cityRoad(st) }));
    act.openLine(draft('train', ['C', 'E'], 'emu25', 2));
    sim.advance(s.min + 2.4 * DAY);
    balanced(sim);
    expect(s.totals.transfers).toBeGreaterThan(50);
    act.closeLine(id);
    sim.advance(s.min + DAY);
    balanced(sim);
  });
  it('forecast and simulation agree', () => {
    const { sim, act, s } = start();
    s.diff.demand = 0.3;
    const d = draft('train', ['A', 'B', 'C'], 'emu3', 5);
    const f = act.forecast(d);
    const id = act.openLine(d);
    sim.line(id).fame = 1;
    sim.net.volumes();
    sim.advance(6 * DAY + 0);
    const h = sim.line(id).hist.at(-1)!;
    expect(h.pax / f.pax).toBeGreaterThan(0.75);
    expect(h.pax / f.pax).toBeLessThan(1.25);
    expect((h.rev - h.cost) / f.profit).toBeGreaterThan(0.6);
    expect((h.rev - h.cost) / f.profit).toBeLessThan(1.4);
  });
  it('leave crowded vehicles behind', () => {
    const { act } = start();
    const few = act.forecast(draft('train', ['A', 'C'], 'dmu', 1));
    const many = act.forecast(draft('train', ['A', 'C'], 'emu3', 6));
    expect(many.pax).toBeGreaterThan(few.pax);
  });
});

describe('planes', () => {
  it('respect range and runway', () => {
    const { act } = start();
    expect(act.forecast(draft('plane', ['BRU', 'MAD'], 'jet', 1)).ok).toBe(true);
    expect(act.forecast(draft('plane', ['BRU', 'TNY'], 'jet', 1)).err).toBe('runway');
    expect(act.forecast(draft('plane', ['BRU', 'TNY'], 'prop', 1)).ok).toBe(true);
    expect(act.forecast(draft('plane', ['BRU', 'MAD'], 'prop', 1)).err).toBe('range');
  });
  it('stop for a storm and start again', () => {
    const { sim, act, s } = start({ live: { trains: 'off', weather: 'sim', roads: 'off' } });
    act.openLine(draft('plane', ['BRU', 'MAD'], 'jet', 2));
    s.weather.BRU = { wind: 60, gust: 190, vis: 8, snow: 0, storm: false, temp: 8 };
    sim.advance(s.min + 60);
    const d = s.disruptions.find((x) => x.airport === 'BRU')!;
    expect(d.closed).toBe(true);
    expect(sim.dis.options(d, s.lines[0].id).some((o) => o.id === 'divert' && o.ok)).toBe(true);
    sim.advance(s.min + 2 * DAY);
    expect(s.disruptions.includes(d)).toBe(false);
    balanced(sim);
  });
});

describe('disruptions', () => {
  const closed = (r: Response, mode: 'train' | 'tram' = 'train') => {
    const { sim, act, s } = start();
    const st = cityStops(8);
    const id =
      mode === 'train'
        ? act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 5))
        : act.openLine(draft('tram', st.map((x) => x.id), 'tram', 5, { newStops: st, road: cityRoad(st) }));
    sim.advance(5 * DAY + 6.5 * 60);
    const cash = s.cash;
    const pax = s.totals.pax;
    const rt = sim.net.rts.get(id)!;
    const k = mode === 'train' ? 1 : 4;
    const d = (sim.dis as unknown as { add: (x: object, h: number) => { id: string; cost: number; end: number } }).add(
      mode === 'train'
        ? { kind: 'block', src: 'sim', cause: 'signal', closed: true, mult: 1, lat: 50.9, lon: 4.2, edges: [sim.world.edges[rt.legs[k].path!.edges[0]].key], hits: [] }
        : { kind: 'road', src: 'sim', cause: 'sewer', closed: true, mult: 1, lat: 51, lon: 3.7, hits: [{ line: id, leg: k }] },
      8,
    );
    const o = sim.dis.options(sim.dis.get(d.id)!, id).find((x) => x.id === r)!;
    if (o.ok) act.answer(d.id, id, r);
    sim.advance(s.min + 10 * 60);
    balanced(sim);
    return { o, pax: s.totals.pax - pax, cost: d.cost, money: s.cash - cash };
  };
  it('each answer does what its preview says', () => {
    const wait = closed('wait');
    const detour = closed('detour');
    const bus = closed('bus');
    const turn = closed('turn');
    expect(detour.o.ok).toBe(true);
    expect(detour.pax).toBeGreaterThan(wait.pax);
    expect(bus.pax).toBeGreaterThan(turn.pax);
    expect(bus.cost).toBeGreaterThan(bus.o.cost * 0.4);
    expect(bus.cost).toBeLessThan(bus.o.cost * 2);
    expect(turn.cost).toBeLessThan(bus.cost);
  });
  it('trams cannot detour, but buses can replace them', () => {
    expect(closed('detour', 'tram').o.ok).toBe(false);
    expect(closed('bus', 'tram').pax).toBeGreaterThan(closed('wait', 'tram').pax);
  });
  it('keep coming when live feeds are quiet, more often on Hard', () => {
    const count = (incidents: number) => {
      const { sim, act, s } = start({ live: { trains: 'live', weather: 'off', roads: 'live' } });
      s.diff.incidents = incidents;
      act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 4));
      let n = 0;
      for (let i = 0; i < 60; i++) {
        sim.advance(s.min + DAY);
        n += sim.dis.fresh.splice(0).length;
      }
      return n;
    };
    const normal = count(1);
    expect(normal).toBeGreaterThan(3);
    expect(count(3)).toBeGreaterThan(normal);
  });
  it('live events hit the line they are on', () => {
    const { sim, act, s } = start({ live: { trains: 'live', weather: 'off', roads: 'off' } });
    act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 4));
    s.diff.incidents = 0;
    sim.dis.direct = true;
    sim.advance(5 * DAY + 6 * 60); // nothing goes wrong on the first day
    sim.dis.offer([
      { id: 'far', src: 'trains', text: 'elsewhere', at: [[48, 2]], closed: true, hours: 3 },
      { id: 'x1', src: 'trains', text: 'between A and B', at: [[51.0, 3.7], [50.95, 4.0]], closed: true, hours: 3 },
    ]);
    sim.advance(s.min + 61);
    expect(s.disruptions.filter((d) => d.src === 'live').map((d) => d.text)).toEqual(['between A and B']);
    expect(s.seenLive).toEqual(['x1']);
  });
  it('live events can name stations instead of places', () => {
    const { sim, act, s } = start({ live: { trains: 'live', weather: 'off', roads: 'off' } });
    act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 4));
    s.diff.incidents = 0;
    sim.dis.direct = true;
    sim.advance(5 * DAY + 6 * 60); // nothing goes wrong on the first day
    sim.dis.offer([{ id: 'n1', src: 'trains', text: 'B to C', at: [], between: [['B', 'C']], closed: true, hours: 3 }]);
    sim.advance(s.min + 61);
    const d = s.disruptions.find((x) => x.src === 'live')!;
    expect(d.closed).toBe(true);
    expect(d.lat).toBeGreaterThan(0);
    expect(new Set(d.hits.map((h) => h.leg))).toEqual(new Set([1]));
  });
  it('a busy feed does not bury the player', () => {
    const { sim, act, s } = start({ live: { trains: 'live', weather: 'off', roads: 'off' } });
    act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 4));
    sim.dis.offer(Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, src: 'trains' as const, text: 'x', at: [], between: [['A', 'B']], closed: i % 2 === 0, hours: 6 })));
    let n = 0;
    for (let i = 0; i < 30; i++) {
      sim.advance(s.min + DAY);
      n += sim.dis.fresh.splice(0).length;
    }
    expect(s.seenLive.length).toBeGreaterThan(1);
    expect(n).toBeLessThan(20);
  });
  it('a broken vehicle can be replaced by a spare', () => {
    const { sim, act, s } = start();
    const id = act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 3));
    act.buy('emu3', 1, false);
    sim.advance(s.min + 300);
    while (![...sim.runs.values()].some((r) => r.phase === 'move')) sim.advance(s.min + 1);
    const d = sim.dis.breakdown([sim.net.rts.get(id)!], 5)!;
    act.answer(d.id, id, 'spare');
    sim.advance(s.min + 30);
    expect(s.vehicles.find((v) => v.id === d.vehicle)!.line).toBeNull();
    expect(s.vehicles.filter((v) => v.line === id)).toHaveLength(3);
    balanced(sim);
  });
});

describe('saves', () => {
  it('continue where they stopped', () => {
    const { sim, act, s } = start();
    act.openLine(draft('train', ['A', 'B', 'C'], 'emu3', 4));
    sim.advance(s.min + 1.3 * DAY);
    const copy = new Sim(DATA, JSON.parse(JSON.stringify(sim.save())));
    expect(copy.s.cash).toBe(s.cash);
    expect([...copy.runs.values()].map((r) => [r.stop, r.t1])).toEqual([...sim.runs.values()].map((r) => [r.stop, r.t1]));
    copy.advance(s.min + DAY);
    balanced(copy);
  });
});

describe('money', () => {
  it('blocks what you cannot pay', () => {
    const { act, s } = start({ diff: { ...game().diff, cash: 1e6 } });
    expect(act.quote(draft('train', ['A', 'C'], 'emu3', 2)).problems.map((p) => p.key)).toContain('money');
    expect(() => act.openLine(draft('train', ['A', 'C'], 'emu3', 2))).toThrow('money');
    expect(s.lines).toHaveLength(0);
  });
  it('career needs a licence abroad', () => {
    const { act } = start({ mode: 'career' });
    expect(act.quote(draft('train', ['E', 'F'], 'wide', 1)).problems[0].key).toBe('licence');
  });
});
