import { greatCircle, haversineKm } from '../core/geo';
import { MinHeap } from '../core/util';
import type { GameState, Line, Mode, TravelEvent, VehicleType } from '../core/types';
import { Demand, VOT, altCost, choose } from './demand';
import { LOCAL_TRANSFER, baseFare } from './fares';
import { REGULARS_LIFT, dealPrice, hype } from './popular';
import { dayOf } from '../core/state';
import { CUM, DWELL, TURN, headwayAt, slots, vehiclesNeeded, waitFor, type DemandKind } from './schedule';
import { ANY_RAIL, commonProfile, type RailPath, type RailProfile, type World } from './world';

/** What a disruption does to one leg of a line. */
export interface LegFx {
  dis: string;
  closed: boolean;
  mult: number;
  extra: number;
  /** alternative run time when detouring */
  detour?: { min: number; km: number; path?: RailPath };
  answer: string;
  until: number;
}

export interface LegRt {
  from: string;
  to: string;
  km: number;
  min: number;
  path?: RailPath;
  /** track is shared with too many trains */
  busy: number;
  fx: LegFx | null;
}

export interface LineRt {
  line: Line;
  mode: Mode;
  ok: boolean;
  err: string | null;
  errArgs?: { a: string; b: string };
  legs: LegRt[];
  prof: RailProfile;
  types: VehicleType[];
  cap: number;
  comfort: number;
  have: number;
  need: number;
  cycle: number;
  /** timetable minutes from the first terminus to the departure at each stop, both ways */
  depF: number[];
  depB: number[];
  run: number;
  slots: number[];
  /** departures from the other end, timed so that vehicles turn round without a long wait */
  slotsB: number[];
  /** km from the first stop */
  cum: number[];
  /** journeys that start here, per direction and stop */
  boards: [Itin[][], Itin[][]];
  /** passengers changing here, per direction and stop */
  queue: [Group[][], Group[][]];
  key: string;
}

export interface ItinLeg {
  l: LineRt;
  from: number;
  to: number;
  fare: number;
}
/** One door-to-door journey option: people from o to d, riding these legs. */
export interface Itin {
  o: string;
  d: string;
  kind: DemandKind;
  /** people per weekday who make this trip by any means */
  pool: number;
  alt: number;
  cost: number;
  legs: ItinLeg[];
  /** people per weekday choosing us now, and on an average day of the year without events */
  daily: number;
  base: number;
  /** how busy this time of the year is, 1 = average */
  season: number;
  sat: number;
  sun: number;
  /** the event that brings part of them, and which part */
  ev?: TravelEvent | null;
  extra?: number;
  /** waiting at the first stop after missing a full vehicle */
  w: number;
  last: number;
}
export interface Group {
  it: Itin;
  leg: number;
  n: number;
  since: number;
}

export const headwayNow = (rt: LineRt, m: number) => Math.max(headwayAt(rt.line.plan, m), rt.have ? rt.cycle / rt.have : 1e4);

