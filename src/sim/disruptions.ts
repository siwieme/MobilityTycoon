import { haversineKm } from '../core/geo';
import { gameDate, news, nextId } from '../core/state';
import type { Disruption, DisruptionKind, Response, Weather } from '../core/types';
import { depotKind } from '../core/types';
import type { LegFx, LegRt, LineRt } from './network';
import { shareOfDay } from './schedule';
import type { Run, Sim } from './sim';

export interface Option {
  id: Response;
  ok: boolean;
  /** why it is not possible */
  why?: string;
  /** extra minutes for an average passenger who still travels */
  delay: number;
  cost: number;
  /** passengers who give up */
  lost: number;
  note?: string;
}
export interface LiveEvent {
  id: string;
  src: 'trains' | 'roads';
  text: string;
  /** places along the disruption, [lat, lon] */
  at: [number, number][];
  /** for trains: pairs of stations, or single ones */
  between?: string[][];
  closed: boolean;
  hours: number;
}

const CAUSES: Record<'block' | 'slow' | 'breakdown' | 'road' | 'roadClosed', string[]> = {
  block: ['signal', 'wire', 'tree', 'crossing', 'trespass', 'flood', 'police'],
  slow: ['speed', 'points', 'heat', 'leaves', 'works'],
  breakdown: ['door', 'engine', 'brakes', 'software'],
  road: ['roadworks', 'lane', 'pipe', 'event'],
  roadClosed: ['resurfacing', 'sewer', 'bridge', 'market'],
};
const RAIL = new Set(['train']);
const isRoad = (rt: LineRt) => rt.mode === 'bus' || rt.mode === 'tram' || rt.mode === 'coach';

export const CALM: Weather = { wind: 14, gust: 22, vis: 10, snow: 0, storm: false, temp: 10 };

/** What the weather does to an airport: extra minutes per flight, or closed. */
export function weatherEffect(w: Weather): { cause: string; extra: number; closed: boolean } | null {
  if (w.gust >= 110) return { cause: 'gale', extra: 0, closed: true };
  if (w.snow >= 3) return { cause: 'blizzard', extra: 0, closed: true };
  if (w.vis < 0.15) return { cause: 'densefog', extra: 0, closed: true };
  if (w.storm) return { cause: 'thunder', extra: 50, closed: false };
  if (w.snow >= 0.4) return { cause: 'snow', extra: 55, closed: false };
  if (w.vis < 0.6) return { cause: 'fog', extra: 40, closed: false };
  if (w.gust >= 75) return { cause: 'wind', extra: 30, closed: false };
  return null;
}

/** Everything that goes wrong, and what the player does about it. */
export class Disruptions {
  /** new ones the interface has not shown yet */
  fresh: string[] = [];
  /** goes up whenever effects on lines change */
  version = 0;
  private pending: LiveEvent[] = [];
  constructor(private sim: Sim) {}

  private get s() {
    return this.sim.s;
  }
  get(id: string) {
    return this.s.disruptions.find((d) => d.id === id);
  }

  // ---------------------------------------------------------------- effects on lines

  private matches(d: Disruption, rt: LineRt, leg: LegRt, i: number): boolean {
    if (d.airport) return rt.mode === 'plane' && (leg.from === d.airport || leg.to === d.airport);
    if (d.edges) return rt.mode === 'train' && !!leg.path?.edges.some((e) => d.edges!.includes(this.sim.world.edges[e].key));
    if (d.kind === 'road') return d.hits.some((h) => h.line === rt.line.id && h.leg === i);
    return false;
  }

