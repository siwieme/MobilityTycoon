import { haversineKm } from '../core/geo';
import { dayOf, FAME0, emptyDay, nextId } from '../core/state';
import { clamp } from '../core/util';
import type { CityStop, DepotKind, EdgeUpgrade, Line, Mode, NewLink, Plan, Project, Response, RoadLeg, VehicleType } from '../core/types';
import { depotKind } from '../core/types';
import { DEPOT_COST, DEPOT_ROOM, GATE_TURNS, LICENCE, LICENCE_REP, concessionCost, creditLimit, depotUpgrade, gateCost, leaseDay, leaseDeposit, parked, resale, room, stationCost } from './economy';
import { AIR_NAV, CREW, STOP_FEE, RAIL_SUPPORT_PAX, SUBSIDY, TRACK_FEE, landingFee, railSupport } from './fares';
import { Network, compileLine, rideKm, type LineRt } from './network';
import { DWELL, shareOfDay, slots } from './schedule';
import type { Sim } from './sim';
import type { Edge } from './world';

/** A line the player is drawing or changing. */
export interface Draft {
  id?: string;
  mode: Mode;
  name: string;
  color: string;
  stops: string[];
  road?: RoadLeg[];
  /** stops placed while drawing */
  newStops?: CityStop[];
  plan: Plan;
  fare: number;
  type: string | null;
  count: number;
  lease: boolean;
}
export interface QuoteItem {
  key: 'contract' | 'stations' | 'gates' | 'stops' | 'track' | 'depot' | 'vehicles' | 'deposit';
  n: number;
  cost: number;
}
export interface Quote {
  items: QuoteItem[];
  total: number;
  /** what still blocks opening */
  problems: { key: string; args?: Record<string, string | number> }[];
}
export interface Forecast {
  ok: boolean;
  err: string | null;
  errArgs?: { a: string; b: string };
  need: number;
  have: number;
  cycle: number;
  run: number;
  km: number;
  legs: { km: number; min: number }[];
  pax: number;
  left: number;
  /** everybody who makes these trips, by any means */
  market: number;
  rev: number;
  /** public service payment, part of rev */
  support: number;
  running: number;
  crew: number;
  access: number;
  upkeep: number;
  profit: number;
  /** busiest load over the day, 0..1 or more */
  peak: number;
  trips: number;
  /** change in passengers on the player's other lines */
  others: number;
  /** how busy this line would be today and in every month, 1 = average */
  now: number;
  year: number[];
}

export type Expected = Omit<Forecast, 'others' | 'now' | 'year'>;

export const STOP_COST: Partial<Record<Mode, number>> = { bus: 6_000, tram: 35_000, coach: 10_000 };
export const TRACK_COST = 1_100_000;
export const UPGRADE = {
  electrify: { km: 600_000, days: 0.35 },
  double: { km: 2_400_000, days: 0.8 },
  speed: { km: 1_100_000, days: 0.5 },
  link: { km: 5_000_000, days: 1.1 },
};

export interface Suggestion {
  type: string;
  ok: boolean;
  err: string | null;
  need: number;
  pax: number;
  profit: number;
  cost: number;
  /** days until the vehicles have paid for themselves */
  payback: number;
  afford: boolean;
}

/** Daily profit after setting money aside for the vehicles, plus a little for every passenger carried. */
const worth = (x: Suggestion) => x.profit - x.cost / 900 + x.pax * 0.05;

/** Timetables to try, from rare to frequent. */
const PLANS: Record<Mode, [number, number, number][]> = {
  bus: [[60, 60, 60], [30, 60, 60], [20, 30, 60], [15, 20, 30], [12, 15, 30], [10, 12, 20], [8, 10, 20], [6, 8, 15], [5, 6, 12]],
  tram: [[20, 30, 30], [15, 20, 30], [12, 15, 20], [10, 12, 20], [8, 10, 20], [6, 8, 15], [5, 6, 12]],
  train: [[240, 240, 240], [120, 120, 240], [60, 120, 120], [60, 60, 120], [30, 60, 60], [30, 30, 60], [20, 30, 60], [15, 30, 60], [15, 20, 30], [10, 15, 30]],
  coach: [[720, 720, 720], [360, 360, 720], [240, 240, 360], [180, 180, 240], [120, 120, 240], [60, 120, 120], [60, 60, 120], [30, 60, 120]],
  plane: [[1440, 1440, 1440], [720, 720, 720], [480, 480, 480], [360, 360, 360], [240, 240, 240], [180, 180, 180], [120, 120, 120], [90, 90, 90], [60, 60, 60]],
};

