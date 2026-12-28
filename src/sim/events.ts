import { haversineKm } from '../core/geo';
import { DAY, START_YEAR, dayOf, news, nextId } from '../core/state';
import type { EventKind, TravelEvent } from '../core/types';
import { Rng, clamp } from '../core/util';
import type { Itin } from './network';
import type { Sim } from './sim';
import type { CityRec } from './world';

/** Yearly events around their usual dates: [key, city, country, lat, lon, month, day, days, travellers, radius in km]. */
export const CALENDAR: [string, string, string, number, number, number, number, number, number, number][] = [
  ['aalst', 'Aalst', 'BE', 50.938, 4.04, 2, 15, 3, 2.4, 6],
  ['werchter', 'Leuven', 'BE', 50.93, 4.7, 7, 2, 4, 2, 11],
  ['tomorrowland', 'Boom', 'BE', 51.091, 4.381, 7, 17, 3, 1.7, 16],
  ['gentsefeesten', 'Gent', 'BE', 51.054, 3.725, 7, 17, 10, 1.9, 7],
  ['coast', 'Oostende', 'BE', 51.23, 2.92, 7, 25, 21, 1.2, 14],
  ['spa', 'Spa', 'BE', 50.45, 5.95, 8, 28, 3, 2, 22],
  ['bruges', 'Brugge', 'BE', 51.209, 3.224, 11, 27, 35, 1.35, 6],
  ['brussels', 'Brussel', 'BE', 50.848, 4.352, 11, 27, 35, 1.2, 7],
  ['tulips', 'Leiden', 'NL', 52.2, 4.5, 4, 3, 30, 1.45, 14],
  ['kingsday', 'Amsterdam', 'NL', 52.373, 4.892, 4, 27, 1, 2, 9],
  ['nijmegen', 'Nijmegen', 'NL', 51.842, 5.853, 7, 18, 7, 2, 7],
  ['zandvoort', 'Zandvoort', 'NL', 52.371, 4.533, 8, 21, 3, 2.4, 10],
  ['glow', 'Eindhoven', 'NL', 51.44, 5.478, 11, 7, 8, 1.6, 7],
  ['cologne', 'Köln', 'DE', 50.94, 6.958, 2, 12, 6, 1.8, 9],
  ['leipzig', 'Leipzig', 'DE', 51.34, 12.375, 3, 19, 4, 1.6, 9],
  ['hamburg', 'Hamburg', 'DE', 53.553, 10.0, 5, 8, 3, 1.7, 10],
  ['oktoberfest', 'München', 'DE', 48.137, 11.56, 9, 19, 16, 1.6, 11],
  ['frankfurt', 'Frankfurt am Main', 'DE', 50.107, 8.663, 10, 7, 5, 1.6, 10],
  ['dresden', 'Dresden', 'DE', 51.05, 13.738, 11, 25, 30, 1.45, 8],
  ['cannes', 'Cannes', 'FR', 43.554, 7.02, 5, 12, 12, 1.6, 12],
  ['lemans', 'Le Mans', 'FR', 47.995, 0.192, 6, 13, 2, 2.4, 10],
  ['avignon', 'Avignon', 'FR', 43.945, 4.805, 7, 4, 22, 1.6, 9],
  ['lille', 'Lille', 'FR', 50.637, 3.071, 9, 5, 2, 2.2, 8],
  ['strasbourg', 'Strasbourg', 'FR', 48.585, 7.735, 11, 25, 30, 1.6, 8],
  ['lyon', 'Lyon', 'FR', 45.76, 4.86, 12, 5, 4, 2, 9],
  ['valencia', 'València', 'ES', 39.466, -0.377, 3, 15, 5, 2, 9],
  ['sevilla', 'Sevilla', 'ES', 37.39, -5.975, 4, 21, 6, 2, 9],
  ['madrid', 'Madrid', 'ES', 40.41, -3.69, 5, 8, 10, 1.25, 11],
  ['pamplona', 'Pamplona', 'ES', 42.822, -1.65, 7, 6, 9, 2.2, 8],
  ['barcelona', 'Barcelona', 'ES', 41.38, 2.17, 9, 23, 4, 1.4, 10],
  ['zaragoza', 'Zaragoza', 'ES', 41.65, -0.9, 10, 10, 9, 1.8, 9],
  ['lisbon', 'Lisboa', 'PT', 38.714, -9.139, 6, 12, 2, 1.8, 9],
  ['porto', 'Porto', 'PT', 41.15, -8.61, 6, 23, 2, 2, 9],
  ['vienna', 'Wien', 'AT', 48.21, 16.37, 6, 26, 3, 1.6, 10],
  ['salzburg', 'Salzburg', 'AT', 47.8, 13.045, 7, 17, 45, 1.4, 8],
  ['graz', 'Graz', 'AT', 47.07, 15.44, 9, 18, 3, 1.7, 8],
  ['basel', 'Basel', 'CH', 47.558, 7.588, 2, 23, 3, 2, 8],
  ['montreux', 'Montreux', 'CH', 46.43, 6.91, 7, 3, 16, 1.8, 10],
  ['zurich', 'Zürich', 'CH', 47.367, 8.54, 8, 8, 1, 2.2, 9],
  ['liverpool', 'Liverpool', 'GB', 53.408, -2.978, 4, 9, 3, 1.7, 10],
  ['wimbledon', 'London', 'GB', 51.434, -0.214, 6, 29, 14, 1.3, 12],
  ['edinburgh', 'Edinburgh', 'GB', 55.95, -3.19, 8, 7, 25, 1.6, 9],
  ['leeds', 'Leeds', 'GB', 53.83, -1.45, 8, 28, 3, 1.8, 12],
  ['nationalday', 'Luxembourg', 'LU', 49.611, 6.131, 6, 22, 2, 1.8, 7],
  ['schueberfouer', 'Luxembourg', 'LU', 49.62, 6.128, 8, 20, 20, 1.5, 7],
];