  /** Work out which lines are hit and set the effect on every leg. */
  apply() {
    const s = this.s;
    this.version++;
    for (const rt of this.sim.net.rts.values()) for (const l of rt.legs) l.fx = null;
    for (const d of s.disruptions) {
      if (d.kind === 'breakdown') continue;
      if (d.kind === 'road') d.hits = d.hits.filter((h) => (this.sim.net.rts.get(h.line)?.legs.length ?? 0) > h.leg);
      else {
        d.hits = [];
        for (const rt of this.sim.net.rts.values()) if (rt.ok && rt.have) rt.legs.forEach((l, i) => this.matches(d, rt, l, i) && d.hits.push({ line: rt.line.id, leg: i }));
      }
      for (const h of d.hits) {
        const rt = this.sim.net.rts.get(h.line)!;
        const leg = rt.legs[h.leg];
        const fx = this.effect(d, rt, leg);
        // the worst disruption on a leg counts
        if (!leg.fx || (fx.closed && !leg.fx.closed)) leg.fx = fx;
      }
    }
  }

  private effect(d: Disruption, rt: LineRt, leg: LegRt): LegFx {
    const a = d.answer[rt.line.id] ?? '';
    let mult = d.mult;
    let extra = d.kind === 'weather' ? (weatherEffect(this.s.weather[d.airport!] ?? CALM)?.extra ?? 30) : 0;
    if (a === 'reduce') {
      mult = 1 + (mult - 1) * 0.4;
      extra *= 0.45;
    }
    if (a === 'deice') extra = Math.min(extra, 12);
    const fx: LegFx = { dis: d.id, closed: d.closed || a === 'cancel', mult, extra, answer: a, until: d.end };
    if (a === 'detour' || a === 'divert') {
      const det = this.detour(d, rt, leg);
      if (det) {
        fx.detour = det;
        fx.answer = 'detour';
      }
    }
    // a detour also helps when the road is merely slow
    if (fx.answer === 'detour' && fx.detour) fx.closed = false;
    return fx;
  }

  private detour(d: Disruption, rt: LineRt, leg: LegRt): LegFx['detour'] | null {
    if (rt.mode === 'train') {
      const p = this.sim.world.path(leg.from, leg.to, rt.prof, new Set(d.edges));
      if (!p || p.km > leg.km * 5 + 150) return null;
      return { path: p, km: p.km, min: p.min * 1.12 + 4 };
    }
    if (rt.mode === 'plane') return { km: leg.km + 90, min: leg.min + 75 };
    if (rt.mode === 'tram') return null;
    return { km: leg.km * 1.3 + 0.4, min: leg.min * 1.32 + 1.5 };
  }

  // ---------------------------------------------------------------- choosing an answer

  /** People travelling over a leg on a weekday. */
  legPax(rt: LineRt, leg: number): number {
    let n = 0;
    for (const it of this.sim.net.itins)
      for (const l of it.legs) if (l.l === rt && Math.min(l.from, l.to) <= leg && Math.max(l.from, l.to) > leg) n += it.daily;
    return Math.min(n, rt.slots.length * 2 * rt.cap);
  }
  /** People who would use replacement buses on a leg: those on the trains, and everybody who gets on right beside the gap. */
  private busUsers(rt: LineRt, leg: number): number {
    let on = 0;
    let beside = 0;
    for (const it of this.sim.net.itins)
      for (const l of it.legs)
        if (l.l === rt && Math.min(l.from, l.to) <= leg && Math.max(l.from, l.to) > leg) {
          if (l.from === leg || l.from === leg + 1) beside += it.daily;
          else on += it.daily;
        }
    return Math.min(on, rt.slots.length * 2 * rt.cap) + beside;
  }
  private legFare(rt: LineRt, leg: number): number {
    let n = 0;
    let f = 0;
    for (const it of this.sim.net.itins)
      for (const l of it.legs)
        if (l.l === rt && Math.min(l.from, l.to) <= leg && Math.max(l.from, l.to) > leg) {
          n += it.daily;
          f += it.daily * l.fare;
        }
    return n ? f / n : 0;
  }
  private ownBuses(lat: number, lon: number): boolean {
    const s = this.s;
    const w = this.sim.world;
    const idle = s.vehicles.filter((v) => !v.line && !v.charter && ['bus', 'coach'].includes(w.type(v.type).kind)).length;
    return idle > 0 && s.depots.some((x) => {
      const p = w.places.get(x.place);
      return x.kind === 'road' && p && haversineKm(p.lat, p.lon, lat, lon) < 80;
    });
  }
  private spare(rt: LineRt) {
    return this.s.vehicles.find((v) => {
      if (v.line) return false;
      const t = this.sim.world.type(v.type);
      return t.kind === rt.mode || (depotKind(t.kind) === 'road' && depotKind(rt.mode) === 'road');
    });
  }

