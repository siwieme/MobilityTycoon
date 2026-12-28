import { haversineKm } from '../core/geo';
import { DAY, dayOf, gameDate, news, nextId } from '../core/state';
import type { Charter, CharterKind, CharterMode, CharterPlace, Vehicle, VehicleType } from '../core/types';
import { Rng, clamp } from '../core/util';
import { AIR_NAV, CREW, TRACK_FEE, landingFee } from './fares';
import type { Sim } from './sim';
import type { CityRec } from './world';
import { onHoliday } from './season';
import { commonProfile } from './world';

/** Ski areas with a name people know: [name, lat, lon]. */
const SKI: [string, number, number][] = [
  ['Innsbruck', 47.263, 11.4], ['Chamonix', 45.924, 6.87], ['Bourg-Saint-Maurice', 45.618, 6.77], ['Zell am See', 47.325, 12.797], ['St. Anton am Arlberg', 47.13, 10.268],
  ['Davos', 46.8, 9.83], ['Interlaken', 46.69, 7.87], ['Garmisch-Partenkirchen', 47.49, 11.1], ['Jaca', 42.57, -0.55],
];
const SUN = ['PMI', 'AGP', 'ALC', 'FAO', 'TFS', 'LPA', 'IBZ', 'HER', 'RHO', 'NCE', 'FNC', 'OLB', 'CTA', 'ATH', 'DBV', 'LIS', 'VLC'];

/** Usual size of one vehicle, and what a customer pays: fixed per vehicle, and per km there and back. */
export const RATE: Record<CharterMode | 'shuttle', { cap: number; base: number; km: number }> = {
  coach: { cap: 50, base: 900, km: 2.4 },
  train: { cap: 300, base: 6000, km: 26 },
  plane: { cap: 180, base: 8000, km: 14 },
  shuttle: { cap: 70, base: 1300, km: 0 },
};
/** Part of the price that a hired vehicle with driver costs. */
const HIRE = 0.82;
/** Coaches keep to this average; city buses only do short trips. */
const COACH_KMH = 72;
const BUS_KM = 60;
const EVERY: Record<string, number> = { relaxed: 0.45, normal: 0.36, hard: 0.3, realistic: 0.3, custom: 0.36 };
const MAX_OFFERS = 3;

/** Places that roads and railways connect without a boat. */
function land(lat: number, lon: number, cc: string): string {
  if (cc === 'GB') return lon < -5.4 && lat > 54 && lat < 55.4 ? 'NI' : 'GB';
  if (lat < 40 && lon < -12) return 'ATL';
  if (lon > 1 && lon < 4.5 && lat > 38.4 && lat < 40.2) return 'BAL';
  if (lon > 8.4 && lon < 9.7 && lat > 41.2 && lat < 43.1) return 'COR';
  return 'EU';
}

export interface CharterInfo {
  /** our free vehicles that could go, by type */
  types: { type: string; free: number }[];
  picks: Record<string, number>;
  seats: number;
  hired: number;
  hire: number;
  cost: number;
  profit: number;
}

/** Groups that want a vehicle for themselves: football clubs, schools, ski trips, holiday flights, shuttles for events. */
export class Charters {
  constructor(private sim: Sim) {}
  private get list() {
    return this.sim.s.charters;
  }
  get(id: string): Charter {
    const c = this.list.find((x) => x.id === id);
    if (!c) throw new Error('expired');
    return c;
  }

  // ---------------------------------------------------------------- vehicles

