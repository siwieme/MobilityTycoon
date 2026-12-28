import { haversineKm } from '../core/geo';
import { DAY, START_YEAR, dayOf, news } from '../core/state';
import type { Itin, LineRt } from './network';
import { AIR, SCHOOL } from './season-data';
import { estimate } from './actions';
import type { DemandKind } from './schedule';
import type { Sim } from './sim';
import type { Place, World } from './world';

/**
 * How busy travel is over the year. Everything is relative to an average day, so a whole year brings as many
 * people as before: fewer pupils and commuters during school holidays, more people to the coast in summer and
 * to the mountains in winter, and flights that follow the real months of each airport.
 */

// ------------------------------------------------------------------ school holidays

const EPOCH = Date.UTC(START_YEAR, 0, 1);
const dateOf = (day: number) => new Date(EPOCH + day * 86_400_000);
const dayAt = (y: number, m: number, d: number) => Math.round((Date.UTC(y, m, d) - EPOCH) / 86_400_000);
/** Last year with published dates; later years follow it. */
const KNOWN = 2027;

function easter(y: number): number {
  const [a, b, c] = [y % 19, Math.floor(y / 100), y % 100];
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const k = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * k) / 451);
  const n = h + k - 7 * m + 114;
  return dayAt(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}
/** The day in the last known year that this later day resembles: spring moves with Easter, the rest keeps its weekday. */
function twin(day: number): number {
  const t = dateOf(day);
  const y = t.getUTCFullYear();
  if (y <= KNOWN) return day;
  if (day >= dayAt(y, 1, 1) && day <= dayAt(y, 5, 10)) return easter(KNOWN) + day - easter(y);
  // schools are closed between Christmas and New Year whatever the weekday
  if (t.getUTCMonth() === 11 && t.getUTCDate() >= 24) return dayAt(KNOWN, 11, 30);
  const x = dayAt(KNOWN, t.getUTCMonth(), t.getUTCDate());
  return Math.min(dayAt(KNOWN, 11, 31), x + ((((day - x) % 7) + 10) % 7) - 3);
}
const SHARE = new Map<string, Float32Array>();
const MEAN = new Map<string, number>();
for (const [cc, packed] of Object.entries(SCHOOL)) {
  const out: number[] = [];
  for (const [, c, n] of packed.matchAll(/([a-j])(\d+)/g)) for (let i = 0; i < Number(n); i++) out.push((c.charCodeAt(0) - 97) / 9);
  SHARE.set(cc, Float32Array.from(out));
  MEAN.set(cc, out.reduce((a, b) => a + b, 0) / out.length);
}
/** Part of a country's pupils who are on holiday, 0..1. */
export function onHoliday(cc: string, day: number): number {
  return SHARE.get(cc)?.[Math.max(0, twin(day))] ?? 0;
}

export type HolidayName = 'christmas' | 'winter' | 'easter' | 'spring' | 'summer' | 'autumn';
export interface Holiday {
  cc: string;
  name: HolidayName;
  /** first and last day */
  from: number;
  to: number;
  /** the regions of the country take turns */
  spread: boolean;
}
/** The school holidays of a country that are going on, or the next ones. */
export function nextHoliday(cc: string, day: number): Holiday | null {
  const on = (d: number) => onHoliday(cc, d) > 0.24;
  if (!SHARE.has(cc)) return null;
  let from = day;
  // a day off here and there is no holiday
  const real = (d: number) => on(d) && [1, 2, 3, 4].every((i) => on(d + i) || on(d - i));
  while (from < day + 370 && !real(from)) from++;
  if (from >= day + 370) return null;
  if (from === day) while (from > 0 && on(from - 1)) from--;
  let to = Math.max(from, day);
  while (on(to + 1)) to++;
  const mid = dateOf(Math.round((from + to) / 2));
  const m = mid.getUTCMonth();
  let sum = 0;
  for (let d = from; d <= to; d++) sum += onHoliday(cc, d);
  const near = Math.abs(Math.round((from + to) / 2) - easter(mid.getUTCFullYear())) <= 16;
  const name: HolidayName = m === 11 || (m === 0 && mid.getUTCDate() < 15) ? 'christmas' : near ? 'easter' : m < 3 ? 'winter' : m < 5 ? 'spring' : m < 9 && to - from > 15 ? 'summer' : m < 7 ? 'spring' : 'autumn';
  return { cc, name, from, to, spread: sum / (to - from + 1) < 0.7 };
}

// ------------------------------------------------------------------ holiday places