  busPax = (km: number, own: boolean) => (0.9 + 0.17 * km) * (own ? 0.45 : 1) * this.s.diff.cost;

  /** The possible answers for one line, each with what it will do. */
  options(d: Disruption, lineId: string): Option[] {
    const rt = this.sim.net.rts.get(lineId);
    if (!rt) return [];
    const now = this.s.min;
    const left = Math.max(1, d.end - now);
    if (d.kind === 'breakdown') {
      const r = this.sim.runs.get(d.vehicle!);
      const n = Math.max(r?.load ?? 0, 1);
      const out: Option[] = [
        { id: 'wait', ok: true, delay: left, cost: 0, lost: n * 0.5 },
        { id: 'rescue', ok: left > 45, why: left > 45 ? undefined : 'soon', delay: Math.min(left, 40), cost: this.rescueCost(rt), lost: n * 0.1 },
        { id: 'spare', ok: !!this.spare(rt), why: this.spare(rt) ? undefined : 'nospare', delay: 15, cost: 0, lost: 0 },
      ];
      return out;
    }
    const legs = d.hits.filter((h) => h.line === lineId).map((h) => h.leg);
    if (!legs.length) return [];
    const m = now % 1440;
    const span = (kind: 'local' | 'rail' | 'air') => {
      let x = 0;
      for (let t = 0; t < left; ) {
        const a = (m + t) % 1440;
        const b = Math.min(1440, a + left - t);
        x += shareOfDay(kind, a, b);
        t += b - a;
      }
      return x;
    };
    const f = span(rt.mode === 'plane' ? 'air' : rt.mode === 'train' || rt.mode === 'coach' ? 'rail' : 'local');
    let trips = 0;
    for (let day = Math.floor(now / 1440); day * 1440 < d.end; day++) for (const x of rt.slots) if (day * 1440 + x >= now && day * 1440 + x < d.end) trips += 2;
    trips = Math.min(trips, (left / rt.cycle) * rt.have * 2 + 2);
    const pax = Math.max(...legs.map((i) => this.legPax(rt, i))) * f;
    const fare = Math.max(...legs.map((i) => this.legFare(rt, i)));
    const km = legs.reduce((a, i) => a + rt.legs[i].km, 0);
    const plain = legs.reduce((a, i) => a + rt.legs[i].min, 0);
    const kmCost = rt.types.length ? rt.types.reduce((a, t) => a + t.km, 0) / rt.types.length : 3;
    const slowBy = legs.reduce((a, i) => a + rt.legs[i].min * (d.mult - 1), 0) + (d.kind === 'weather' ? (weatherEffect(this.s.weather[d.airport!] ?? CALM)?.extra ?? 30) * legs.length : 0);
    const out: Option[] = [];
    const quit = (delay: number) => pax * Math.min(0.9, delay / (rt.mode === 'plane' ? 700 : 170));
    const wait = d.closed ? left / 2 : slowBy;
    out.push({ id: 'wait', ok: true, delay: wait, cost: 0, lost: d.closed ? pax * Math.min(0.92, 0.25 + left / 400) : quit(wait) });
    if (!d.closed) out.push({ id: 'reduce', ok: rt.slots.length > 3, why: rt.slots.length > 3 ? undefined : 'few', delay: slowBy * 0.42 + rt.line.plan.day * 0.3, cost: 0, lost: Math.max(quit(slowBy * 0.42 + 6), pax - (trips / 2) * rt.cap) });
    if (d.kind === 'weather') {
      const w = this.s.weather[d.airport!] ?? CALM;
      const icy = w.snow > 0 || w.temp < 0;
      if (!d.closed) out.push({ id: 'deice', ok: icy, why: icy ? undefined : 'noice', delay: Math.min(slowBy, 12 * legs.length), cost: trips * 1400 * this.s.diff.cost, lost: quit(12) });
      out.push({ id: 'divert', ok: true, delay: 75 * legs.length, cost: trips * (90 * kmCost + 900) * this.s.diff.cost, lost: quit(75) });
    } else {
      const det = legs.map((i) => this.detour(d, rt, rt.legs[i]));
      if (rt.mode !== 'plane') {
        const ok = det.every(Boolean);
        const dm = ok ? det.reduce((a, x) => a + x!.min, 0) - plain : 0;
        const dk = ok ? det.reduce((a, x) => a + x!.km, 0) - km : 0;
        out.push({ id: 'detour', ok, why: ok ? undefined : rt.mode === 'tram' ? 'rails' : 'noroute', delay: Math.max(0, dm), cost: Math.max(0, trips * dk * kmCost * this.s.diff.cost), lost: quit(Math.max(0, dm)) });
      }
    }
    if (d.closed && rt.mode !== 'plane') {
      const own = this.ownBuses(d.lat, d.lon);
      if (rt.mode !== 'bus' && rt.mode !== 'coach') {
        const delay = Math.max(0, 14 * legs.length + km * 1.45 - plain);
        const n = Math.max(...legs.map((i) => this.busUsers(rt, i))) * f;
        out.push({ id: 'bus', ok: true, delay, cost: n * 0.9 * this.busPax(km, own), lost: pax * 0.1, note: own ? 'own' : 'hired' });
      }
      out.push({ id: 'turn', ok: rt.legs.length > 1, why: rt.legs.length > 1 ? undefined : 'oneleg', delay: 0, cost: Math.min(pax, rt.have * rt.cap * 0.3) * fare, lost: pax });
    }
    out.push({ id: 'cancel', ok: true, delay: 0, cost: Math.min(pax, rt.have * rt.cap * 0.3) * fare, lost: pax });
    return out;
  }

