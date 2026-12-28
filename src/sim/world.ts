import { Seasons } from './season';
import { haversineKm } from '../core/geo';
import { MinHeap } from '../core/util';
import type { Airport, City, CityStop, GameData, GameState, RailNode, VehicleType } from '../core/types';

export interface Edge {
  a: number;
  b: number;
  km: number;
  tr: number;
  v: number;
  vmax: number;
  gg: number;
  line: string;
  key: string;
  /** index in the data file (for its geometry), -1 for links the player built */
  raw: number;
}

export interface Place {
  id: string;
  kind: 'station' | 'airport' | 'stop';
  name: string;
  lat: number;
  lon: number;
  cc: string;
  node?: RailNode;
  airport?: Airport;
  stop?: CityStop;
}

export interface RailProfile {
  vmax: number;
  volts: number[];
  /** runs without wires */
  free: boolean;
  gauge: number;
}
export const ANY_RAIL: RailProfile = { vmax: 200, volts: [], free: true, gauge: 0 };

export function profileOf(t: VehicleType): RailProfile {
  return { vmax: t.vmax, volts: t.volts, free: t.power === 'diesel' || t.power === 'bimode', gauge: t.gauge };
}
/** What every train of a mixed fleet can do. */
export function commonProfile(ts: VehicleType[]): RailProfile {
  const ps = ts.map(profileOf);
  const wired = ps.filter((p) => !p.free);
  const gauges = [...new Set(ps.map((p) => p.gauge).filter((g) => g))];
  return {
    vmax: Math.min(...ps.map((p) => p.vmax)),
    free: !wired.length,
    volts: wired.length ? wired[0].volts.filter((v) => wired.every((p) => p.volts.includes(v))) : [],
    gauge: gauges.length > 1 ? -1 : (gauges[0] ?? 0),
  };
}

export const edgeKey = (a: string, b: string, gg: number) => (a < b ? `${a}|${b}|${gg}` : `${b}|${a}|${gg}`);

export function canUse(e: Edge, p: RailProfile): boolean {
  return (p.free || (e.v > 0 && p.volts.includes(e.v))) && (e.gg === 0 || p.gauge === 0 || e.gg === p.gauge);
}

export interface RailPath {
  nodes: number[];
  edges: number[];
  km: number;
  min: number;
}

/** Spatial index over points, in cells of about 0.1 degree. */
export class PointGrid<T extends { lat: number; lon: number }> {
  private g = new Map<number, T[]>();
  constructor(items: Iterable<T>, private cell = 0.1) {
    for (const i of items) {
      const k = this.key(Math.floor(i.lon / cell), Math.floor(i.lat / cell));
      const l = this.g.get(k);
      if (l) l.push(i);
      else this.g.set(k, [i]);
    }
  }
  private key(x: number, y: number) {
    return (x + 4000) * 10000 + y + 4000;
  }
  near(lat: number, lon: number, km: number): { item: T; km: number }[] {
    const dy = Math.ceil(km / 111 / this.cell);
    const dx = Math.ceil(km / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))) / this.cell);
    const cx = Math.floor(lon / this.cell);
    const cy = Math.floor(lat / this.cell);
    const out: { item: T; km: number }[] = [];
    for (let x = cx - dx; x <= cx + dx; x++)
      for (let y = cy - dy; y <= cy + dy; y++)
        for (const item of this.g.get(this.key(x, y)) ?? []) {
          const d = haversineKm(lat, lon, item.lat, item.lon);
          if (d <= km) out.push({ item, km: d });
        }
    return out.sort((a, b) => a.km - b.km);
  }
}

export interface CityRec {
  name: string;
  cc: string;
  lat: number;
  lon: number;
  pop: number;
}

/** Static data merged with what the player has built. */
export class World {
  edges: Edge[] = [];
  adj: { to: number; e: number }[][] = [];
  places = new Map<string, Place>();
  ix = new Map<string, number>();
  byKey = new Map<string, number>();
  types = new Map<string, VehicleType>();
  nodeGrid: PointGrid<RailNode>;
  cityGrid: PointGrid<CityRec>;
  airGrid: PointGrid<Airport>;
  cities: CityRec[];
  /** airport id -> its station, and back */
  airOfStation = new Map<string, string>();
  pairs = new Map<string, number>();

  /** how busy every journey is over the year */
  seasons = new Seasons(this);
  constructor(public data: GameData, state?: GameState) {
    data.rail.nodes.forEach((n, i) => {
      this.ix.set(n.id, i);
      this.places.set(n.id, { id: n.id, kind: 'station', name: n.name, lat: n.lat, lon: n.lon, cc: n.cc, node: n });
    });
    for (const a of data.airports) {
      this.places.set(a.id, { id: a.id, kind: 'airport', name: a.name, lat: a.lat, lon: a.lon, cc: a.cc, airport: a });
      if (a.rail) this.airOfStation.set(a.rail, a.id);
    }
    for (const t of data.vehicles) this.types.set(t.id, t);
    for (const [a, b, n] of data.airpairs) this.pairs.set(a < b ? `${a}|${b}` : `${b}|${a}`, n);
    this.cities = data.cities.map(([name, cc, lat, lon, pop]: City) => ({ name, cc, lat, lon, pop }));
    this.nodeGrid = new PointGrid(data.rail.nodes);
    this.cityGrid = new PointGrid(this.cities);
    this.airGrid = new PointGrid(data.airports, 0.5);
    this.rebuild(state);
  }

