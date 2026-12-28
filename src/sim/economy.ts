import { DAY, dayOf, emptyDay, news } from '../core/state';
import { clamp } from '../core/util';
import type { Depot, DepotKind, GameState, Vehicle, VehicleType } from '../core/types';
import { depotKind } from '../core/types';
import { closeAds, habits } from './popular';
import type { Sim } from './sim';
import type { Place, World } from './world';

export const DEPOT_COST: Record<DepotKind, number> = { rail: 1_500_000, tram: 900_000, road: 250_000, air: 2_500_000 };
/** Vehicles that fit in all depots of one kind, by level. */
export const DEPOT_ROOM: Record<DepotKind, number[]> = { rail: [0, 8, 20, 45], tram: [0, 12, 30, 60], road: [0, 20, 50, 120], air: [0, 5, 14, 35] };
export const depotUpgrade = (k: DepotKind, level: number) => DEPOT_COST[k] * (level === 1 ? 2 : 4);
const DEPOT_DAY: Record<DepotKind, number> = { rail: 900, tram: 500, road: 180, air: 1600 };

export const LICENCE: Record<string, number> = { BE: 1.2e6, NL: 1.8e6, LU: 0.6e6, DE: 5e6, FR: 4.5e6, ES: 3.5e6, PT: 1.2e6, AT: 1.6e6, CH: 2e6, GB: 4.5e6, XX: 2.5e6 };
export const LICENCE_REP: Record<string, number> = { DE: 52, FR: 52, GB: 52, XX: 50 };

export function stationCost(p: Place, level: number): number {
  const pax = p.airport ? p.airport.paxM * 1500 : p.node!.pax;
  return Math.round((25_000 + pax * 9) * [0, 1, 4, 10][level]);
}
export const gateCost = (p: Place) => Math.round(180_000 + p.airport!.paxM * 14_000);
/** Aircraft movements one gate can handle per day. */
export const GATE_TURNS = 9;
export const concessionCost = (pop: number) => Math.round(clamp(pop * 0.35, 8_000, 900_000));

export function resale(t: VehicleType, v: Vehicle, now: number): number {
  const years = (now - v.boughtMin) / DAY / 365;
  return v.lease ? 0 : Math.round(t.price * Math.max(0.15, 0.88 - years * 0.07));
}
/** A lease costs a small deposit and a daily fee; it is dearer in the long run. */
export const leaseDay = (t: VehicleType) => t.price * 0.00042;
export const leaseDeposit = (t: VehicleType) => t.price * 0.03;

export function room(s: GameState, k: DepotKind): number {
  return s.depots.filter((d: Depot) => d.kind === k).reduce((a, d) => a + DEPOT_ROOM[k][d.level], 0);
}
export function parked(s: GameState, w: World, k: DepotKind): number {
  return s.vehicles.filter((v) => depotKind(w.type(v.type).kind) === k).length;
}

export function companyValue(s: GameState, w: World): number {
  return s.cash - s.loan + s.vehicles.reduce((a, v) => a + resale(w.type(v.type), v, s.min), 0);
}
export function creditLimit(s: GameState, w: World): number {
  const fleet = s.vehicles.reduce((a, v) => a + resale(w.type(v.type), v, s.min), 0);
  return Math.round((s.diff.cash * 0.8 + fleet * 0.6) * (0.5 + s.rep / 100));
}

export function shopIncome(s: GameState, w: World): number {
  let x = 0;
  for (const [id, lv] of Object.entries(s.presence)) {
    if (lv < 2) continue;
    const p = w.places.get(id);
    if (!p) continue;
    const pax = p.airport ? (p.airport.paxM * 1e6) / 730 : p.node!.pax;
    x += pax * (lv >= 3 ? 0.11 : 0.05);
  }
  return x;
}

/** Midnight: fixed costs, income from shops, and slow changes in habits and reputation. */
export function endOfDay(sim: Sim) {
  const s = sim.s;
  const w = sim.world;
  const c = s.diff.cost;
  let up = 0;
  const perLine = new Map<string, number>();
  for (const v of s.vehicles) {
    const t = w.type(v.type);
    const age = (s.min - v.boughtMin) / DAY / 365;
    const x = t.maint * c * (1 + age * 0.03) + (v.lease ? leaseDay(t) : 0);
    up += x;
    if (v.line) perLine.set(v.line, (perLine.get(v.line) ?? 0) + x);
  }
  for (const d of s.depots) up += DEPOT_DAY[d.kind] * d.level * c;
  for (const [id, lv] of Object.entries(s.presence)) {
    const p = w.places.get(id);
    if (p) up += (30 + stationCost(p, 1) * 0.0004 * lv) * c;
  }
  for (const [id, n] of Object.entries(s.gates)) if (w.places.has(id)) up += gateCost(w.place(id)) * 0.0007 * n * c;
  up += (s.loan * s.diff.loanRate) / 365;
  const shops = shopIncome(s, w);
  s.cash += shops - up;
  const d = s.today;
  d.upkeep += up;
  d.shops += shops;
  d.cash = s.cash;
  d.day = dayOf(s.min) - 1;
  s.ledger.push(d);
  if (s.ledger.length > 400) s.ledger.shift();

  // lines: habits, punctuality, crowding
  let quality = 0;
  let weight = 0;
  for (const l of s.lines) {
    const t = l.today;
    t.cost += perLine.get(l.id) ?? 0;
    if (t.trips) {
      l.punct = l.punct * 0.8 + (1 - t.late / t.trips) * 0.2;
    }
    const load = sim.takeLoad(l);
    if (load !== null) l.crowd = l.crowd * 0.75 + load * 0.25;
    const left = t.left / Math.max(1, t.pax + t.left);
    const q = 30 + 50 * l.punct + 25 * (1 - Math.min(1, left * 3)) - Math.max(0, l.crowd - 0.85) * 40 + ((sim.net.rts.get(l.id)?.comfort ?? 3) - 3) * 4;
    quality += q * t.pax;
    weight += t.pax;
    l.hist.push(t);
    if (t.trips) habits(l, sim.net.rts.get(l.id)?.comfort ?? 3, s.min);
    t.known = l.fame;
    t.regs = l.regulars;
    if (l.hist.length > 60) l.hist.shift();
    l.today = emptyDay();
  }
  closeAds(sim);
  if (weight > 0) s.rep = clamp(s.rep + clamp(quality / weight - s.rep, -40, 40) * 0.02, 0, 100);
  if (s.cash < 0 && !s.rich) {
    s.rep = clamp(s.rep - 0.5, 0, 100);
    if (dayOf(s.min) % 7 === 0) news(s, 'news.debt', 'bad');
  }
  // places that are served well slowly grow beyond today's figures
  if (dayOf(s.min) % 7 === 0)
    for (const rt of sim.net.rts.values()) {
      if (!rt.ok || !rt.have) continue;
      const good = (rt.line.punct - 0.6) * 0.006 * (s.rep / 60);
      for (const id of rt.line.stops) s.growth[id] = clamp((s.growth[id] ?? 1) + good, 0.85, 1.7);
    }
}