/** Expected results of one line on an average weekday, with full vehicles taken into account. */
export function estimate(sim: Sim, net: Network, rt: LineRt, lease = false, as: LineRt = rt, more = 1): Expected {
  const c = sim.s.diff.cost;
  const full = rt.slots.length * 2;
  const share = rt.have ? Math.min(1, rt.have / rt.need) : 0;
  const trips = full * share;
  const n = rt.legs.length;
  const per = new Array(24).fill(0);
  for (const m of rt.slots) per[Math.min(23, Math.floor(m / 60))]++;
  const mine = net.itins.flatMap((it) => it.legs.filter((l) => l.l === as).map((l) => ({ it, l })));
  let pax = 0;
  let rev = 0;
  let left = 0;
  let peak = 0;
  let support = 0;
  // work in blocks of three hours: people shift a little when a vehicle is full
  for (let h = 0; h < 24; h += 3) {
    const cap = (per[h] + per[h + 1] + per[h + 2]) * share * rt.cap;
    const load = [new Float64Array(n), new Float64Array(n)];
    let want = 0;
    let money = 0;
    let sup = 0;
    for (const { it, l } of mine) {
      const x = it.base * more * shareOfDay(it.kind, h * 60, h * 60 + 180);
      want += x;
      money += x * l.fare;
      if (rt.mode === 'train') sup += x * railSupport(rideKm(as, l.from, l.to));
      const d = load[l.from < l.to ? 0 : 1];
      for (let i = Math.min(l.from, l.to); i < Math.max(l.from, l.to); i++) d[i] += x;
    }
    const top = Math.max(0, ...load[0], ...load[1]);
    const f = top > cap ? cap / Math.max(top, 1e-9) : 1;
    if (cap > 0) peak = Math.max(peak, top / cap);
    pax += want * f;
    left += want * (1 - f);
    rev += money * f;
    support += sup * f;
  }
  support *= Math.min(1, RAIL_SUPPORT_PAX / Math.max(pax, 1)) * sim.s.diff.subsidy;
  if (rt.mode === 'bus' || rt.mode === 'tram') {
    const part = rt.line.stops.filter((id) => {
      const st = sim.world.places.get(id)?.stop;
      return st && (rt.line.id === '~draft' || as.line.id === '~draft' || sim.s.concessions.includes(`${st.cc}:${st.city}`));
    }).length / rt.line.stops.length;
    support = pax * part * SUBSIDY * sim.s.diff.subsidy;
  }
  rev += support;
  const km = rt.legs.reduce((a, l) => a + l.km, 0);
  const avg = (g: (t: VehicleType) => number) => (rt.types.length ? rt.types.reduce((a, t) => a + g(t), 0) / rt.types.length : 0);
  const running = trips * km * avg((t) => t.km) * c;
  const crew = trips * rt.legs.reduce((a, l) => a + l.min + DWELL[rt.mode], 0) * CREW[rt.mode] * avg((t) => (rt.mode === 'plane' ? 0.4 + t.cap / 250 : rt.mode === 'train' ? 0.6 + t.cap / 700 : 1)) * c;
  let access = n * STOP_FEE[rt.mode];
  for (const l of rt.legs) {
    if (rt.mode === 'train') access += l.km * (TRACK_FEE[sim.world.place(l.from).cc] ?? 3) * avg((t) => 0.55 + t.cap / 900);
    if (rt.mode === 'plane') access += avg((t) => landingFee(t.cap)) + l.km * AIR_NAV;
  }
  access *= trips * c;
  const upkeep = rt.have * avg((t) => t.maint * c + (lease ? leaseDay(t) : 0));
  return {
    ok: rt.ok, err: rt.err, errArgs: rt.errArgs, need: rt.need, have: rt.have, cycle: rt.cycle, run: rt.run, km,
    legs: rt.legs.map((l) => ({ km: l.km, min: l.min })), pax, left, market: new Set(mine.map((x) => x.it)).values().reduce((a, x) => a + x.pool, 0) * sim.s.diff.demand, rev, support, running, crew, access, upkeep,
    profit: rev - running - crew - access - upkeep, peak, trips,
  };
}