type Resort = 'beach' | 'ski';
/** Name, place, radius in km, and which part of the travellers is there for leisure. */
const RESORTS: Record<Resort, [string, number, number, number, number][]> = {
  beach: [
    ['Oostende', 51.23, 2.92, 7, 0.6], ['Blankenberge', 51.31, 3.13, 6, 0.85], ['Knokke', 51.34, 3.29, 6, 0.8], ['De Panne', 51.1, 2.62, 9, 0.8],
    ['Zandvoort', 52.37, 4.53, 4, 0.9], ['Scheveningen', 52.11, 4.28, 3, 0.7], ['Vlissingen', 51.48, 3.55, 10, 0.5], ['Den Helder', 52.95, 4.76, 9, 0.45],
    ['Sylt', 54.9, 8.31, 14, 0.8], ['Norddeich', 53.62, 7.16, 6, 0.8], ['Warnemünde', 54.17, 12.09, 5, 0.7], ['Rügen', 54.42, 13.55, 18, 0.8], ['Travemünde', 53.96, 10.87, 5, 0.75], ['Cuxhaven', 53.86, 8.7, 7, 0.55],
    ['Nice', 43.7, 7.26, 10, 0.3], ['Cannes', 43.56, 7.05, 10, 0.45], ['Saint-Raphaël', 43.42, 6.77, 10, 0.6], ['Biarritz', 43.46, -1.54, 8, 0.6], ['Arcachon', 44.66, -1.17, 8, 0.7], ['La Baule', 47.29, -2.39, 9, 0.75],
    ['Royan', 45.63, -1.02, 8, 0.7], ["Les Sables-d'Olonne", 46.5, -1.78, 9, 0.75], ['Saint-Malo', 48.65, -2.0, 7, 0.55], ['Deauville', 49.36, 0.08, 7, 0.75], ['Le Touquet', 50.51, 1.6, 9, 0.6], ['La Rochelle', 46.15, -1.15, 6, 0.4],
    ['Barcelona', 41.38, 2.19, 5, 0.12], ['Sitges', 41.24, 1.81, 6, 0.6], ['Salou', 41.08, 1.13, 7, 0.75], ['València', 39.46, -0.34, 5, 0.12], ['Alicante', 38.35, -0.48, 8, 0.3], ['Benidorm', 38.54, -0.13, 8, 0.7],
    ['Málaga', 36.71, -4.43, 7, 0.25], ['Fuengirola', 36.56, -4.6, 10, 0.55], ['Cádiz', 36.53, -6.29, 6, 0.45], ['San Sebastián', 43.32, -1.98, 5, 0.35], ['Santander', 43.46, -3.8, 6, 0.35], ['Gijón', 43.54, -5.66, 6, 0.3], ['Palma', 39.57, 2.65, 12, 0.35],
    ['Lagos', 37.1, -8.67, 9, 0.7], ['Albufeira', 37.09, -8.25, 9, 0.8], ['Faro', 37.02, -7.94, 7, 0.4], ['Cascais', 38.7, -9.42, 6, 0.35], ['Figueira da Foz', 40.15, -8.86, 7, 0.55],
    ['Brighton', 50.83, -0.14, 5, 0.35], ['Bournemouth', 50.73, -1.86, 7, 0.45], ['Blackpool', 53.81, -3.05, 6, 0.65], ['Margate', 51.38, 1.39, 6, 0.55], ['Southend', 51.54, 0.71, 4, 0.35], ['Newquay', 50.41, -5.08, 7, 0.85],
    ['Penzance', 50.12, -5.53, 9, 0.6], ['Torquay', 50.46, -3.54, 7, 0.6], ['Scarborough', 54.28, -0.4, 6, 0.65], ['Skegness', 53.14, 0.34, 6, 0.75], ['Weymouth', 50.61, -2.45, 6, 0.6], ['Llandudno', 53.32, -3.83, 6, 0.65], ['Great Yarmouth', 52.61, 1.73, 5, 0.6],
  ],
  ski: [
    ['Innsbruck', 47.265, 11.4, 8, 0.25], ['St. Anton', 47.13, 10.27, 8, 0.85], ['Kitzbühel', 47.45, 12.39, 8, 0.75], ['Zell am See', 47.33, 12.8, 9, 0.7], ['Bad Gastein', 47.13, 13.13, 10, 0.75], ['Schladming', 47.39, 13.69, 9, 0.75],
    ['Garmisch-Partenkirchen', 47.49, 11.1, 8, 0.6], ['Oberstdorf', 47.41, 10.28, 7, 0.75], ['Chamonix', 45.92, 6.87, 10, 0.85], ['Bourg-Saint-Maurice', 45.62, 6.77, 10, 0.9], ['Moûtiers', 45.49, 6.53, 9, 0.85], ['Modane', 45.19, 6.66, 9, 0.7], ['Briançon', 44.89, 6.63, 10, 0.75],
    ['Davos', 46.8, 9.84, 10, 0.75], ['St. Moritz', 46.5, 9.84, 10, 0.8], ['Zermatt', 46.02, 7.75, 8, 0.9], ['Visp', 46.29, 7.88, 6, 0.4], ['Interlaken', 46.68, 7.87, 9, 0.6], ['Engelberg', 46.82, 8.4, 6, 0.85],
    ['Aviemore', 57.19, -3.83, 9, 0.7], ['Jaca', 42.57, -0.55, 12, 0.7], ['Puigcerdà', 42.43, 1.93, 10, 0.7],
  ],
};
/** Visitors per month; the mountains have a second, smaller season in summer. */
const VISITS: Record<Resort | 'air', number[]> = {
  beach: [0.5, 0.55, 0.7, 1, 1.15, 1.35, 1.9, 1.9, 1.15, 0.8, 0.5, 0.5],
  ski: [1.6, 2, 1.55, 0.75, 0.45, 0.65, 1, 1.1, 0.8, 0.65, 0.45, 1.1],
  // airports without published months
  air: [0.78, 0.84, 0.9, 1, 1.05, 1.1, 1.16, 1.16, 1.08, 1.04, 0.92, 0.95],
};
for (const l of Object.values(VISITS)) {
  const avg = l.reduce((a, b) => a + b, 0) / 12;
  l.forEach((x, i) => (l[i] = x / avg));
}
const AIR_INDEX = new Map(Object.entries(AIR).map(([k, v]) => [k, v.map((x) => x / 100)]));