  private suits(c: Charter, t: VehicleType): boolean {
    if (c.mode === 'coach') return t.kind === 'coach' || (t.kind === 'bus' && (c.kind === 'shuttle' || c.km <= BUS_KM));
    if (t.kind !== c.mode) return false;
    if (c.mode === 'plane') {
      const w = this.sim.world;
      return (t.range ?? 1e5) >= c.km && [c.from, c.to].every((p) => (w.places.get(p.id!)?.airport?.runway ?? 0) >= (t.runway ?? 0));
    }
    return !!this.sim.world.path(c.from.id!, c.to.id!, commonProfile([t]));
  }
  /** Vehicles in the depot, and those a line has to spare. */
  private spare(c: Charter): Vehicle[] {
    const { s, net, world } = this.sim;
    const left = new Map<string, number>();
    const fits = new Map<string, boolean>();
    const out: Vehicle[] = [];
    for (const v of s.vehicles) {
      if (v.charter) continue;
      let ok = fits.get(v.type);
      if (ok === undefined) fits.set(v.type, (ok = this.suits(c, world.type(v.type))));
      if (!ok) continue;
      if (v.line) {
        const rt = net.rts.get(v.line);
        const n = left.get(v.line) ?? (rt && !rt.line.paused ? rt.have - rt.need - s.vehicles.filter((x) => x.line === v.line && x.charter).length : 99);
        if (n <= 0) continue;
        left.set(v.line, n - 1);
      }
      out.push(v);
    }
    // vehicles without work go first
    return out.sort((a, b) => Number(!!a.line) - Number(!!b.line));
  }
  private runCost(c: Charter, t: VehicleType): number {
    const k = this.sim.s.diff.cost;
    if (c.kind === 'shuttle') return (150 * t.km + 14 * 60 * CREW.bus) * (c.stay / DAY) * k;
    const crew = CREW[c.mode] * (c.mode === 'plane' ? 0.4 + t.cap / 250 : c.mode === 'train' ? 0.6 + t.cap / 700 : 1);
    let x = 2 * c.km * t.km + (2 * c.min + Math.min(c.stay, 600) * 0.4) * crew;
    if (c.mode === 'train') x += 2 * c.km * (TRACK_FEE[this.sim.world.place(c.from.id!).cc] ?? 3) * (0.55 + t.cap / 900);
    if (c.mode === 'plane') x += 2 * (landingFee(t.cap) + c.km * AIR_NAV);
    return x * k;
  }

  /** What a choice of vehicles means. Without a choice: our own vehicles first, as many as needed. */
  info(id: string, picks?: Record<string, number>): CharterInfo {
    const c = this.get(id);
    const w = this.sim.world;
    const spare = this.spare(c);
    const byType = new Map<string, number>();
    for (const v of spare) byType.set(v.type, (byType.get(v.type) ?? 0) + 1);
    const types = [...byType].map(([type, free]) => ({ type, free })).sort((a, b) => w.type(b.type).cap - w.type(a.type).cap);
    const use: Record<string, number> = {};
    let seats = 0;
    for (const { type, free } of types) {
      const cap = w.type(type).cap;
      const n = picks ? clamp(Math.round(picks[type] ?? 0), 0, free) : Math.min(free, Math.ceil(Math.max(0, c.people - seats) / cap));
      if (n) use[type] = n;
      seats += n * cap;
    }
    const rate = RATE[c.kind === 'shuttle' ? 'shuttle' : c.mode];
    const hired = Math.ceil(Math.max(0, c.people - seats) / rate.cap);
    const hire = Math.round((hired * c.pay * HIRE) / c.size);
    const cost = Object.entries(use).reduce((a, [t, n]) => a + n * this.runCost(c, w.type(t)), 0);
    return { types, picks: use, seats: seats + hired * rate.cap, hired, hire, cost, profit: c.pay - hire - cost };
  }

  accept(id: string, picks: Record<string, number>, road?: { g: string; km: number; kmh: number }) {
    const c = this.get(id);
    const s = this.sim.s;
    if (c.state !== 'offer' || c.until <= s.min) throw new Error('expired');
    const i = this.info(id, picks);
    const spare = this.spare(c);
    c.own = [];
    for (const [type, n] of Object.entries(i.picks)) for (const v of spare.filter((x) => x.type === type).slice(0, n)) {
      v.charter = c.id;
      c.own.push(v.id);
    }
    c.hired = i.hired;
    c.hire = i.hire;
    c.state = 'booked';
    if (road) c.g = road.g;
  }
  decline(id: string) {
    const c = this.get(id);
    if (c.state !== 'offer') throw new Error('expired');
    this.sim.s.charters = this.list.filter((x) => x !== c);
  }

  // ---------------------------------------------------------------- time

  /** When everything is back again. */
  static end = (c: Charter) => c.leave + c.stay + (c.kind === 'shuttle' ? 0 : 2 * c.min) + c.late;