/** Everything the player can do. Each method checks, pays, and changes the state. */
export class Actions {
  constructor(private sim: Sim) {}
  private get s() {
    return this.sim.s;
  }
  private get w() {
    return this.sim.world;
  }

  private pay(x: number) {
    if (!this.s.rich && x > 0 && this.s.cash < x) throw new Error('money');
    this.s.cash -= x;
    this.s.today.invest += x;
  }
  licensed(cc: string) {
    return this.s.mode === 'free' || this.s.licences.includes(cc);
  }

  // ---------------------------------------------------------------- lines

  private draftLine(d: Draft): Line {
    const old = d.id ? this.s.lines.find((l) => l.id === d.id) : undefined;
    return {
      ...(old ?? { openedDay: 0, fame: 1, regulars: 0, punct: 0.92, crowd: 0.5, today: emptyDay(), hist: [], slotF: -1, slotB: -1, standing: 'wait' as Response }),
      id: d.id ?? '~draft', mode: d.mode, name: d.name, color: d.color, stops: d.stops, road: d.road, plan: d.plan, fare: d.fare,
      paused: false,
    };
  }

  private withStops<T>(d: Draft, f: () => T): T {
    const added = (d.newStops ?? []).filter((s) => !this.w.places.has(s.id));
    for (const s of added) this.w.addStop(s);
    try {
      return f();
    } finally {
      for (const s of added) this.w.places.delete(s.id);
    }
  }

  quote(d: Draft): Quote {
    return this.withStops(d, () => {
      const s = this.s;
      const items: QuoteItem[] = [];
      const problems: Quote['problems'] = [];
      const old = d.id ? s.lines.find((l) => l.id === d.id) : undefined;
      const places = [...new Set(d.stops)].map((id) => this.w.places.get(id)).filter((p) => !!p);
      const ccs = [...new Set(places.map((p) => p.cc))];
      for (const cc of ccs) if (!this.licensed(cc) && !(d.mode === 'plane' && !LICENCE[cc])) problems.push({ key: 'licence', args: { cc } });
      if (d.mode === 'train') {
        const fresh = places.filter((p) => !s.presence[p.id]);
        if (fresh.length) items.push({ key: 'stations', n: fresh.length, cost: fresh.reduce((a, p) => a + stationCost(p, 1), 0) });
      }
      if (d.mode === 'plane') {
        const turns = slots(d.plan).length;
        let n = 0;
        let cost = 0;
        for (const p of places) {
          const others = s.lines.filter((l) => l.mode === 'plane' && l.id !== d.id && l.stops.includes(p.id)).reduce((a, l) => a + slots(l.plan).length, 0);
          const miss = Math.max(0, Math.ceil((others + turns) / GATE_TURNS) - (s.gates[p.id] ?? 0));
          n += miss;
          cost += miss * gateCost(p);
        }
        if (n) items.push({ key: 'gates', n, cost });
      }
      for (const c of this.newCities(places, d.mode)) items.push({ key: 'contract', n: 1, cost: concessionCost(c.pop) });
      const sc = STOP_COST[d.mode];
      const used = new Set(s.lines.filter((l) => l.mode === d.mode).flatMap((l) => l.stops));
      if (sc) {
        const n = places.filter((p) => !used.has(p.id)).length;
        if (n) items.push({ key: 'stops', n, cost: n * sc });
      }
      if (d.mode === 'tram') {
        const have = new Set(s.lines.filter((l) => l.mode === 'tram').flatMap((l) => l.road ?? []).map((r) => r.g));
        const km = (d.road ?? []).filter((r) => !have.has(r.g)).reduce((a, r) => a + (r.newKm ?? 0), 0);
        if (km > 0.05) items.push({ key: 'track', n: Math.round(km * 10) / 10, cost: Math.round(km * TRACK_COST) });
      }
      const t = d.type ? this.w.type(d.type) : null;
      const mine = old ? s.vehicles.filter((v) => v.line === old.id).length : 0;
      if (t && d.count > 0) {
        const idle = s.vehicles.filter((v) => !v.line && !v.charter && v.type === t.id).length;
        const buy = Math.max(0, d.count - idle);
        if (buy) {
          const k = depotKind(d.mode);
          if (parked(s, this.w, k) + buy > room(s, k)) {
            const x = this.depotFor(k, parked(s, this.w, k) + buy);
            items.push({ key: 'depot', n: x.n, cost: x.cost });
          }
          items.push(d.lease ? { key: 'deposit', n: buy, cost: Math.round(leaseDeposit(t) * buy) } : { key: 'vehicles', n: buy, cost: t.price * buy });
        }
      } else if (!mine) problems.push({ key: 'novehicle' });
      const total = items.reduce((a, i) => a + i.cost, 0);
      if (!s.rich && total > s.cash) problems.push({ key: 'money' });
      return { items, total, problems };
    });
  }