/** Value of a monthly curve on a day, gliding from the middle of one month to the next. */
function month(curve: number[], day: number): number {
  const t = dateOf(day);
  const m = t.getUTCMonth();
  const long = new Date(Date.UTC(t.getUTCFullYear(), m + 1, 0)).getUTCDate();
  const x = m + (t.getUTCDate() - 0.5) / long - 0.5;
  const i = Math.floor(x);
  const [a, b] = [curve[(i + 12) % 12], curve[(i + 13) % 12]];
  return a + (b - a) * (x - i);
}

// ------------------------------------------------------------------ demand

/** What decides the season of a journey. Many journeys share the same one. */
interface Profile {
  kind: DemandKind;
  cc: [string, string];
  resort: Resort | null;
  /** share of leisure travellers, 0..1 */
  w: number;
  air: number[] | null;
  days: Map<number, number>;
}
type Mix = Map<LineRt, Map<Profile, number>>;
/** Fewer trips when every pupil is on holiday: they stay home, and many parents too. */
const QUIET: Record<DemandKind, number> = { local: 0.24, rail: 0.17, air: -0.1 };
/** Extra visitors at the coast and in the mountains while pupils are free. */
const RUSH = 0.35;

function factor(p: Profile, day: number): number {
  let f = p.days.get(day);
  if (f !== undefined) return f;
  const off = p.cc.reduce((a, cc) => a + onHoliday(cc, day) - (MEAN.get(cc) ?? 0), 0) / 2;
  const usual = 1 - QUIET[p.kind] * off;
  if (p.air) f = p.kind === 'air' ? month(p.air, day) * usual : 1 + (month(p.air, day) - 1) * 0.7;
  else f = usual * (1 - p.w) + (p.resort ? month(VISITS[p.resort], day) * (1 + RUSH * off) * p.w : 0);
  if (p.days.size > 800) p.days.clear();
  p.days.set(day, f);
  return f;
}

/** Seasons for one map; remembers what it worked out about every place. */
export class Seasons {
  private resorts = new Map<string, { kind: Resort; w: number } | null>();
  private profiles = new Map<string, Profile>();
  private of = new WeakMap<Itin, Profile>();
  constructor(private w: World) {}

  private resort(p: Place): { kind: Resort; w: number } | null {
    const k = `${p.lat},${p.lon}`;
    let r = this.resorts.get(k);
    if (r === undefined) {
      r = null;
      for (const kind of ['beach', 'ski'] as const)
        for (const [, lat, lon, km, w] of RESORTS[kind]) if (w > (r?.w ?? 0) && Math.abs(p.lat - lat) < 0.2 && haversineKm(p.lat, p.lon, lat, lon) <= km) r = { kind, w };
      this.resorts.set(k, r);
    }
    return r;
  }
  /** The more seasonal of two airports decides: a flight to an island follows the island. */
  private air(a?: Place, b?: Place): number[] | null {
    let best: number[] | null = null;
    let range = -1;
    for (const p of [a, b]) {
      if (!p?.airport) continue;
      const c = AIR_INDEX.get(p.airport.id) ?? VISITS.air;
      const r = Math.max(...c) - Math.min(...c);
      if (r > range) [best, range] = [c, r];
    }
    return best;
  }
  private profile(it: Itin): Profile {
    let p = this.of.get(it);
    if (p) return p;
    const [o, d] = [this.w.place(it.o), this.w.place(it.d)];
    let air = this.air(o, d);
    if (it.kind === 'air') {
      const fly = it.legs.find((l) => l.l.mode === 'plane');
      if (fly) air = this.air(this.w.places.get(fly.l.line.stops[fly.from]), this.w.places.get(fly.l.line.stops[fly.to]));
      air ??= VISITS.air;
    }
    const [x, y] = [this.resort(o), this.resort(d)];
    const r = (x?.w ?? 0) >= (y?.w ?? 0) ? x : y;
    // inside a resort many trips are still those of the people who live there
    const w = (r?.w ?? 0) * (it.kind === 'local' ? 0.6 : 1);
    const cc = [o.cc, d.cc].sort() as [string, string];
    const key = `${it.kind}|${cc}|${r?.kind}${w}|${air?.join() ?? ''}`;
    p = this.profiles.get(key);
    if (!p) this.profiles.set(key, (p = { kind: it.kind, cc, resort: r?.kind ?? null, w, air, days: new Map() }));
    this.of.set(it, p);
    return p;
  }

