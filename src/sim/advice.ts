import { haversineKm } from '../core/geo';
import type { Plan } from '../core/types';
import type { Actions, Draft, Forecast } from './actions';
import type { Sim } from './sim';
import { profileOf, type Place, type World } from './world';

/** Stations passed on the way that are busy enough to stop at. */
export function between(w: World, ids: string[], type: string | null): string[] {
  const p = type ? profileOf(w.type(type)) : undefined;
  const pax = (id: string) => w.place(id).node!.pax;
  const path = (a: string, b: string) => w.path(a, b, p) ?? w.path(a, b);
  // a big station close to one of the ends is worth a small detour, such as Brussel-Zuid on the way to Brussel-Noord
  const legs: [string, string][] = [];
  const used = new Set(ids);
  const split = (a: string, b: string, depth: number) => {
    const direct = path(a, b);
    if (direct && depth < 3) {
      const min = 0.6 * Math.min(pax(a), pax(b));
      const near = [a, b].flatMap((id) => w.nodeGrid.near(w.place(id).lat, w.place(id).lon, 7)).map((x) => x.item).filter((n) => n.pax >= Math.max(min, 9000) && !used.has(n.id));
      for (const n of near.sort((x, y) => y.pax - x.pax).slice(0, 5)) {
        const [x, y] = [path(a, n.id), path(n.id, b)];
        if (x && y && x.km > 1 && y.km > 1 && x.min + y.min < direct.min * 1.15 && x.km + y.km < Math.min(direct.km * 1.15, direct.km + 8)) {
          used.add(n.id);
          split(a, n.id, depth + 1);
          split(n.id, b, depth + 1);
          return;
        }
      }
    }
    legs.push([a, b]);
  };
  for (let i = 1; i < ids.length; i++) split(ids[i - 1], ids[i], 0);
  const out: string[] = [ids[0]];
  for (const [a, b] of legs) {
    const r = path(a, b);
    const min = Math.min(6000, Math.max(700, 0.12 * Math.min(pax(a), pax(b)))) * Math.max(1, (r?.km ?? 0) / 90);
    let last = 0;
    let at = 0;
    r?.edges.slice(0, -1).forEach((e, k) => {
      at += w.edges[e].km;
      const id = w.data.rail.nodes[r.nodes[k + 1]].id;
      const gap = pax(id) > 15000 ? 1 : 2.5;
      if (pax(id) >= min && at - last > gap && r.km - at > gap && !used.has(id) && !out.includes(id)) {
        out.push(id);
        last = at;
      }
    });
    out.push(b);
  }
  return out;
}

export type Patch = Partial<Pick<Draft, 'stops' | 'type' | 'plan' | 'count' | 'fare'>>;
/** One change that would make a line earn more. */
export interface Tip {
  key: 'between' | 'extend' | 'plan' | 'cheaper' | 'dearer';
  /** station the line would reach, or the new price level */
  to?: string;
  n?: number;
  /** extra result a day, and what it costs to do */
  gain: number;
  /** on top of what the line costs now */
  cost: number;
  patch: Patch;
}
export interface Proposal {
  stops: string[];
  type: string;
  plan: Plan;
  count: number;
  pax: number;
  profit: number;
  cost: number;
  payback: number;
}

/** Looks for better lines by trying them out. */
export class Advisor {
  constructor(private sim: Sim, private act: Actions) {}
  private get w() {
    return this.sim.world;
  }

  /** Best timetable and train for these stops, and what comes of it. */
  private tryStops(d: Draft, stops: string[]): { patch: Patch; f: Forecast; cost: number } | null {
    const own = d.id ? this.sim.s.vehicles.filter((v) => v.line === d.id) : [];
    const base: Draft = { ...d, stops, type: own[0]?.type ?? null };
    const t = this.act.tune(base);
    if (!t) return null;
    const patch: Patch = { stops, type: t.type, plan: t.plan, count: Math.max(0, t.count - own.length) };
    const next = { ...base, ...patch };
    const f = this.act.forecast(next);
    return f.ok ? { patch, f, cost: this.act.quote(next).total } : null;
  }