  private rescueCost(rt: LineRt) {
    return Math.round((rt.mode === 'train' ? 9000 : rt.mode === 'plane' ? 22000 : rt.mode === 'tram' ? 2500 : 900) * this.s.diff.cost);
  }

  /** The player (or a standing instruction) answers. */
  answer(id: string, lineId: string, r: Response, byPlayer = true) {
    const d = this.get(id);
    const rt = this.sim.net.rts.get(lineId);
    if (!d || !rt) return;
    const o = this.options(d, lineId).find((x) => x.id === r);
    if (!o?.ok) throw new Error('not possible');
    const before = d.answer[lineId];
    d.answer[lineId] = r;
    if (byPlayer && !before) this.s.rep = Math.min(100, this.s.rep + 0.15);
    if (byPlayer) d.byPlayer = true;
    if (d.kind === 'breakdown') {
      const run = this.sim.runs.get(d.vehicle!);
      if (r === 'rescue') {
        this.pay(d, o.cost);
        d.end = Math.min(d.end, this.s.min + 40);
        if (run) run.stuck = d.end;
      } else if (r === 'spare' && run) {
        const v = this.spare(rt)!;
        run.v.line = null;
        v.line = lineId;
        this.sim.runs.delete(run.v.id);
        run.v = v;
        run.t = this.sim.world.type(v.type);
        run.stuck = this.s.min + 15;
        this.sim.runs.set(v.id, run);
        d.end = this.s.min + 1;
        this.sim.touch();
      }
      if (run?.phase === 'hold') this.sim.plan(run, Math.max(this.s.min + 1, run.stuck));
      return;
    }
    this.apply();
    // vehicles that were holding act on the new instruction right away
    for (const run of this.sim.runs.values()) if (run.line === lineId && run.phase === 'hold' && run.stuck <= this.s.min) this.sim.plan(run, this.s.min + 1);
    // de-icing is paid per flight; settle it up front
    if (r === 'deice') this.pay(d, o.cost);
  }