  /** City buses and trams run under a contract with the city, signed when the first line opens there. */
  private newCities(places: { stop?: CityStop }[], mode?: Mode): { key: string; pop: number }[] {
    const out = new Map<string, number>();
    for (const { stop } of places) if (stop?.city) out.set(`${stop.cc}:${stop.city}`, stop.cityPop);
    return mode === 'coach' ? [] : [...out].filter(([k]) => !this.s.concessions.includes(k)).map(([key, pop]) => ({ key, pop }));
  }

  /** Cheapest way to get room for `n` vehicles: a new depot, enlarged as needed. */
  private depotFor(k: DepotKind, n: number): { n: number; cost: number; level: number } {
    const miss = n - room(this.s, k);
    let level = 1;
    let cost = DEPOT_COST[k];
    while (level < 3 && DEPOT_ROOM[k][level] < miss) cost += depotUpgrade(k, level++);
    const count = Math.max(1, Math.ceil(miss / DEPOT_ROOM[k][level]));
    return { n: count, cost: cost * count, level };
  }

  forecast(d: Draft): Forecast {
    return this.withStops(d, () => {
      const line = this.draftLine(d);
      const own = d.id ? this.s.vehicles.filter((v) => v.line === d.id).map((v) => this.w.type(v.type)) : [];
      const t = d.type ? this.w.type(d.type) : null;
      const types = [...own, ...(t ? new Array(Math.max(d.count, own.length ? 0 : 1)).fill(t) : [])];
      const net = new Network(this.w, this.sim.demand, this.s);
      net.build(this.s.min, { line, types, have: own.length + (t ? Math.max(d.count, own.length ? 0 : 1) : 0) });
      const rt = net.rts.get(line.id)!;
      const before = this.total(this.sim.net, line.id);
      const today = dayOf(this.s.min);
      const mix = this.w.seasons.mix(net.itins);
      return { ...estimate(this.sim, net, rt, d.lease), others: this.total(net, line.id) - before, now: this.w.seasons.line(rt, mix, [today])[0], year: this.w.seasons.year(rt, mix, today) };
    });
  }
  /** Compare all vehicles that can run this line, best earners first. */
  recommend(d: Draft): Suggestion[] {
    return this.withStops(d, () => this.compare(d, null));
  }
  private compare(d: Draft, only: string | null, unfit = new Set<string>()): Suggestion[] {
    const line = this.draftLine(d);
    const all = [...this.w.types.values()].filter((t) => t.kind === d.mode && (!only || t.id === only) && !unfit.has(t.id));
    const none = (t: VehicleType, rt: LineRt): Suggestion => ({ type: t.id, ok: false, err: rt.err, need: rt.need, pax: 0, profit: 0, cost: 0, payback: Infinity, afford: false });
    const rts = all.map((t) => {
      const one = compileLine(this.w, line, [t], 1);
      const n = one.need;
      return { t, rt: n === 1 ? one : compileLine(this.w, line, new Array(n).fill(t), n) };
    });
    // what cannot run here now cannot run here on another timetable either
    for (const { t, rt } of rts) if (!rt.ok) unfit.add(t.id);
    const good = rts.filter((x) => x.rt.ok).sort((a, b) => a.rt.run - b.rt.run);
    if (!good.length) return rts.map(({ t, rt }) => none(t, rt));
    // vehicles that are about as fast attract about as many people: work out each group once
    const groups: { from: number; as: LineRt; net: Network }[] = [];
    const group = new Map<string, (typeof groups)[number]>();
    for (const { t, rt } of good) {
      let g = groups[groups.length - 1];
      if (!g || rt.run > g.from * 1.08) {
        const net = new Network(this.w, this.sim.demand, this.s);
        net.build(this.s.min, { line, types: rt.types, have: rt.have });
        groups.push((g = { from: rt.run, net, as: net.rts.get(line.id)! }));
      }
      group.set(t.id, g);
    }
    return rts
      .map(({ t, rt }) => {
        const g = group.get(t.id);
        if (!g) return none(t, rt);
        const e = estimate(this.sim, g.net, rt, d.lease, g.as);
        const cost = (d.lease ? leaseDeposit(t) : t.price) * rt.need;
        return { type: t.id, ok: true, err: null, need: rt.need, pax: e.pax, profit: e.profit, cost, payback: e.profit > 0 ? cost / e.profit : Infinity, afford: this.s.rich || cost <= this.s.cash * 0.8 };
      })
      .sort((a, b) => Number(b.ok) - Number(a.ok) || Number(b.afford) - Number(a.afford) || worth(b) - worth(a));
  }
  /** Find a timetable (and vehicle, unless chosen) that suits the demand. */
  tune(d: Draft): { type: string; plan: Plan; count: number } | null {
    return this.withStops(d, () => {
      let best: { type: string; plan: Plan; count: number } | null = null;
      let bw = -Infinity;
      const unfit = new Set<string>();
      const list = PLANS[d.mode];
      const test = (i: number) => {
        const [peak, day, eve] = list[i];
        const plan = { ...d.plan, peak, day, eve };
        const x = this.compare({ ...d, plan }, d.type, unfit).find((y) => y.ok);
        if (!x) return false;
        const w = worth(x) - (x.afford ? 0 : 1e6 + x.cost);
        if (w <= bw) return false;
        bw = w;
        best = { type: x.type, plan, count: x.need };
        return true;
      };
      // climb from the middle: people only come when a service is frequent enough to be useful
      const mid = Math.floor(list.length / 2);
      if (!test(mid)) return best;
      let i = mid + 1;
      while (i < list.length && test(i)) i++;
      if (i === mid + 1) for (i = mid - 1; i >= 0 && test(i); ) i--;
      // nothing that earns money nearby: a much busier or much thinner timetable may still work
      if (bw < 0) for (i = 0; i < list.length; i++) test(i);
      return best;
    });
  }
  private total(net: Network, skip: string) {
    let n = 0;
    for (const it of net.itins) for (const l of it.legs) if (l.l.line.id !== skip) n += it.base;
    return n;
  }

