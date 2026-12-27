import { haversineKm } from '../core/geo';
import type { CityStop, RailNode } from '../core/types';
import type { Place, World } from './world';

/** Value of time in euro per minute: turns fares into minutes. */
export const VOT = 0.25;

/**
 * Rail journeys have two parts, fitted on known flows (Brussels–Paris, London–Paris, Madrid–Barcelona, Lisbon–Porto…):
 * daily trips fall off steeply with distance and start from the counted passengers; long trips follow how many
 * people live around both ends.
 */
const nearDecay = (km: number) => 1 / (1 + (km / 38) ** 3);
const farDecay = (km: number) => Math.exp(-km / 300) / (1 + (150 / Math.max(km, 1)) ** 4);
const FAR = 0.012;
/** crossing a border: rare for daily trips, and mostly between big cities for long ones */
const BORDER_NEAR = 0.05;
const BORDER_FAR = 0.12;
const METRO = 5000;
/** how much people use long-distance trains, by country */
const USE: Record<string, number> = { GB: 0.43, CH: 1.88, AT: 1.46, PT: 0.75, DE: 0.84, FR: 1.08, ES: 1.16 };
/** long trips can only be part of what was counted at a station */
const FAR_MAX: Record<string, number> = { BE: 0.18, NL: 0.18, LU: 0.18 };
/** people who would take a train if it were better, on top of today's passengers */
const LATENT = 1.5;

interface Station {
  hub: number;
  metro: number;
  /** pull of all other stations for daily trips */
  z: number;
  /** long trips a day, and the scale that keeps them below the count */
  far: number;
  k: number;
}

/** Where people want to travel, before asking which operator or vehicle they choose. */
export class Demand {
  private st = new Map<string, Station>();
  private metros = new Map<string, number>();
  private za = new Map<string, number>();
  private airK = 0;

  constructor(private w: World) {}

  private pull = (n: RailNode) => Math.max(n.pax, 20) ** 1.15;
  private hub = (n: RailNode) => (n.hub ?? n.pax / 30) * (USE[n.cc] ?? 1);
  private metro(n: RailNode): number {
    let m = this.metros.get(n.id);
    if (m === undefined) {
      m = 0;
      for (const { item } of this.w.nodeGrid.near(n.lat, n.lon, 15)) m += this.hub(item);
      this.metros.set(n.id, m);
    }
    return m;
  }
  private farRaw(a: RailNode, b: RailNode, km: number): number {
    let x = FAR * this.hub(a) * this.hub(b) * farDecay(km);
    if (a.cc !== b.cc) {
      const m = this.metro(a) * this.metro(b);
      x *= (BORDER_FAR * m) / (m + METRO * METRO);
    }
    return x;
  }
  private station(n: RailNode): Station {
    let s = this.st.get(n.id);
    if (!s) {
      let z = 0;
      let far = 0;
      for (const o of this.w.data.rail.nodes) {
        if (o.id === n.id) continue;
        const km = haversineKm(n.lat, n.lon, o.lat, o.lon);
        if (km < 600) z += this.pull(o) * nearDecay(km) * (o.cc === n.cc ? 1 : BORDER_NEAR);
        if (km > 40 && km < 2200) far += this.farRaw(n, o, km);
      }
      const k = far > 0 ? Math.min(1, ((FAR_MAX[n.cc] ?? 0.4) * n.pax) / far) : 1;
      s = { hub: this.hub(n), metro: this.metro(n), z, far, k };
      this.st.set(n.id, s);
    }
    return s;
  }

  /** Weekday rail journeys from station a to station b, all operators, one direction. */
  railToday(a: Place, b: Place): number {
    if (!a.node || !b.node || a === b) return 0;
    const [m, n] = [a.node, b.node];
    const km = haversineKm(a.lat, a.lon, b.lat, b.lon);
    const s = this.station(m);
    // people go home again: both directions carry the same number
    const o = this.station(n);
    const day = (x: Station, p: RailNode, q: RailNode) => (x.z ? ((p.pax - x.far * x.k) * this.pull(q)) / x.z : 0);
    const near = km < 600 ? ((day(s, m, n) + day(o, n, m)) / 2) * nearDecay(km) * (m.cc === n.cc ? 1 : BORDER_NEAR) : 0;
    const far = km > 40 && km < 2200 ? this.farRaw(m, n, km) : 0;
    return near + far * Math.sqrt(s.k * o.k);
  }
  rail(a: Place, b: Place): number {
    return this.railToday(a, b) * LATENT;
  }