/** Compile a line: run times, timetable, vehicles needed, and what is wrong with it. */
export function compileLine(w: World, line: Line, types: VehicleType[], have = types.length): LineRt {
  const mode = line.mode;
  const rt: LineRt = {
    line, mode, ok: true, err: null, legs: [], prof: ANY_RAIL, types, have, need: 1, cycle: 0, run: 0,
    cap: types.length ? types.reduce((a, t) => a + t.cap, 0) / types.length : 0,
    comfort: types.length ? types.reduce((a, t) => a + t.comfort, 0) / types.length : 3,
    depF: [], depB: [], slots: slots(line.plan), slotsB: [], cum: [0],
    boards: [line.stops.map(() => []), line.stops.map(() => [])], queue: [line.stops.map(() => []), line.stops.map(() => [])],
    key: `${mode}:${line.stops.join('>')}`,
  };
  const fail = (err: string, a = '', b = '') => {
    rt.ok = false;
    rt.err ??= err;
    rt.errArgs ??= { a: w.places.get(a)?.name ?? a, b: w.places.get(b)?.name ?? b };
  };
  if (line.stops.length < 2) {
    fail('short');
    return rt;
  }
  if (mode === 'train' && types.length) rt.prof = commonProfile(types);
  const vmax = types.length ? Math.min(...types.map((t) => t.vmax)) : mode === 'plane' ? 830 : mode === 'train' ? 160 : 70;
  for (let i = 1; i < line.stops.length; i++) {
    const [a, b] = [line.stops[i - 1], line.stops[i]];
    const pa = w.places.get(a);
    const pb = w.places.get(b);
    const leg: LegRt = { from: a, to: b, km: 0, min: 1, busy: 1, fx: null };
    if (!pa || !pb) fail('gone', a, b);
    else if (mode === 'train') {
      const p = w.path(a, b, rt.prof);
      if (p) {
        leg.path = p;
        leg.km = p.km;
        leg.min = p.min * 1.07 + 1.4;
      } else fail(w.whyNot(a, b, rt.prof), a, b);
    } else if (mode === 'plane') {
      leg.km = haversineKm(pa.lat, pa.lon, pb.lat, pb.lon);
      leg.min = 24 + (leg.km / vmax) * 60;
      for (const t of types) {
        if ((t.range ?? 1e5) < leg.km) fail('range', a, b);
        for (const q of [pa, pb]) if (q.airport && q.airport.runway < (t.runway ?? 0)) fail('runway', q.id, '');
      }
    } else {
      const r = line.road?.[i - 1];
      if (r) {
        leg.km = r.km;
        leg.min = (r.km / Math.min(r.kmh, vmax)) * 60 + 0.3;
      } else fail('noroad', a, b);
    }
    rt.legs.push(leg);
    rt.cum.push(rt.cum[i - 1] + leg.km);
  }
  retime(rt);
  return rt;
}

/** Recompute the timetable after leg times changed. */
export function retime(rt: LineRt) {
  const d = DWELL[rt.mode];
  const n = rt.legs.length;
  rt.depF = [0];
  rt.depB = new Array(n + 1).fill(0);
  let t = 0;
  for (let i = 0; i < n; i++) {
    t += rt.legs[i].min * rt.legs[i].busy + (i < n - 1 ? d : 0);
    rt.depF.push(t);
  }
  rt.run = t;
  t = 0;
  for (let i = n - 1; i >= 0; i--) {
    t += rt.legs[i].min * rt.legs[i].busy + (i > 0 ? d : 0);
    rt.depB[i] = t;
  }
  const turn = rt.run + TURN[rt.mode] + 1;
  rt.cycle = 2 * turn;
  const shift = Math.round(turn % Math.min(rt.line.plan.peak, rt.line.plan.day));
  rt.slotsB = rt.slots.map((x) => x + shift);
  rt.need = vehiclesNeeded(rt.line.plan, rt.cycle);
}

export function rideKm(rt: LineRt, i: number, j: number) {
  return Math.abs(rt.cum[j] - rt.cum[i]);
}
export function rideMin(rt: LineRt, i: number, j: number) {
  return i < j ? rt.depF[j] - rt.depF[i] - (j < rt.legs.length ? DWELL[rt.mode] : 0) : rt.depB[j] - rt.depB[i] - (j > 0 ? DWELL[rt.mode] : 0);
}
export function rideFare(rt: LineRt, i: number, j: number) {
  const km = rideKm(rt, i, j);
  return baseFare(rt.mode, km, (km / Math.max(1, rideMin(rt, i, j))) * 60) * rt.line.fare * dealPrice(rt.line);
}

/** Trains per hour each kind of track can take on top of today's traffic. */
export const trackCap = (tr: number) => (tr <= 1 ? 3 : tr === 2 ? 11 : 24);

const isLocal = (m: Mode) => m === 'bus' || m === 'tram';
const WALK_KMH = 4.6;

interface Reach {
  cost: Float64Array;
  /** how each place was reached */
  via: ({ rt: LineRt | null; i: number; j: number; from: number } | undefined)[];
}

/** Finds the best door-to-door journeys over all lines and works out how many people make them. */
export class Network {
  rts = new Map<string, LineRt>();
  itins: Itin[] = [];
  /** temporary events: more people between two places. Forecasts leave them out. */
  boost: ((it: Itin) => [number, TravelEvent | null]) | null = null;
  /** trains per hour per edge */
  use = new Map<number, number>();
  private ids: string[] = [];
  private ix = new Map<string, number>();
  private at: { rt: LineRt; i: number }[][] = [];
  private walks: { to: number; min: number }[][] = [];
  /** residents and jobs per stop after sharing overlapping catchments */
  share = new Map<string, number>();