  /** What each line is expected to do on a weekday, for the network overview. */
  expect(id: string) {
    const rt = this.sim.net.rts.get(id);
    if (!rt) return null;
    const lease = this.s.vehicles.some((v) => v.line === id && v.lease);
    return estimate(this.sim, this.sim.net, rt, lease);
  }

  openLine(d: Draft): string {
    const q = this.quote(d);
    if (q.problems.length) throw new Error(q.problems[0].key);
    const s = this.s;
    this.withStops(d, () => {
      const f = this.forecast(d);
      if (!f.ok) throw new Error(f.err ?? 'invalid');
    });
    this.pay(q.total);
    for (const x of d.newStops ?? []) if (d.stops.includes(x.id) && !s.stops.some((y) => y.id === x.id)) s.stops.push(x);
    for (const c of this.newCities(s.stops.filter((x) => d.stops.includes(x.id)).map((stop) => ({ stop })), d.mode)) s.concessions.push(c.key);
    if (d.mode === 'train' || d.mode === 'plane') for (const id of d.stops) s.presence[id] ??= 1;
    if (d.mode === 'plane') this.addGates(d);
    let line = d.id ? s.lines.find((l) => l.id === d.id) : undefined;
    if (line) {
      const moved = line.stops.join() !== d.stops.join();
      Object.assign(line, { name: d.name, color: d.color, stops: d.stops, road: d.road, plan: d.plan, fare: d.fare });
      if (moved) line.slotF = line.slotB = -1;
    } else {
      line = {
        id: nextId(s, 'l'), mode: d.mode, name: d.name, color: d.color, stops: d.stops, road: d.road, plan: d.plan, fare: d.fare,
        openedDay: Math.floor(s.min / 1440), fame: FAME0[s.diff.id], regulars: 0, punct: 0.92, crowd: 0.4, today: emptyDay(), hist: [], slotF: -1, slotB: -1, standing: 'wait',
      };
      s.lines.push(line);
    }
    if (d.type && d.count > 0) {
      const t = this.w.type(d.type);
      const idle = s.vehicles.filter((v) => !v.line && !v.charter && v.type === t.id).slice(0, d.count);
      for (const v of idle) v.line = line.id;
      const buy = d.count - idle.length;
      if (buy > 0) {
        const k = depotKind(d.mode);
        const total = parked(s, this.w, k) + buy;
        if (total > room(s, k)) {
          const x = this.depotFor(k, total);
          for (let i = 0; i < x.n; i++) s.depots.push({ id: nextId(s, 'd'), kind: k, place: d.stops[0], level: x.level });
        }
        this.addVehicles(t, buy, d.lease, line.id);
      }
    }
    this.sim.touch(true);
    this.sim.refresh();
    return line.id;
  }
  private addGates(d: Draft) {
    const turns = slots(d.plan).length;
    for (const id of new Set(d.stops)) {
      const others = this.s.lines.filter((l) => l.mode === 'plane' && l.id !== d.id && l.stops.includes(id)).reduce((a, l) => a + slots(l.plan).length, 0);
      this.s.gates[id] = Math.max(this.s.gates[id] ?? 0, Math.ceil((others + turns) / GATE_TURNS));
    }
  }