/** Smaller events that can happen in any city we serve: people needed, length in days, travellers, how often. */
const KINDS: { kind: EventKind; pop: number; days: [number, number]; mult: [number, number]; w: number }[] = [
  { kind: 'match', pop: 60_000, days: [1, 1], mult: [1.6, 2.1], w: 4 },
  { kind: 'concert', pop: 40_000, days: [1, 2], mult: [1.5, 2], w: 4 },
  { kind: 'fair', pop: 120_000, days: [3, 5], mult: [1.35, 1.6], w: 2 },
  { kind: 'festival', pop: 8_000, days: [2, 4], mult: [1.6, 2.2], w: 4 },
  { kind: 'sale', pop: 30_000, days: [3, 6], mult: [1.25, 1.45], w: 2 },
  { kind: 'fuel', pop: 0, days: [5, 9], mult: [1.15, 1.3], w: 1 },
];
/** Days between the announcement and the start. */
const NOTICE = 5;
/** A smaller event every so many days. */
const EVERY: Record<string, number> = { relaxed: 5, normal: 7, hard: 9, realistic: 9, custom: 7 };
export const EXTRA_ROOM = 1.5;

/** First day of a yearly event in the year around the given day. */
export function calendarDay(month: number, day: number, today: number): number {
  const year = new Date(Date.UTC(START_YEAR, 0, 1 + today)).getUTCFullYear();
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(START_YEAR, 0, 1)) / 86_400_000);
}

/** Festivals, matches and fairs that make more people travel for a few days. */
export class Events {
  private cache = new Map<string, TravelEvent[]>();
  constructor(private sim: Sim) {}

  private get list() {
    return this.sim.s.events;
  }
  on = (e: TravelEvent) => e.start <= this.sim.s.min && this.sim.s.min < e.end;
  private size = (e: TravelEvent) => 1 + (e.mult - 1) * (e.promo ? 1.5 : 1);

  /** Forget what was worked out before; needed when an event is added, changed or ends. */
  changed() {
    this.cache.clear();
    this.sim.net.volumes();
  }
  private at(id: string): TravelEvent[] {
    let l = this.cache.get(id);
    if (!l) {
      const p = this.sim.world.places.get(id);
      l = p ? this.list.filter((e) => e.city && haversineKm(p.lat, p.lon, e.lat, e.lon) <= e.radius) : [];
      this.cache.set(id, l);
    }
    return l;
  }

  /** How many more people make this journey now, and the event behind most of it. */
  boost = (it: Itin): [number, TravelEvent | null] => {
    if (!this.list.length) return [1, null];
    let x = 1;
    let ev: TravelEvent | null = null;
    for (const e of [...this.at(it.o), ...this.at(it.d)]) {
      if (!this.on(e)) continue;
      // inside the city most people are on their usual trips
      const y = 1 + (this.size(e) - 1) * (it.kind === 'local' ? 0.5 : 1);
      if (y > x) [x, ev] = [y, e];
    }
    for (const e of this.list)
      if (!e.city && it.kind !== 'air' && this.on(e)) {
        x *= this.size(e);
        ev ??= e;
      }
    return [x, ev];
  };

  /** Extra places on a line while hired vehicles help out at an event. */
  room(stops: string[]): number {
    if (!this.list.length) return 1;
    return this.list.some((e) => e.room && this.on(e) && (!e.city || stops.some((x) => this.at(x).includes(e)))) ? EXTRA_ROOM : 1;
  }