  /** Apply upgrades, new links and city stops. */
  rebuild(state?: GameState) {
    for (const [id, p] of this.places) if (p.kind === 'stop') this.places.delete(id);
    for (const s of state?.stops ?? []) this.addStop(s);
    const N = this.data.rail.nodes;
    this.edges = this.data.rail.edges.map(([a, b, km, tr, v, vmax, gg, line], raw) => ({
      a, b, km, tr, v, vmax, gg, line, raw, key: edgeKey(N[a].id, N[b].id, gg),
    }));
    for (const l of state?.links ?? []) {
      const a = this.ix.get(l.a);
      const b = this.ix.get(l.b);
      if (a !== undefined && b !== undefined) this.edges.push({ a, b, km: l.km, tr: l.tr, v: l.v, vmax: l.vmax, gg: l.gg, line: '', raw: -1, key: edgeKey(l.a, l.b, l.gg) });
    }
    this.byKey.clear();
    this.adj = N.map(() => []);
    this.edges.forEach((e, i) => {
      Object.assign(e, state?.infra[e.key]);
      this.byKey.set(e.key, i);
      this.adj[e.a].push({ to: e.b, e: i });
      this.adj[e.b].push({ to: e.a, e: i });
    });
  }

  addStop(s: CityStop) {
    this.places.set(s.id, { id: s.id, kind: 'stop', name: s.name, lat: s.lat, lon: s.lon, cc: s.cc, stop: s });
  }

  place(id: string): Place {
    const p = this.places.get(id);
    if (!p) throw new Error(`unknown place ${id}`);
    return p;
  }
  type(id: string): VehicleType {
    const t = this.types.get(id);
    if (!t) throw new Error(`unknown vehicle type ${id}`);
    return t;
  }

  /** The city a point belongs to: big cities reach further than villages. */
  cityAt(lat: number, lon: number): CityRec | null {
    let best: CityRec | null = null;
    let bs = Infinity;
    for (const { item, km } of this.cityGrid.near(lat, lon, 18)) {
      const score = km / Math.sqrt(item.pop / 3500 / Math.PI + 0.3);
      if (score < bs) {
        bs = score;
        best = item;
      }
    }
    return bs < 3.5 ? best : null;
  }

  airPair(a: string, b: string): number | undefined {
    return this.pairs.get(a < b ? `${a}|${b}` : `${b}|${a}`);
  }

  /** Fastest path between two stations for a train profile; `avoid` holds closed edge keys. */
  path(from: string, to: string, p: RailProfile = ANY_RAIL, avoid?: Set<string>): RailPath | null {
    const s = this.ix.get(from);
    const t = this.ix.get(to);
    if (s === undefined || t === undefined || p.gauge === -1) return null;
    const N = this.data.rail.nodes;
    const goal = N[t];
    const h = (i: number) => (haversineKm(N[i].lat, N[i].lon, goal.lat, goal.lon) / Math.max(80, p.vmax)) * 60;
    const g = new Map<number, number>([[s, 0]]);
    const prev = new Map<number, { n: number; e: number }>();
    const done = new Set<number>();
    const open = new MinHeap<number>();
    open.push(s, h(s));
    while (open.size) {
      const c = open.pop()!;
      if (c === t) break;
      if (done.has(c)) continue;
      done.add(c);
      const gc = g.get(c)!;
      for (const { to: n, e } of this.adj[c]) {
        const ed = this.edges[e];
        if (done.has(n) || !canUse(ed, p) || avoid?.has(ed.key)) continue;
        const cost = gc + (ed.km / Math.max(25, Math.min(ed.vmax, p.vmax))) * 60 + 0.1;
        if (cost < (g.get(n) ?? Infinity)) {
          g.set(n, cost);
          prev.set(n, { n: c, e });
          open.push(n, cost + h(n));
        }
      }
    }
    if (s !== t && !prev.has(t)) return null;
    const nodes = [t];
    const edges: number[] = [];
    let km = 0;
    for (let c = t; c !== s; ) {
      const q = prev.get(c)!;
      edges.push(q.e);
      km += this.edges[q.e].km;
      nodes.push(q.n);
      c = q.n;
    }
    return { nodes: nodes.reverse(), edges: edges.reverse(), km, min: g.get(t)! };
  }

  /** Why a train can't get from a to b: missing wires, wrong gauge, or no track at all. */
  whyNot(from: string, to: string, p: RailProfile): 'mixed' | 'volts' | 'gauge' | 'none' {
    if (p.gauge === -1) return 'mixed';
    if (!this.path(from, to)) return 'none';
    return this.path(from, to, { ...p, free: true }) ? 'volts' : 'gauge';
  }
}