  setLine(id: string, p: Partial<Pick<Line, 'name' | 'color' | 'fare' | 'standing' | 'paused'>>) {
    const l = this.sim.line(id);
    if (p.fare !== undefined) p.fare = clamp(p.fare, 0.5, 2);
    Object.assign(l, p);
    if (p.fare !== undefined || p.paused !== undefined) this.sim.touch();
    this.sim.refresh();
  }
  setPlan(id: string, plan: Plan) {
    const l = this.sim.line(id);
    if (l.mode === 'plane') {
      const q = this.quote({ ...l, plan, type: null, count: 0, lease: false });
      this.pay(q.total);
      this.addGates({ ...l, plan, type: null, count: 0, lease: false });
    }
    l.plan = plan;
    this.sim.touch();
    this.sim.refresh();
  }
  closeLine(id: string) {
    const s = this.s;
    s.lines = s.lines.filter((l) => l.id !== id);
    for (const v of s.vehicles) if (v.line === id) v.line = null;
    const used = new Set(s.lines.flatMap((l) => l.stops));
    s.stops = s.stops.filter((x) => used.has(x.id));
    for (const d of s.disruptions) d.hits = d.hits.filter((h) => h.line !== id);
    this.sim.touch(true);
    this.sim.refresh();
  }

  // ---------------------------------------------------------------- vehicles and depots