  /** How many people make this journey on a day, 1 = average over the year. */
  at = (it: Itin, day: number) => factor(this.profile(it), day);

  /** Per line: its passengers on an average day by season profile. */
  mix(itins: Itin[]): Mix {
    const out: Mix = new Map();
    for (const it of itins) {
      const p = this.profile(it);
      for (const g of it.legs) {
        let by = out.get(g.l);
        if (!by) out.set(g.l, (by = new Map()));
        by.set(p, (by.get(p) ?? 0) + it.base);
      }
    }
    return out;
  }
  /** The same as `at` for a whole line, for each of the given days. */
  line(rt: LineRt, mix: Mix, days: number[]): number[] {
    const by = [...(mix.get(rt) ?? [])];
    const sum = by.reduce((a, [, n]) => a + n, 0);
    return days.map((d) => (sum > 0 ? by.reduce((a, [p, n]) => a + n * factor(p, d), 0) / sum : 1));
  }
  /** This month and the eleven others, as averages: index 0 is January. */
  year(rt: LineRt, mix: Mix, day: number): number[] {
    const t = dateOf(day);
    const days: number[] = [];
    // months that are over show the coming year
    for (let m = 0; m < 12; m++) for (const d of [2, 7, 12, 17, 22, 27]) days.push(dayAt(t.getUTCFullYear() + (m < t.getUTCMonth() ? 1 : 0), m, d));
    const v = this.line(rt, mix, days);
    return Array.from({ length: 12 }, (_, m) => v.slice(m * 6, m * 6 + 6).reduce((a, b) => a + b, 0) / 6);
  }
}

// ------------------------------------------------------------------ for the page

/** Countries where we run lines, or our home country before that. */
export function countries(sim: Sim): string[] {
  const { s, world } = sim;
  const out = new Set<string>();
  for (const l of s.lines) for (const id of l.stops) {
    const cc = world.places.get(id)?.cc;
    if (cc && SHARE.has(cc)) out.add(cc);
  }
  return out.size ? [...out] : [s.company.cc];
}

/** The season of one line: today, every month, and how full it gets in the busiest month. */
export function lineSeason(sim: Sim, id: string) {
  const rt = sim.net.rts.get(id);
  const mix = sim.world.seasons.mix(sim.net.itins);
  if (!rt || !mix.has(rt)) return null;
  const day = dayOf(sim.s.min);
  const year = sim.world.seasons.year(rt, mix, day);
  const [now] = sim.world.seasons.line(rt, mix, [day]);
  return { now, year, peak: estimate(sim, sim.net, rt, false, rt, Math.max(...year)).peak };
}

export function calendar(sim: Sim) {
  const day = dayOf(sim.s.min);
  const holidays = countries(sim).flatMap((cc) => nextHoliday(cc, day) ?? []).sort((a, b) => a.from - b.from);
  const mix = sim.world.seasons.mix(sim.net.itins);
  const lines = [...sim.net.rts.values()].flatMap((rt) => (rt.ok && !rt.line.paused && mix.has(rt) ? [{ id: rt.line.id, year: sim.world.seasons.year(rt, mix, day) }] : []));
  return { holidays, lines };
}

/** All our lines together today, 1 = average day. */
export function today(sim: Sim, day: number): number {
  let [a, b] = [0, 0];
  for (const it of sim.net.itins) {
    a += it.base * sim.world.seasons.at(it, day);
    b += it.base;
  }
  return b > 0 ? a / b : 1;
}

/** Midnight: say a few days ahead that school holidays begin. */
export function announce(sim: Sim) {
  if (!sim.s.lines.length) return;
  const day = dayOf(sim.s.min);
  for (const cc of countries(sim)) {
    const h = nextHoliday(cc, day);
    if (h && h.from === day + 4) news(sim.s, 'news.holiday', 'info', { holiday: h.name, cc, day: h.from * DAY });
  }
}