  private pay(d: Disruption, x: number) {
    d.cost += x;
    this.s.cash -= x;
    this.s.today.other += x;
  }
  payBus(id: string, n: number, km: number) {
    const d = this.get(id);
    if (!d || n <= 0) return;
    this.pay(d, n * this.busPax(km, this.ownBuses(d.lat, d.lon)));
    d.paxHit += n;
  }

  // ---------------------------------------------------------------- time

  tick() {
    const s = this.s;
    let changed = false;
    for (const d of [...s.disruptions]) {
      if (d.end <= s.min) {
        s.disruptions.splice(s.disruptions.indexOf(d), 1);
        const lines = new Set(d.hits.map((h) => h.line));
        if (d.byPlayer) {
          s.totals.solved++;
          s.rep = Math.min(100, s.rep + 0.25);
        }
        if (lines.size) news(s, 'news.over', 'info', { cause: d.cause, place: this.placeName(d) });
        changed = true;
        continue;
      }
      if (d.decideBy <= s.min)
        for (const id of new Set(d.hits.map((h) => h.line))) {
          if (d.answer[id]) continue;
          const l = s.lines.find((x) => x.id === id);
          if (!l) continue;
          const o = this.options(d, id);
          if (!o.length) continue;
          const pick = o.find((x) => x.id === l.standing && x.ok) ?? o[0];
          this.answer(d.id, id, pick.id, false);
          changed = true;
        }
    }
    if (changed) {
      this.apply();
      for (const r of this.sim.runs.values()) if (r.phase === 'hold' && r.stuck <= s.min) this.sim.plan(r, s.min + 1);
    }
  }

  placeName(d: Disruption): string {
    const w = this.sim.world;
    if (d.airport) return w.places.get(d.airport)?.name ?? '';
    if (d.edges?.length) {
      const e = w.edges[w.byKey.get(d.edges[0]) ?? 0];
      return `${w.data.rail.nodes[e.a].name} – ${w.data.rail.nodes[e.b].name}`;
    }
    const h = d.hits[0];
    const rt = h && this.sim.net.rts.get(h.line);
    if (!rt) return '';
    if (d.kind === 'breakdown') return w.places.get(rt.line.stops[h.leg])?.name ?? '';
    const l = rt.legs[h.leg];
    return l ? `${w.places.get(l.from)?.name} – ${w.places.get(l.to)?.name}` : '';
  }

  hourly() {
    const s = this.s;
    this.weather();
    const lines = [...this.sim.net.rts.values()].filter((r) => r.ok && r.have && !r.line.paused);
    if (!lines.length || s.min < 5 * 1440) return;
    const rng = this.sim.rng;
    const rate = (n: number) => (n ? (s.diff.incidents * (0.9 + 0.3 * Math.min(n, 20))) / 168 : 0);
    const hour = (s.min / 60) % 24;
    // things go wrong while services are running
    const day = hour >= 5 && hour < 22 ? 1.35 : 0.1;
    const trains = lines.filter((r) => r.mode === 'train');
    const road = lines.filter(isRoad);
    // the difficulty decides how often; a real report goes first, and without one we invent something
    const happen = (k: 'trains' | 'roads', on: LineRt[], chance: number) => {
      if (s.live[k] === 'off' || !on.length) return;
      const live = s.live[k] === 'live';
      const now = rng.next() < chance;
      if (live && (now || this.direct) && this.importLive(k)) return;
      if (now) this.simulate(on);
    };
    happen('trains', trains, rate(trains.length) * day);
    happen('roads', road, rate(road.length) * day * 0.75);
    // vehicles break down more often when they are unreliable
    if (s.live.trains !== 'off' && rng.next() < rate(lines.length) * day * 0.35) this.breakdown(lines);
  }