  private addVehicles(t: VehicleType, n: number, lease: boolean, line: string | null): string[] {
    const s = this.s;
    const out: string[] = [];
    let k = s.vehicles.filter((v) => v.type === t.id).length;
    for (let i = 0; i < n; i++) {
      const id = nextId(s, 'v');
      s.vehicles.push({ id, type: t.id, name: `${t.name} ${++k}`, line, boughtMin: s.min, km: 0, ...(lease ? { lease: true } : {}) });
      out.push(id);
    }
    return out;
  }
  buy(type: string, n: number, lease: boolean, line: string | null = null) {
    const t = this.w.type(type);
    const k = depotKind(t.kind);
    if (parked(this.s, this.w, k) + n > room(this.s, k)) throw new Error('depot');
    if (line) this.fits(t, this.sim.line(line));
    this.pay(lease ? leaseDeposit(t) * n : t.price * n);
    const ids = this.addVehicles(t, n, lease, line);
    this.sim.touch();
    this.sim.refresh();
    return ids;
  }
  private fits(t: VehicleType, l: Line) {
    const ok = t.kind === l.mode || (l.mode === 'coach' && t.kind === 'bus') || (l.mode === 'bus' && t.kind === 'coach');
    if (!ok) throw new Error('kind');
  }
  assign(ids: string[], line: string | null) {
    const l = line ? this.sim.line(line) : null;
    for (const id of ids) {
      const v = this.s.vehicles.find((x) => x.id === id);
      if (!v) continue;
      if (v.charter) throw new Error('charter');
      if (l) this.fits(this.w.type(v.type), l);
      v.line = line;
    }
    this.sim.touch();
    this.sim.refresh();
  }
  sell(ids: string[]) {
    let x = 0;
    if (this.s.vehicles.some((v) => v.charter && ids.includes(v.id))) throw new Error('charter');
    for (const id of ids) {
      const i = this.s.vehicles.findIndex((v) => v.id === id);
      if (i < 0) continue;
      const v = this.s.vehicles[i];
      x += resale(this.w.type(v.type), v, this.s.min);
      this.s.vehicles.splice(i, 1);
    }
    this.pay(-x);
    this.sim.touch();
    this.sim.refresh();
    return x;
  }
  renameVehicle(id: string, name: string) {
    const v = this.s.vehicles.find((x) => x.id === id);
    if (v && name.trim()) v.name = name.trim().slice(0, 40);
  }
  depot(kind: DepotKind, place: string) {
    const p = this.w.place(place);
    if (!this.licensed(p.cc)) throw new Error('licence');
    this.pay(DEPOT_COST[kind]);
    this.s.depots.push({ id: nextId(this.s, 'd'), kind, place, level: 1 });
  }
  upgradeDepot(id: string) {
    const d = this.s.depots.find((x) => x.id === id);
    if (!d || d.level >= 3) throw new Error('max');
    this.pay(depotUpgrade(d.kind, d.level));
    d.level++;
  }

  // ---------------------------------------------------------------- places

  upgradeStation(id: string) {
    const p = this.w.place(id);
    const lv = this.s.presence[id] ?? 0;
    if (lv >= 3) throw new Error('max');
    if (!this.licensed(p.cc)) throw new Error('licence');
    this.pay(stationCost(p, lv + 1));
    this.s.presence[id] = lv + 1;
  }
  licence(cc: string) {
    if (this.licensed(cc)) throw new Error('have');
    if (this.s.rep < (LICENCE_REP[cc] ?? 0)) throw new Error('rep');
    this.pay(LICENCE[cc] ?? LICENCE.XX);
    this.s.licences.push(cc);
  }
  concession(cc: string, city: string) {
    const key = `${cc}:${city}`;
    if (this.s.concessions.includes(key)) throw new Error('have');
    const c = this.w.cities.find((x) => x.cc === cc && x.name === city);
    this.pay(concessionCost(c?.pop ?? 20_000));
    this.s.concessions.push(key);
  }
  loan(x: number) {
    if (x > 0 && this.s.loan + x > creditLimit(this.s, this.w)) throw new Error('credit');
    const y = x < 0 ? -Math.min(-x, this.s.loan, Math.max(0, this.s.cash)) : x;
    this.s.loan += y;
    this.s.cash += y;
  }