  constructor(public w: World, public demand: Demand, public s: GameState) {}

  typesOf(line: Line): VehicleType[] {
    return this.s.vehicles.filter((v) => v.line === line.id).map((v) => this.w.type(v.type));
  }

  /** Rebuild everything after a change. `extra` adds a line that does not exist yet (for forecasts). */
  build(now: number, extra?: { line: Line; types: VehicleType[]; have: number }) {
    const old = this.rts;
    const oldItins = new Map(this.itins.filter((i) => i.w > 0.01).map((i) => [itKey(i), i]));
    this.rts = new Map();
    const lines = this.s.lines.filter((l) => l.id !== extra?.line.id);
    for (const l of lines) this.rts.set(l.id, compileLine(this.w, l, this.typesOf(l)));
    if (extra) this.rts.set(extra.line.id, compileLine(this.w, extra.line, extra.types, extra.have));
    this.traffic();
    let dropped = 0;
    for (const [id, o] of old) {
      const n = this.rts.get(id);
      if (n && n.key === o.key) {
        n.queue = o.queue;
        n.legs.forEach((l, i) => (l.fx = o.legs[i]?.fx ?? null));
      } else for (const d of o.queue) for (const q of d) for (const g of q) dropped += g.n;
    }
    this.graph();
    this.itins = this.journeys(now);
    for (const it of this.itins) {
      const o = oldItins.get(itKey(it));
      if (o) {
        it.w = o.w;
        oldItins.delete(itKey(it));
      }
      const f = it.legs[0];
      f.l.boards[f.from < f.to ? 0 : 1][f.from].push(it);
    }
    for (const o of oldItins.values()) dropped += o.w;
    this.volumes();
    return dropped;
  }

  /** Track use by our trains; overloaded track slows everybody down. */
  private traffic() {
    this.use.clear();
    for (const rt of this.rts.values()) {
      if (rt.mode !== 'train' || !rt.ok || !rt.have) continue;
      const perHour = 120 / Math.max(rt.line.plan.peak, rt.cycle / rt.have);
      for (const l of rt.legs) for (const e of l.path!.edges) this.use.set(e, (this.use.get(e) ?? 0) + perHour);
    }
    for (const rt of this.rts.values()) {
      if (rt.mode !== 'train' || !rt.ok) continue;
      let changed = false;
      for (const l of rt.legs) {
        let slow = 0;
        for (const e of l.path!.edges) {
          const ed = this.w.edges[e];
          const over = (this.use.get(e) ?? 0) / (2 * trackCap(ed.tr)) - 1;
          if (over > 0) slow += ed.km * Math.min(1.5, over * 0.8);
        }
        const busy = 1 + slow / Math.max(0.1, l.km);
        if (busy !== l.busy) {
          l.busy = busy;
          changed = true;
        }
      }
      if (changed) retime(rt);
    }
  }