  hourly() {
    const s = this.sim.s;
    if (!this.list.length) return;
    for (const c of this.list.filter((x) => x.state === 'offer' && x.until <= s.min)) this.list.splice(this.list.indexOf(c), 1);
    for (const c of this.list) if (c.state === 'booked' && c.leave <= s.min) this.go(c);
    for (const c of this.list.filter((x) => x.state === 'out' && Charters.end(x) <= s.min)) this.finish(c);
  }
  private go(c: Charter) {
    const { s, world, rng } = this.sim;
    c.state = 'out';
    c.back = {};
    let trouble = c.hired * 0.06;
    c.cost = 0;
    for (const id of [...c.own]) {
      const v = s.vehicles.find((x) => x.id === id);
      if (!v) {
        c.own.splice(c.own.indexOf(id), 1);
        continue;
      }
      const t = world.type(v.type);
      c.back[id] = v.line;
      v.line = null;
      v.km += c.kind === 'shuttle' ? (150 * c.stay) / DAY : 2 * c.km;
      c.cost += this.runCost(c, t);
      trouble += (1 - t.rel) * 0.9 + 0.02;
    }
    s.cash -= c.cost;
    s.today.running += c.cost;
    if (rng.next() < Math.min(0.35, 0.03 + trouble / Math.sqrt(Math.max(1, c.own.length + c.hired)))) c.late = Math.round(rng.range(35, 110));
    this.sim.touch();
  }
  private finish(c: Charter) {
    const s = this.sim.s;
    this.list.splice(this.list.indexOf(c), 1);
    for (const v of s.vehicles) if (v.charter === c.id) {
      delete v.charter;
      const line = c.back?.[v.id];
      if (line && !v.line && s.lines.some((l) => l.id === line)) v.line = line;
    }
    // a late group pays less and may look elsewhere next time
    const paid = Math.round(c.late ? c.pay * 0.85 : c.pay);
    s.cash += paid - c.hire;
    s.today.charter = (s.today.charter ?? 0) + paid - c.hire;
    s.rep = clamp(s.rep + (c.late ? -0.3 : 0.5), 0, 100);
    if (!c.late) s.clients[c.client] = (s.clients[c.client] ?? 0) + 1;
    news(s, c.late ? 'news.charterLate' : 'news.charter', c.late ? 'bad' : 'good', { charter: c.kind, from: c.from.name, to: c.to.name, income: Math.round(paid - c.hire - c.cost) });
    this.sim.touch();
  }

  // ---------------------------------------------------------------- requests

  daily() {
    const { s } = this.sim;
    if (!s.lines.some((l) => l.hist.length)) return;
    const today = dayOf(s.min);
    const rng = new Rng((s.seed ^ Math.imul(today + 77, 2246822519)) >>> 0);
    for (const e of s.events) {
      const days = (e.start - s.min) / DAY;
      if (!e.city || e.kind === 'sale' || days < 1 || days > 4 || this.list.some((c) => c.event === e.id) || rng.next() > 0.3) continue;
      this.shuttle(e.id, rng);
    }
    if (this.list.filter((c) => c.state === 'offer').length >= MAX_OFFERS) return;
    // the first request comes soon, so that players find out about it
    const first = !Object.keys(s.clients).length && !this.list.length && s.lines.some((l) => l.hist.length === 2);
    if (first || rng.next() < (EVERY[s.diff.id] ?? 0.36)) this.request(rng);
  }

  private homes(): CityRec[] {
    const { s, world } = this.sim;
    const m = new Map<string, CityRec>();
    const put = (lat: number, lon: number) => {
      const c = world.cityAt(lat, lon);
      if (c && c.pop > 8000) m.set(`${c.cc}:${c.name}`, c);
    };
    put(s.company.lat, s.company.lon);
    for (const l of s.lines) for (const id of l.stops) {
      const p = world.places.get(id);
      if (p) put(p.lat, p.lon);
    }
    return [...m.values()];
  }
  private near(c: CityRec, min: number, max: number, pop: number): CityRec[] {
    const here = land(c.lat, c.lon, c.cc);
    return this.sim.world.cityGrid.near(c.lat, c.lon, max).filter((x) => x.km >= min && x.item.pop >= pop && land(x.item.lat, x.item.lon, x.item.cc) === here).map((x) => x.item);
  }