  /** How much travel (in ticket money) a station would add to a set of stops. */
  private value(n: Place, stops: Place[]): number {
    let x = 0;
    for (const s of stops) if (s.id !== n.id) x += this.sim.demand.rail(s, n) * (2 + 0.14 * haversineKm(s.lat, s.lon, n.lat, n.lon));
    return x;
  }

  /** Stations worth travelling to from one end of the line, best first. */
  private beyond(end: Place, stops: Place[], km: number, n: number): string[] {
    const ids = new Set(stops.map((s) => s.id));
    const all = this.w.nodeGrid.near(end.lat, end.lon, km).map((x) => x.item).filter((x) => !ids.has(x.id) && x.pax >= 300 && this.act.licensed(x.cc));
    // the biggest ones are enough: small stations come in between
    const top = all.sort((a, b) => b.pax - a.pax).slice(0, 40).map((x) => this.w.place(x.id));
    const out: string[] = [];
    for (const c of top.map((p) => ({ p, v: this.value(p, stops) })).sort((a, b) => b.v - a.v)) {
      const r = this.w.path(end.id, c.p.id);
      // not back over the line we already have
      if (!r || r.km < 4 || r.nodes.slice(1).some((i) => ids.has(this.w.data.rail.nodes[i].id))) continue;
      out.push(c.p.id);
      if (out.length >= n) break;
    }
    return out;
  }

  /** Where people at the last stop want to go. */
  partners(stops: string[], n = 6): { id: string; name: string; pax: number }[] {
    const a = this.w.places.get(stops[stops.length - 1]);
    if (!a?.node) return [];
    const out: Place[] = [];
    // one station per city is enough to choose from
    for (const id of this.beyond(a, stops.map((x) => this.w.place(x)), 160, n * 3)) {
      const p = this.w.place(id);
      if (out.length < n && out.every((q) => haversineKm(p.lat, p.lon, q.lat, q.lon) > 6)) out.push(p);
    }
    return out.map((p) => ({ id: p.id, name: p.name, pax: this.sim.demand.rail(a, p) }));
  }

  /** The changes that help this line most. `pause` lets the game go on in between and may throw to stop. */
  async improve(d: Draft, pause: () => Promise<void>): Promise<Tip[]> {
    const now = this.act.forecast(d);
    const profit = now.ok ? now.profit + Math.min(0, now.others) * 4 : -Infinity;
    const tips: Tip[] = [];
    const paid = d.id ? 0 : this.act.quote(d).total;
    // advice leaves some money in the bank
    const cash = this.sim.s.rich ? Infinity : this.sim.s.cash * 0.7;
    const add = (key: Tip['key'], r: ReturnType<Advisor['tryStops']>, to?: string) => {
      if (!r || (r.cost > cash && r.cost > paid)) return;
      tips.push({ key, to, gain: r.f.profit + Math.min(0, r.f.others) * 4 - (isFinite(profit) ? profit : 0), cost: Math.max(0, r.cost - paid), patch: r.patch });
    };
    // without a stop list nothing else can be tried for buses and trams: their streets are drawn by hand
    if (now.ok) add('plan', this.tryStops(d, d.stops));
    if (now.ok)
      for (const fare of [0.8, 0.9, 1.15, 1.3, 1.5]) {
        await pause();
        const f = this.act.forecast({ ...d, fare });
        tips.push({ key: fare < d.fare ? 'cheaper' : 'dearer', n: fare, gain: f.profit - now.profit, cost: 0, patch: { fare } });
      }
    if (d.mode === 'train') {
      const full = between(this.w, d.stops, d.type);
      if (full.length > d.stops.length) {
        await pause();
        const r = this.tryStops(d, full);
        add('between', r);
        const tip = tips.find((x) => x.key === 'between');
        if (tip) tip.n = full.length - d.stops.length;
      }
      const P = d.stops.map((x) => this.w.place(x));
      for (const end of [0, 1]) {
        const from = end ? P[P.length - 1] : P[0];
        for (const id of this.beyond(from, P, 90, 2)) {
          await pause();
          const more = between(this.w, [from.id, id], d.type).slice(1).filter((x) => !d.stops.includes(x));
          add('extend', this.tryStops(d, end ? [...d.stops, ...more] : [...more.reverse(), ...d.stops]), id);
        }
      }
    }
    const best = new Map<string, Tip>();
    for (const t of tips) {
      // small gains and changes that take years to pay back are no advice
      if (t.gain < Math.max(250, Math.abs(now.profit) * 0.04) || t.cost > t.gain * 900) continue;
      const kind = t.key === 'cheaper' || t.key === 'dearer' ? 'fare' : t.key;
      const o = best.get(kind);
      if (!o || o.gain - o.cost / 900 < t.gain - t.cost / 900) best.set(kind, t);
    }
    return [...best.values()].sort((a, b) => b.gain - b.cost / 900 - (a.gain - a.cost / 900)).slice(0, 3);
  }