  /** Invent an incident on one of these lines. */
  simulate(lines: LineRt[], force?: { kind?: DisruptionKind; closed?: boolean; hours?: number }): Disruption | null {
    const rng = this.sim.rng;
    const s = this.s;
    const all = lines.flatMap((rt) => rt.legs.map((leg, i) => ({ rt, leg, i }))).filter((x) => !x.leg.fx);
    if (!all.length) return null;
    // long legs have more that can go wrong
    const sum = all.reduce((a, x) => a + 2 + Math.sqrt(x.leg.km), 0);
    let r = rng.next() * sum;
    const x = all.find((q) => (r -= 2 + Math.sqrt(q.leg.km)) <= 0) ?? all[0];
    const w = this.sim.world;
    if (RAIL.has(x.rt.mode)) {
      const closed = force?.closed ?? rng.next() < 0.6;
      const e = w.edges[rng.pick(x.leg.path!.edges)];
      const n = w.data.rail.nodes;
      const h = force?.hours ?? (closed ? rng.range(2, 9) : rng.range(6, 40)) * s.diff.severity;
      return this.add({
        kind: closed ? 'block' : 'slow', src: 'sim', cause: rng.pick(CAUSES[closed ? 'block' : 'slow']), closed, mult: closed ? 1 : 1 + rng.range(0.35, 0.9) * s.diff.severity,
        lat: (n[e.a].lat + n[e.b].lat) / 2, lon: (n[e.a].lon + n[e.b].lon) / 2, edges: [e.key], hits: [],
      }, h);
    }
    if (x.rt.mode === 'plane') return null;
    const closed = force?.closed ?? rng.next() < 0.4;
    const a = w.place(x.leg.from);
    const b = w.place(x.leg.to);
    // other lines between the same two stops use the same street
    const hits = lines.flatMap((rt) => rt.legs.map((l, i) => ({ l, line: rt.line.id, leg: i }))).filter((q) => (q.l.from === a.id && q.l.to === b.id) || (q.l.from === b.id && q.l.to === a.id));
    return this.add({
      kind: 'road', src: 'sim', cause: rng.pick(CAUSES[closed ? 'roadClosed' : 'road']), closed, mult: closed ? 1 : 1 + rng.range(0.6, 1.8) * s.diff.severity,
      lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2, hits: hits.map(({ line, leg }) => ({ line, leg })),
    }, force?.hours ?? (closed ? rng.range(8, 60) : rng.range(12, 96)) * s.diff.severity);
  }

  breakdown(lines: LineRt[], hours?: number): Disruption | null {
    const rng = this.sim.rng;
    const ids = new Set(lines.map((l) => l.line.id));
    const runs = [...this.sim.runs.values()].filter((r) => ids.has(r.line) && r.stuck <= this.s.min && r.phase === 'move');
    if (!runs.length) return null;
    const sum = runs.reduce((a, r) => a + 1.02 - r.t.rel, 0);
    let x = rng.next() * sum;
    const r: Run = runs.find((q) => (x -= 1.02 - q.t.rel) <= 0) ?? runs[0];
    const rt = this.sim.net.rts.get(r.line)!;
    const stop = Math.max(0, Math.min(rt.line.stops.length - 1, r.stop + r.dir));
    const p = this.sim.world.place(rt.line.stops[stop]);
    const h = hours ?? rng.range(1.5, 5) * this.s.diff.severity;
    const d = this.add({ kind: 'breakdown', src: 'sim', cause: rng.pick(CAUSES.breakdown), closed: true, mult: 1, lat: p.lat, lon: p.lon, vehicle: r.v.id, hits: [{ line: r.line, leg: stop }] }, h);
    r.stuck = d.end;
    return d;
  }