  /** A new customer, or one who was satisfied before. */
  request(rng: Rng): Charter | null {
    const { s, world } = this.sim;
    const homes = this.homes();
    if (!homes.length) return null;
    const has = (k: string) => s.vehicles.some((v) => world.type(v.type).kind === k);
    const month = gameDate(s.min).getUTCMonth();
    const winter = month <= 2 || month === 11;
    // no school trips while schools are closed; that is when families go skiing and fly away
    const off = onHoliday(s.company.cc, dayOf(s.min) + 5);
    const free = 0.6 + 1.4 * off;
    const kinds: [CharterKind, CharterMode, number][] = [
      ['fans', 'coach', 3], ['staff', 'coach', 2], ['school', 'coach', ([2, 3, 4, 5, 8, 9].includes(month) ? 3 : 1.5) * (1 - off)], ['ski', 'coach', winter ? 2 * free : 0],
      ['fans', 'train', has('train') ? 2 : 0], ['staff', 'train', has('train') ? 1 : 0], ['ski', 'train', has('train') && winter ? 2 * free : 0],
      ['holiday', 'plane', has('plane') ? (month >= 4 && month <= 8 ? 4 : 2) * free : 0], ['team', 'plane', has('plane') ? 1 : 0],
    ];
    // a few attempts: not every city has a suitable destination
    for (let i = 0; i < 6; i++) {
      let r = rng.next() * kinds.reduce((a, k) => a + k[2], 0);
      const [kind, mode] = kinds.find((k) => (r -= k[2]) <= 0) ?? kinds[0];
      const known = homes.filter((h) => s.clients[`${kind}:${h.cc}:${h.name}`]);
      const home = known.length && rng.next() < 0.4 ? rng.pick(known) : rng.pick(homes);
      const c = this.make(kind, mode, home, rng);
      if (c) return c;
    }
    return null;
  }

  private make(kind: CharterKind, mode: CharterMode, home: CityRec, rng: Rng): Charter | null {
    const { s, world } = this.sim;
    let from: CharterPlace = { name: home.name, lat: home.lat, lon: home.lon };
    let to: CharterPlace | null = null;
    let km = 0;
    let min = 0;
    if (mode === 'plane') {
      const own = s.lines.filter((l) => l.mode === 'plane').flatMap((l) => l.stops);
      const all = world.airGrid.near(home.lat, home.lon, 120).map((x) => x.item);
      const a = own.length ? world.places.get(rng.pick(own))?.airport : all.find((x) => x.runway >= 2000);
      if (!a) return null;
      const goals = (kind === 'holiday' ? world.data.airports.filter((x) => SUN.includes(x.id)) : world.data.airports.filter((x) => x.paxM > 4)).filter((x) => {
        const d = haversineKm(a.lat, a.lon, x.lat, x.lon);
        return x.id !== a.id && d > 400 && d < 3200;
      });
      if (!goals.length) return null;
      const b = rng.pick(goals);
      from = { name: a.city, lat: a.lat, lon: a.lon, id: a.id };
      to = { name: b.city, lat: b.lat, lon: b.lon, id: b.id };
      km = haversineKm(a.lat, a.lon, b.lat, b.lon);
      min = 30 + (km / 780) * 60;
    } else {
      const here = land(home.lat, home.lon, home.cc);
      const goals: CharterPlace[] = kind === 'ski'
        ? SKI.filter(([, la, lo]) => land(la, lo, '') === here && haversineKm(home.lat, home.lon, la, lo) < (mode === 'train' ? 1300 : 1000)).map(([name, lat, lon]) => ({ name, lat, lon }))
        : this.near(home, kind === 'school' ? 12 : 30, kind === 'school' ? 70 : kind === 'staff' ? 130 : 320, kind === 'fans' ? 60_000 : 15_000);
      if (!goals.length) return null;
      to = rng.pick(goals);
      to = { name: to.name, lat: to.lat, lon: to.lon };
      if (mode === 'train') {
        const st = (p: CharterPlace) => world.nodeGrid.near(p.lat, p.lon, 20).map((x) => x.item).sort((a, b) => b.pax - a.pax)[0];
        const [a, b] = [st(from), st(to)];
        if (!a || !b || a === b) return null;
        // a train we own must be able to get there
        const own = [...new Set(s.vehicles.map((v) => v.type))].map((x) => world.type(x)).filter((t) => t.kind === 'train');
        const p = own.map((t) => world.path(a.id, b.id, commonProfile([t]))).find((x) => x);
        if (!p) return null;
        from = { name: from.name, lat: a.lat, lon: a.lon, id: a.id };
        to = { name: to.name, lat: b.lat, lon: b.lon, id: b.id };
        km = p.km;
        min = p.min * 1.12 + 5;
      } else {
        km = haversineKm(from.lat, from.lon, to.lat, to.lon) * 1.28;
        min = (km / COACH_KMH) * 60 + 10;
      }
    }
    const n = kind === 'fans' && mode === 'coach' ? rng.range(4, 10) : mode === 'coach' ? rng.range(1, 5) : mode === 'plane' ? rng.range(0.6, 1.8) : rng.range(0.6, 1.6);
    const rate = RATE[mode];
    const people = Math.max(20, Math.round((n * rate.cap) / 10) * 10);
    const hour = kind === 'school' ? 8 : kind === 'fans' ? 10 : 7;
    const leave = (dayOf(s.min) + Math.floor(rng.range(3, 7))) * DAY + hour * 60;
    const stay = { fans: 300, team: 1200, school: 360, staff: 480, ski: 600, holiday: 60, shuttle: 0 }[kind];
    return this.add({ kind, mode, from, to, people, km, min, leave, stay, home }, rng);
  }