  private graph() {
    this.ids = [];
    this.ix.clear();
    this.at = [];
    for (const rt of this.rts.values()) {
      if (!rt.ok || !rt.have || rt.line.paused) continue;
      rt.line.stops.forEach((id, i) => {
        let k = this.ix.get(id);
        if (k === undefined) {
          k = this.ids.length;
          this.ix.set(id, k);
          this.ids.push(id);
          this.at.push([]);
        }
        this.at[k].push({ rt, i });
      });
    }
    // footpaths between stops, stations and airports
    const P = this.ids.map((id) => this.w.place(id));
    this.walks = P.map(() => []);
    const cell = new Map<string, number[]>();
    const key = (la: number, lo: number) => `${Math.floor(la / 0.02)},${Math.floor(lo / 0.03)}`;
    P.forEach((p, i) => (cell.get(key(p.lat, p.lon)) ?? cell.set(key(p.lat, p.lon), []).get(key(p.lat, p.lon))!).push(i));
    P.forEach((p, i) => {
      for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++)
          for (const j of cell.get(key(p.lat + y * 0.02, p.lon + x * 0.03)) ?? []) {
            if (j === i) continue;
            const q = P[j];
            const km = haversineKm(p.lat, p.lon, q.lat, q.lon);
            const lim = p.kind === 'stop' && q.kind === 'stop' ? 0.35 : p.kind === 'airport' || q.kind === 'airport' ? 1.6 : 0.6;
            if (km <= lim) this.walks[i].push({ to: j, min: (km * 1.25 * 60) / WALK_KMH + 1 });
          }
      if (p.airport?.rail) {
        const j = this.ix.get(p.airport.rail);
        if (j !== undefined && !this.walks[i].some((x) => x.to === j)) {
          this.walks[i].push({ to: j, min: 9 });
          this.walks[j].push({ to: i, min: 9 });
        }
      }
    });
    // overlapping catchments: two stops next to each other share the same residents
    this.share.clear();
    const stops = P.filter((p) => p.stop);
    for (const a of stops) {
      let o = 1;
      for (const b of stops) {
        if (a === b || Math.abs(a.lat - b.lat) > 0.01 || Math.abs(a.lon - b.lon) > 0.015) continue;
        const d = haversineKm(a.lat, a.lon, b.lat, b.lon);
        if (d < 0.8) o += (1 - d / 0.8) ** 1.5;
      }
      this.share.set(a.id, 1 / o);
    }
  }

  /** Cheapest way (in minutes, fares included) from one place to all others. */
  private reach(from: number): Reach {
    const n = this.ids.length;
    const cost = new Float64Array(n).fill(Infinity);
    const via: Reach['via'] = new Array(n);
    const done = new Uint8Array(n);
    const h = new MinHeap<number>();
    cost[from] = 0;
    h.push(from, 0);
    const relax = (to: number, c: number, v: NonNullable<Reach['via'][number]>) => {
      if (c < cost[to] && !done[to]) {
        cost[to] = c;
        via[to] = v;
        h.push(to, c);
      }
    };
    while (h.size) {
      const p = h.pop()!;
      if (done[p]) continue;
      done[p] = 1;
      const c = cost[p];
      const arrived = via[p];
      if (arrived?.rt !== null) for (const x of this.walks[p]) relax(x.to, c + x.min * 1.4, { rt: null, i: 0, j: 0, from: p });
      for (const { rt, i } of this.at[p]) {
        if (arrived?.rt === rt) continue;
        const head = Math.max((rt.line.plan.peak + rt.line.plan.day) / 2, rt.cycle / rt.have);
        const start = c + waitFor(head, rt.mode) * 1.4 + (p === from ? 0 : 5) + (rt.mode === 'plane' ? 70 : rt.mode === 'tram' ? -3 : 0); // people like trams better than buses
        const feel = 1.18 - 0.06 * rt.comfort;
        const cheap = isLocal(rt.mode) && arrived !== undefined;
        for (let j = 0; j < rt.line.stops.length; j++) {
          if (j === i) continue;
          const fare = rideFare(rt, i, j) * (cheap ? LOCAL_TRANSFER : 1);
          relax(this.ix.get(rt.line.stops[j])!, start + rideMin(rt, i, j) * feel + fare / VOT, { rt, i, j, from: p });
        }
      }
    }
    return { cost, via };
  }

  private legsTo(r: Reach, to: number): ItinLeg[] {
    const legs: ItinLeg[] = [];
    for (let p = to; r.via[p]; p = r.via[p]!.from) {
      const v = r.via[p]!;
      if (v.rt) legs.push({ l: v.rt, from: v.i, to: v.j, fare: rideFare(v.rt, v.i, v.j) });
    }
    legs.reverse();
    legs.forEach((l, i) => {
      if (i > 0 && isLocal(l.l.mode)) l.fare *= LOCAL_TRANSFER;
    });
    return legs;
  }

  private journeys(now: number): Itin[] {
    const out: Itin[] = [];
    const D = this.demand;
    const P = this.ids.map((id) => this.w.place(id));
    const stops = P.map((p, i) => ({ p, i })).filter((x) => x.p.stop);
    const stations = P.map((p, i) => ({ p, i })).filter((x) => x.p.node);
    const airports = P.map((p, i) => ({ p, i })).filter((x) => x.p.airport);
    const grow = (id: string) => this.s.growth[id] ?? 1;
    const sh = (s: { id: string }) => this.share.get(s.id) ?? 1;
    const reach = P.map((_, i) => this.reach(i));

    /** Part of a hub's passengers who live or work around each stop we serve. */
    const access = new Map<number, { i: number; w: number }[]>();
    for (const { p, i } of [...stations, ...airports]) {
      const list: { i: number; w: number }[] = [];
      for (const { p: q, i: j } of stops) {
        const km = haversineKm(p.lat, p.lon, q.lat, q.lon);
        const max = p.airport ? 30 : 9;
        if (km > max || km < 0.45 || !isFinite(reach[j].cost[i])) continue;
        const st = q.stop!;
        const part = ((st.pop + 0.6 * st.jobs) * sh(q)) / Math.max(st.cityPop * 1.3, 8000);
        list.push({ i: j, w: Math.min(0.25, part * (p.airport ? 0.25 : 0.6)) });
      }
      if (p.airport)
        for (const { p: q, i: j } of stations) {
          if (!isFinite(reach[j].cost[i]) || p.airport.rail === q.id) continue;
          const f = D.airportFrom(q, p);
          if (f > 0.0005) list.push({ i: j, w: Math.min(0.3, f * 0.45) });
        }
      list.sort((a, b) => b.w - a.w);
      const top = list.slice(0, 8);
      const sum = top.reduce((a, x) => a + x.w, 0);
      if (sum > 0.6) for (const x of top) x.w *= 0.6 / sum;
      access.set(i, top);
    }

    const add = (kind: DemandKind, o: number, d: number, pool: number, km: number, plus: number, week?: [number, number]) => {
      const c = reach[o].cost[d];
      if (!isFinite(c) || pool < 0.02) return;
      const alt = altCost(kind, km) / this.s.diff.comp;
      const cost = c + plus;
      if (choose(kind, cost, alt) * pool * this.s.diff.demand < 0.12) return;
      const legs = this.legsTo(reach[o], d);
      if (!legs.length) return;
      out.push({
        o: P[o].id, d: P[d].id, kind, pool, alt, cost, legs, daily: 0, base: 0, season: 1, w: 0, last: now,
        sat: week?.[0] ?? (kind === 'air' ? 0.95 : 0.72), sun: week?.[1] ?? (kind === 'air' ? 1.05 : 0.5),
      });
    };

    // city trips between stops
    for (const { p: a, i } of stops) {
      const near = stops.filter((x) => x.i !== i && haversineKm(a.lat, a.lon, x.p.lat, x.p.lon) < 25);
      const pull = near.reduce((s, x) => s + Demand.attr(x.p.stop!) * sh(x.p) * Demand.decay(haversineKm(a.lat, a.lon, x.p.lat, x.p.lon)), 0);
      for (const { p: b, i: j } of near) {
        const km = haversineKm(a.lat, a.lon, b.lat, b.lon);
        if (km < 0.3) continue;
        add('local', i, j, D.local(a.stop!, b.stop!, km, pull, sh) * grow(a.id), km, 5);
      }
    }
    // to and from stations and airports by bus or tram, whoever runs the trains and planes
    for (const { p: hub, i } of [...stations, ...airports]) {
      const perDay = hub.airport ? (hub.airport.paxM * 1e6) / 730 : hub.node!.pax;
      for (const { i: j, w } of access.get(i)!) {
        const q = P[j];
        const km = haversineKm(hub.lat, hub.lon, q.lat, q.lon);
        const pool = perDay * w * 0.6;
        const kind: DemandKind = q.node ? 'rail' : 'local';
        // airport travellers have luggage and pay for parking: the alternative is worse for them
        const bonus = hub.airport ? -18 : 0;
        add(kind, j, i, pool * grow(q.id), km, 5 + bonus);
        add(kind, i, j, pool * grow(q.id), km, 5 + bonus);
      }
    }
    // rail journeys, with their first or last part on our buses and trams
    const long = (list: { p: (typeof P)[number]; i: number }[], kind: DemandKind, pool: (a: number, b: number) => number, plus: number) => {
      for (const { p: a, i } of list)
        for (const { p: b, i: j } of list) {
          if (i === j) continue;
          const base = pool(i, j);
          if (base < 0.05) continue;
          const km = haversineKm(a.lat, a.lon, b.lat, b.lon);
          const n = a.node;
          const week: [number, number] | undefined = kind === 'rail' ? [n?.sat ?? n?.we ?? 0.55, n?.sun ?? n?.we ?? 0.48] : undefined;
          const ao = access.get(i)!;
          const bo = access.get(j)!;
          const used = ao.reduce((s, x) => s + x.w, 0) * 0.5 + bo.reduce((s, x) => s + x.w, 0) * 0.5;
          add(kind, i, j, base * (1 - used), km, plus, week);
          for (const x of ao) if (x.i !== j) add(kind, x.i, j, base * x.w * 0.5 * 1.3, km, plus - 9, week);
          for (const x of bo) if (x.i !== i) add(kind, i, x.i, base * x.w * 0.5 * 1.3, km, plus - 9, week);
        }
    };
    long(stations, 'rail', (i, j) => D.rail(P[i], P[j]) * Math.sqrt(grow(P[i].id) * grow(P[j].id)), 2);
    long(airports, 'air', (i, j) => D.air(P[i], P[j]) * Math.sqrt(grow(P[i].id) * grow(P[j].id)), 55);
    return out;
  }

  /** People choosing us per journey: price, time and habit, plus yesterday's crowding and punctuality. */
  volumes() {
    const rep = 0.75 + this.s.rep / 200;
    const day = dayOf(this.s.min);
    for (const it of this.itins) {
      let cost = it.cost;
      let fame = 1;
      let regs = 0;
      let lift = 0;
      for (const { l, from, to } of it.legs) {
        const ln = l.line;
        cost += (1 - ln.punct) * 14 + Math.max(0, ln.crowd - 0.85) * 0.5 * Math.min(40, rideMin(l, from, to));
        fame = Math.min(fame, ln.fame);
        regs += ln.regulars / it.legs.length;
        lift += hype(ln, this.s.min) / it.legs.length;
      }
      it.base = it.pool * choose(it.kind, cost, it.alt) * fame * (1 + REGULARS_LIFT * regs) * rep * this.s.diff.demand;
      const [x, ev] = this.boost ? this.boost(it) : [1, null];
      it.season = this.w.seasons.at(it, day);
      it.daily = it.base * it.season * x * lift;
      it.ev = ev;
      it.extra = 1 - 1 / x;
    }
  }
}