  /** Train lines that would earn well around a place. */
  async propose(lat: number, lon: number, draft: Draft, pause: () => Promise<void>): Promise<Proposal[]> {
    const { s } = this.sim;
    const taken = s.lines.filter((l) => l.mode === 'train').map((l) => new Set(l.stops));
    const near = [25, 60, 150].map((km) => this.w.nodeGrid.near(lat, lon, km).filter((x) => x.item.pax >= 500 && this.act.licensed(x.item.cc))).find((l) => l.length) ?? [];
    const starts = near.sort((a, b) => b.item.pax / (8 + b.km) - a.item.pax / (8 + a.km)).slice(0, 3);
    const found: Proposal[] = [];
    const test = (stops: string[]) => {
      const r = this.tryStops({ ...draft, id: undefined }, stops);
      if (!r || r.f.profit <= 0) return null;
      const p: Proposal = { stops, type: r.patch.type!, plan: r.patch.plan!, count: r.patch.count!, pax: r.f.pax, profit: r.f.profit + Math.min(0, r.f.others) * 4, cost: r.cost, payback: r.cost / r.f.profit };
      return p.profit > 0 && p.payback < 900 && (s.rich || p.cost <= s.cash * 0.75) ? p : null;
    };
    const worth = (p: Proposal) => p.profit - p.cost / 500;
    for (const { item } of starts) {
      const a = this.w.place(item.id);
      // regional lines first, and the big cities further away
      for (const id of new Set([...this.beyond(a, [a], 130, 4), ...this.beyond(a, [a], 420, 2)])) {
        await pause();
        if (taken.some((l) => l.has(a.id) && l.has(id))) continue;
        const p = test(between(this.w, [a.id, id], null));
        if (p) found.push(p);
      }
    }
    found.sort((a, b) => worth(b) - worth(a));
    // three that really differ
    const out: Proposal[] = [];
    for (const p of found) {
      if (out.some((o) => p.stops.filter((x) => o.stops.includes(x)).length > 0.6 * Math.min(p.stops.length, o.stops.length))) continue;
      out.push(p);
      if (out.length === 3) break;
    }
    for (let i = 0; i < out.length; i++) {
      // see whether going a little further pays, as long as money is left to breathe
      for (const end of [0, 1]) {
        const p = out[i];
        const P = p.stops.map((x) => this.w.place(x));
        const from = end ? P[P.length - 1] : P[0];
        const [id] = this.beyond(from, P, 70, 1);
        if (!id) continue;
        await pause();
        const more = between(this.w, [from.id, id], null).slice(1).filter((x) => !p.stops.includes(x));
        const q = test(end ? [...p.stops, ...more] : [...more.reverse(), ...p.stops]);
        if (q && worth(q) > worth(p) * 1.1 && (s.rich || q.cost < s.cash * 0.5)) out[i] = q;
      }
    }
    return out.sort((a, b) => worth(b) - worth(a));
  }
}