  /** What the event should bring on today's network. */
  info(id: string) {
    const e = this.list.find((x) => x.id === id);
    if (!e) return null;
    const { s, world, net } = this.sim;
    const days = Math.max(1, (e.end - Math.max(e.start, s.min)) / DAY);
    let pax = 0;
    let income = 0;
    const lines = new Set<string>();
    for (const it of net.itins) {
      if (e.city ? !this.at(it.o).includes(e) && !this.at(it.d).includes(e) : it.kind === 'air') continue;
      const n = it.base * it.season * (this.size(e) - 1) * (it.kind === 'local' && e.city ? 0.5 : 1) * days;
      pax += n;
      income += n * it.legs.reduce((a, l) => a + l.fare, 0);
      for (const l of it.legs) lines.add(l.l.line.id);
    }
    let near = Infinity;
    if (e.city) for (const l of s.lines) for (const x of l.stops) {
      const p = world.places.get(x);
      if (p) near = Math.min(near, haversineKm(p.lat, p.lon, e.lat, e.lon));
    }
    const round = (x: number) => Math.round(x / 500) * 500;
    return { pax, income, lines: [...lines], near: e.city ? near : 0, promo: round(Math.max(3000, income * 0.18)), room: round(Math.max(4000, income * 0.15)) };
  }

  /** Pay for advertising, or hire extra vehicles for the lines that go there. */
  support(id: string, what: 'promo' | 'room') {
    const e = this.list.find((x) => x.id === id);
    const i = this.info(id);
    if (!e || !i || e[what]) throw new Error('have');
    const s = this.sim.s;
    if (!s.rich && s.cash < i[what]) throw new Error('money');
    s.cash -= i[what];
    s.today.other += i[what];
    e[what] = true;
    this.changed();
  }

  /** Midnight: close what is over and announce what is coming. */
  daily() {
    const s = this.sim.s;
    for (const e of s.events.filter((x) => x.end <= s.min)) {
      s.events.splice(s.events.indexOf(e), 1);
      if (e.pax < 1) continue;
      if (e.pax > 100) s.rep = clamp(s.rep + 0.5, 0, 100);
      news(s, 'news.eventOver', 'good', { event: e.key ?? e.kind, city: e.city, n: Math.round(e.pax), income: Math.round(e.income) });
    }
    const today = dayOf(s.min);
    const stops = [...new Set(s.lines.flatMap((l) => l.stops))].map((id) => this.sim.world.places.get(id)).filter((p) => !!p);
    if (stops.length) {
      for (const [key, city, cc, lat, lon, m, d, days, mult, radius] of CALENDAR) {
        const start = calendarDay(m, d, today);
        if (start - today > NOTICE || start + days <= today + 1 || s.events.some((e) => e.key === key)) continue;
        // also when the line stops short of it: a chance to extend
        const near = Math.min(...stops.map((p) => haversineKm(p.lat, p.lon, lat, lon)));
        if (near > (s.mode === 'free' || s.licences.includes(cc) ? radius + 25 : radius)) continue;
        this.add({ kind: 'calendar', key, city, lat, lon, radius, mult }, Math.max(start, today + 1), start + days);
      }
      const rng = new Rng((s.seed ^ Math.imul(today, 2654435761)) >>> 0);
      if (s.events.filter((e) => e.kind !== 'calendar').length < 3 && rng.next() < 1 / (EVERY[s.diff.id] ?? 7)) this.surprise(rng, today);
    }
    this.changed();
  }

  /** A smaller event in one of our cities. */
  surprise(rng: Rng, today = dayOf(this.sim.s.min)): TravelEvent | null {
    const { s, world } = this.sim;
    const cities = new Map<string, CityRec>();
    for (const l of s.lines) for (const id of l.stops) {
      const p = world.places.get(id);
      const c = p && world.cityAt(p.lat, p.lon);
      if (c) cities.set(`${c.cc}:${c.name}`, c);
    }
    const free = [...cities.values()].filter((c) => !s.events.some((e) => e.city === c.name));
    if (!free.length) return null;
    const c = rng.pick(free);
    const kinds = KINDS.filter((k) => c.pop >= k.pop && !(k.kind === 'fuel' && s.events.some((e) => e.kind === 'fuel')));
    let r = rng.next() * kinds.reduce((a, k) => a + k.w, 0);
    const k = kinds.find((x) => (r -= x.w) <= 0) ?? kinds[0];
    if (!k) return null;
    const days = Math.round(rng.range(k.days[0], k.days[1]));
    const start = today + 2 + Math.floor(rng.next() * (NOTICE - 1));
    const wide = k.kind === 'fuel';
    return this.add({ kind: k.kind, city: wide ? '' : c.name, lat: c.lat, lon: c.lon, radius: wide ? 0 : Math.max(4, Math.sqrt(c.pop / 3500 / Math.PI)), mult: Math.round(rng.range(k.mult[0], k.mult[1]) * 20) / 20 }, start, start + days);
  }

  private add(e: Pick<TravelEvent, 'kind' | 'key' | 'city' | 'lat' | 'lon' | 'radius' | 'mult'>, from: number, to: number): TravelEvent {
    const s = this.sim.s;
    const x: TravelEvent = { ...e, id: nextId(s, 'e'), start: from * DAY, end: to * DAY, pax: 0, income: 0 };
    s.events.push(x);
    news(s, 'news.event', 'good', { event: e.key ?? e.kind, city: e.city, day: from * DAY });
    return x;
  }
}