  private add(x: Pick<Disruption, 'kind' | 'src' | 'cause' | 'closed' | 'mult' | 'lat' | 'lon' | 'hits'> & Partial<Disruption>, hours: number): Disruption {
    const s = this.s;
    const d: Disruption = { id: nextId(s, 'x'), start: s.min, end: s.min + Math.max(30, hours * 60), decideBy: s.min + s.diff.decide, answer: {}, cost: 0, paxHit: 0, ...x };
    s.disruptions.push(d);
    this.apply();
    this.fresh.push(d.id);
    news(s, `news.${d.kind}`, 'bad', { cause: d.cause, place: this.placeName(d) });
    return d;
  }

  // ---------------------------------------------------------------- live events

  offer(events: LiveEvent[]) {
    this.pending = events.filter((e) => !this.s.seenLive.includes(e.id));
  }

  /** At real-time speed the feeds are followed directly instead of at the pace of the difficulty. */
  direct = false;

  /** Bring in one real event that touches the network. */
  private importLive(k: 'trains' | 'roads'): boolean {
    const s = this.s;
    const list = this.pending.filter((x) => x.src === k);
    // start anywhere in the list, so it is not always the same street
    const from = Math.floor(this.sim.rng.next() * list.length);
    for (let i = 0; i < list.length; i++) {
      const e = list[(from + i) % list.length];
      if (!this.fit(e)) continue;
      s.seenLive.push(e.id);
      if (s.seenLive.length > 500) s.seenLive.shift();
      this.pending.splice(this.pending.indexOf(e), 1);
      s.liveHit[k] = s.min;
      return true;
    }
    return false;
  }
  /** One thing at a time: lines that already have trouble of this kind are left alone. */
  private free(kind: 'rail' | 'road', line: string): boolean {
    return !this.s.disruptions.some((d) => (kind === 'road' ? d.kind === 'road' : !!d.edges) && d.hits.some((h) => h.line === line));
  }
  private fit(e: LiveEvent): Disruption | null {
    const w = this.sim.world;
    const near = (la: number, lo: number, km: number) => e.at.some(([a, b]) => haversineKm(a, b, la, lo) < km);
    const base = { src: 'live' as const, cause: 'live', text: e.text.slice(0, 300), closed: e.closed, lat: e.at[0]?.[0] ?? 0, lon: e.at[0]?.[1] ?? 0 };
    if (e.src === 'trains') {
      const N = w.data.rail.nodes;
      const edges = new Set<string>();
      const hit = new Set<string>();
      for (const b of e.between ?? []) {
        if (b.length > 1) for (const q of w.path(b[0], b[1])?.edges ?? []) hit.add(w.edges[q].key);
        else for (const ed of w.edges) if (N[ed.a].id === b[0] || N[ed.b].id === b[0]) hit.add(ed.key);
      }
      for (const rt of this.sim.net.rts.values()) {
        if (rt.mode !== 'train' || !rt.ok || !rt.have || !this.free('rail', rt.line.id)) continue;
        for (const l of rt.legs)
          for (const q of l.path!.edges) {
            const ed = w.edges[q];
            if (e.between) {
              if (hit.has(ed.key)) edges.add(ed.key);
              continue;
            }
            const [a, b] = [N[ed.a], N[ed.b]];
            const both = near(a.lat, a.lon, 2.5) && near(b.lat, b.lon, 2.5);
            if (both || near((a.lat + b.lat) / 2, (a.lon + b.lon) / 2, Math.max(1.2, ed.km * 0.35)) || (e.at.length === 1 && near(a.lat, a.lon, 1.2))) edges.add(ed.key);
          }
      }
      if (!edges.size) return null;
      if (e.between) {
        const ed = w.edges.find((x) => edges.has(x.key))!;
        const [a, b] = [N[ed.a], N[ed.b]];
        Object.assign(base, { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 });
      }
      return this.add({ ...base, kind: e.closed ? 'block' : 'slow', mult: e.closed ? 1 : 1.5, edges: [...edges].slice(0, 8), hits: [] }, e.hours);
    }
    const hits: { line: string; leg: number }[] = [];
    let spot: [number, number] | null = null;
    for (const rt of this.sim.net.rts.values()) {
      if (!isRoad(rt) || !rt.ok || !rt.have || !this.free('road', rt.line.id)) continue;
      rt.legs.forEach((_, i) => {
        const p = this.sim.roadPoints(rt.line, i).find(([lo, la]) => near(la, lo, rt.mode === 'coach' ? 0.25 : 0.06));
        if (!p) return;
        hits.push({ line: rt.line.id, leg: i });
        spot ??= p;
      });
    }
    if (!hits.length || !spot) return null;
    return this.add({ ...base, lat: spot[1], lon: spot[0], kind: 'road', mult: e.closed ? 1 : 1.7, hits }, e.hours);
  }