  private shuttle(event: string, rng: Rng): Charter | null {
    const { s, world } = this.sim;
    const e = s.events.find((x) => x.id === event)!;
    const st = world.nodeGrid.near(e.lat, e.lon, 14).filter((x) => x.km > 0.8).sort((a, b) => b.item.pax - a.item.pax)[0]?.item;
    const from = st ? { name: st.name, lat: st.lat, lon: st.lon } : { name: e.city, lat: e.lat + 0.03, lon: e.lon + 0.03 };
    const km = haversineKm(from.lat, from.lon, e.lat, e.lon) * 1.35;
    const days = Math.min(4, Math.round((e.end - e.start) / DAY));
    const people = Math.round(rng.range(2, 9)) * RATE.shuttle.cap;
    return this.add({ kind: 'shuttle', mode: 'coach', from, to: { name: e.city, lat: e.lat, lon: e.lon }, people, km, min: (km / 24) * 60 + 4, leave: e.start + 8 * 60, stay: days * DAY - 9 * 60, home: { name: e.city, cc: '' }, event }, rng);
  }

  private add(o: Pick<Charter, 'kind' | 'mode' | 'from' | 'to' | 'people' | 'km' | 'min' | 'leave' | 'stay'> & { home: { name: string; cc: string }; event?: string }, rng: Rng): Charter {
    const s = this.sim.s;
    const { home, ...c } = o;
    const client = `${o.kind}:${home.cc}:${home.name}`;
    const again = s.clients[client] ?? 0;
    const rate = RATE[o.kind === 'shuttle' ? 'shuttle' : o.mode];
    const size = Math.ceil(o.people / rate.cap);
    const days = o.kind === 'shuttle' ? Math.max(1, Math.round(o.stay / DAY)) : 1;
    const pay = size * (rate.base * days + 2 * o.km * rate.km) * rng.range(0.92, 1.2) * (1 + Math.min(0.3, again * 0.08)) * (0.8 + s.rep / 250);
    const x: Charter = { ...c, id: nextId(s, 'h'), client, again, size, pay: Math.round(pay / 100) * 100, until: o.leave - 12 * 60, state: 'offer', own: [], hired: 0, hire: 0, cost: 0, late: 0 };
    s.charters.push(x);
    news(s, 'news.charterNew', 'info', { charter: x.kind, from: x.from.name, to: x.to.name });
    return x;
  }
}