const itKey = (i: Itin) => `${i.kind}|${i.o}|${i.d}|${i.legs.map((l) => `${l.l.key}#${l.from}-${l.to}`).join('/')}`;

/** People who start this journey between two moments. */
export function arrivals(it: Itin, a: number, b: number): number {
  if (b <= a) return 0;
  const c = CUM[it.kind];
  let sum = 0;
  for (let t = a; t < b; ) {
    const day = Math.floor(t / 1440);
    const end = Math.min(b, (day + 1) * 1440);
    const dow = (day + 4) % 7;
    const f = dow === 6 ? it.sat : dow === 0 ? it.sun : 1;
    const x = c[Math.min(1440, Math.floor(t - day * 1440))];
    const y = c[Math.min(1440, Math.floor(end - day * 1440))];
    sum += (y - x) * f;
    t = end;
  }
  return sum * it.daily;
}

/** Map geometry of a leg. */
export function legCoords(w: World, rt: LineRt, i: number, geom: (raw: number) => [number, number][] | undefined, decode: (s: string) => [number, number][]): [number, number][] {
  const leg = rt.legs[i];
  const a = w.places.get(leg.from);
  const b = w.places.get(leg.to);
  if (!a || !b) return [];
  if (rt.mode === 'plane') return greatCircle([a.lon, a.lat], [b.lon, b.lat], 24);
  if (rt.mode !== 'train') return rt.line.road?.[i] ? decode(rt.line.road[i].g) : [[a.lon, a.lat], [b.lon, b.lat]];
  return leg.path ? pathCoords(w, leg.path, geom) : [[a.lon, a.lat], [b.lon, b.lat]];
}

export function pathCoords(w: World, p: RailPath, geom: (raw: number) => [number, number][] | undefined): [number, number][] {
  const N = w.data.rail.nodes;
  const out: [number, number][] = [];
  p.edges.forEach((ei, k) => {
    const e = w.edges[ei];
    const from = p.nodes[k];
    let c = (e.raw >= 0 && geom(e.raw)) || ([[N[e.a].lon, N[e.a].lat], [N[e.b].lon, N[e.b].lat]] as [number, number][]);
    if (from !== e.a) c = c.slice().reverse();
    for (let q = out.length ? 1 : 0; q < c.length; q++) out.push(c[q]);
  });
  return out.length ? out : [[N[p.nodes[0]].lon, N[p.nodes[0]].lat]];
}