  // ---------------------------------------------------------------- weather

  /** Airports with flights. */
  airports(): string[] {
    const out = new Set<string>();
    for (const rt of this.sim.net.rts.values()) if (rt.mode === 'plane') for (const id of rt.line.stops) out.add(id);
    return [...out];
  }

  setWeather(live: Record<string, Weather>) {
    if (this.s.live.weather !== 'live') return;
    for (const [k, v] of Object.entries(live)) this.s.weather[k] = { ...v, live: true };
  }

  private weather() {
    const s = this.s;
    if (s.live.weather === 'off') {
      s.weather = {};
      return;
    }
    const rng = this.sim.rng;
    const month = gameDate(s.min).getUTCMonth();
    const winter = Math.max(0, Math.cos(((month + 0.5) / 12) * 2 * Math.PI));
    for (const id of this.airports()) {
      const p = this.sim.world.places.get(id);
      if (!p) continue;
      const old = s.weather[id];
      if (s.live.weather === 'live' && old?.live) {
        this.judge(id);
        continue;
      }
      const north = (p.lat - 36) / 24;
      const w: Weather = old ? { ...old } : { ...CALM };
      const mean = 22 - north * 14 - winter * 14 + (1 - winter) * 3;
      const h = (s.min / 60) % 24;
      w.temp = w.temp * 0.9 + (mean + 5 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + rng.range(-3, 3)) * 0.1;
      w.wind = Math.max(3, w.wind * 0.85 + (14 + winter * 8 * north + rng.range(-6, 6)) * 0.15);
      w.gust = Math.max(w.wind * 1.4, w.gust * 0.8);
      w.vis = Math.min(10, w.vis * 1.45 + 0.05);
      w.snow = w.snow > 0.3 ? w.snow * 0.72 : 0;
      if (w.storm && rng.next() < 0.45) w.storm = false;
      // roughly one spell of bad weather per airport every two weeks on Normal
      const bad = (s.diff.incidents * 0.8) / (14 * 24);
      if (rng.next() < bad) {
        const x = rng.next();
        const sev = s.diff.severity;
        if (w.temp < 2 && x < 0.55) w.snow = rng.range(0.8, 3.4) * sev;
        else if (month > 3 && month < 9 && x < 0.6) w.storm = true;
        else if (x < 0.75) w.vis = rng.range(0.08, 0.35) / sev;
        else w.gust = rng.range(85, 125) * Math.sqrt(sev);
      }
      s.weather[id] = w;
      this.judge(id);
    }
  }

  /** Start, change or end the weather disruption at an airport. */
  private judge(id: string) {
    const s = this.s;
    const e = weatherEffect(s.weather[id]);
    const d = s.disruptions.find((x) => x.airport === id);
    if (!e) return;
    if (d) {
      d.end = Math.max(d.end, s.min + 90);
      if (d.closed !== e.closed) {
        d.closed = e.closed;
        d.cause = e.cause;
        // answers that no longer make sense are asked again
        d.answer = {};
        d.decideBy = s.min + s.diff.decide;
      }
      return;
    }
    const p = this.sim.world.place(id);
    this.add({ kind: 'weather', src: s.weather[id].live ? 'live' : 'sim', cause: e.cause, closed: e.closed, mult: 1, lat: p.lat, lon: p.lon, airport: id, hits: [] }, 3);
  }
}