  /** Average rail trip length from a station, for calibration. */
  meanRailKm(id: string): number {
    const a = this.w.place(id);
    let s = 0;
    for (const n of this.w.data.rail.nodes) if (n.id !== id) s += this.railToday(a, this.w.place(n.id)) * haversineKm(a.lat, a.lon, n.lat, n.lon);
    return s / a.node!.pax;
  }

  /** Daily air passengers between two airports, one direction. */
  air(a: Place, b: Place): number {
    if (!a.airport || !b.airport || a === b) return 0;
    const real = this.w.airPair(a.id, b.id);
    if (real) return real / 730;
    const km = haversineKm(a.lat, a.lon, b.lat, b.lon);
    if (km < 150) return 0;
    if (!this.airK) this.airK = this.calibrateAir();
    // both ends report to Eurostat but the route is missing: nobody flies it today, only latent demand remains
    const eu = (p: Place) => p.airport!.core && p.cc !== 'GB';
    const known = eu(a) || eu(b);
    return (this.airK * this.airGravity(a, b, km) * (known ? 0.12 : 1)) / 730;
  }
  private airGravity(a: Place, b: Place, km: number): number {
    const f = km < 500 ? km / 500 : km < 2500 ? 1 : 2500 / km;
    return (a.airport!.paxM * b.airport!.paxM) ** 0.75 * f * (a.cc === b.cc ? 1.6 : 1);
  }
  /** Scale the gravity estimate so that it matches the known routes on average. */
  private calibrateAir(): number {
    let real = 0;
    let est = 0;
    for (const [x, y, n] of this.w.data.airpairs) {
      const a = this.w.places.get(x);
      const b = this.w.places.get(y);
      if (!a?.airport || !b?.airport) continue;
      real += n;
      est += this.airGravity(a, b, haversineKm(a.lat, a.lon, b.lat, b.lon));
    }
    return est > 0 ? real / est : 1;
  }

  /** Share of an airport's passengers coming from around a given station (within about 200 km). */
  airportFrom(st: Place, ap: Place): number {
    const f = (km: number) => (km > 200 ? 0 : 1 / (1 + (km / 45) ** 2));
    let z = this.za.get(ap.id);
    if (z === undefined) {
      z = 0;
      for (const { item, km } of this.w.nodeGrid.near(ap.lat, ap.lon, 200)) z += item.pax * f(km);
      this.za.set(ap.id, z);
    }
    return z ? (st.node!.pax * f(haversineKm(st.lat, st.lon, ap.lat, ap.lon))) / z : 0;
  }

  // ---------------------------------------------------------------- inside the city

  static trips = (s: CityStop) => s.pop * 0.62 + s.jobs * 0.5;
  static attr = (s: CityStop) => s.pop * 0.35 + s.jobs * 0.65;
  static decay = (km: number) => Math.exp(-km / 3.2);

  /** Daily trips from stop a to stop b on foot, by bike, car or public transport. `served` is the total pull of all served stops as seen from a. */
  local(a: CityStop, b: CityStop, km: number, served: number, k: (s: CityStop) => number): number {
    const radius = Math.sqrt(a.cityPop / 3500 / Math.PI);
    const whole = a.cityPop * (0.35 + 0.65 * 0.5) * Demand.decay(radius * 0.65);
    // big cities already have a dense network of metros and other lines
    const open = Math.min(3, Math.max(0.9, 2.6 * (a.cityPop / 100_000) ** -0.25));
    return (open * Demand.trips(a) * k(a) * Demand.attr(b) * k(b) * Demand.decay(km)) / Math.max(whole, served, 1);
  }
}

// -------------------------------------------------------------------- what people compare a journey with

/** Generalised minutes of the best alternative (car, bike, other operators) for a trip of `km` as the crow flies. */
export function altCost(kind: 'local' | 'rail' | 'air', km: number): number {
  if (kind === 'local') return Math.min(km * 14, 9 + km * 3.3 + 5);
  if (kind === 'rail') {
    const road = km * 1.25;
    return 12 + (road / (50 + 55 * Math.min(1, road / 90))) * 60 + (road * 0.15) / VOT;
  }
  // another airline, or the train/car on short distances
  return Math.min(altCost('rail', km), 185 + (km / 800) * 60 + (45 + 0.085 * km) / VOT);
}

const TOP = { local: 0.55, rail: 0.8, air: 0.66 };
export function choose(kind: 'local' | 'rail' | 'air', cost: number, alt: number): number {
  const theta = kind === 'local' ? 7 : 9 + 0.09 * alt;
  return TOP[kind] / (1 + Math.exp((cost - alt) / theta));
}