  contract(id: string, yes: boolean) {
    const c = this.s.contracts.find((x) => x.id === id);
    if (!c) return;
    if (yes) c.accepted = true;
    else this.s.contracts = this.s.contracts.filter((x) => x !== c);
  }

  answer(id: string, line: string, r: Response) {
    this.sim.dis.answer(id, line, r);
  }

  // ---------------------------------------------------------------- infrastructure

  /** Track between two stations, as the player would upgrade it. */
  quoteProject(type: Project['type'], from: string, to: string): { ok: boolean; why?: string; km: number; cost: number; days: number; edges: string[]; up?: EdgeUpgrade; link?: NewLink } {
    const a = this.w.place(from);
    const b = this.w.place(to);
    const bad = (why: string) => ({ ok: false, why, km: 0, cost: 0, days: 0, edges: [] });
    if (!a.node || !b.node || a === b) return bad('two');
    for (const p of [a, b]) if (!this.licensed(p.cc)) return bad('licence');
    const c = this.s.diff.cost;
    const near = (id: string): Edge[] => this.w.adj[this.w.ix.get(id)!].map((x) => this.w.edges[x.e]);
    if (type === 'link') {
      const km = haversineKm(a.lat, a.lon, b.lat, b.lon) * 1.12;
      if (km > 250) return bad('far');
      if (near(from).some((e) => near(to).includes(e))) return bad('exists');
      const g = near(from)[0]?.gg ?? 1435;
      const v = near(from).find((e) => e.v)?.v ?? near(to).find((e) => e.v)?.v ?? 25;
      return { ok: true, km, cost: Math.round(km * UPGRADE.link.km * c), days: Math.ceil(30 + km * UPGRADE.link.days), edges: [], link: { a: from, b: to, km, tr: 2, v, vmax: 200, gg: g } };
    }
    const p = this.w.path(from, to);
    if (!p) return bad('none');
    if (p.km > 400) return bad('far');
    const busy = new Set(this.s.projects.flatMap((x) => x.edges));
    const list = p.edges.map((i) => this.w.edges[i]).filter((e) => !busy.has(e.key) && (type === 'electrify' ? e.v === 0 : type === 'double' ? e.tr < 2 : e.vmax < 220));
    if (!list.length) return bad(type === 'electrify' ? 'wired' : type === 'double' ? 'doubled' : 'fast');
    const km = list.reduce((x, e) => x + e.km, 0);
    const volts = p.edges.map((i) => this.w.edges[i]).concat(near(from), near(to)).find((e) => e.v > 0)?.v;
    const std: Record<string, number> = { BE: 3, NL: 1.5, LU: 25, DE: 15, FR: 25, ES: 3, PT: 25, AT: 15, CH: 15, GB: 25 };
    const up: EdgeUpgrade = type === 'electrify' ? { v: volts ?? std[a.cc] ?? 25 } : type === 'double' ? { tr: 2 } : {};
    if (type === 'speed') up.vmax = Math.min(220, Math.round((Math.min(...list.map((e) => e.vmax)) + 60) / 10) * 10);
    const edges = type === 'speed' ? list.filter((e) => e.vmax < up.vmax!) : list;
    return { ok: true, km, cost: Math.round(km * UPGRADE[type].km * c), days: Math.ceil(14 + km * UPGRADE[type].days), edges: edges.map((e) => e.key), up };
  }
  startProject(type: Project['type'], from: string, to: string) {
    const q = this.quoteProject(type, from, to);
    if (!q.ok) throw new Error(q.why);
    this.pay(q.cost);
    this.s.projects.push({ id: nextId(this.s, 'p'), type, edges: q.edges, up: q.up, link: q.link, start: this.s.min, done: this.s.min + q.days * 1440, cost: q.cost });
  }
}
