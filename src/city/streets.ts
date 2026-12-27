import { haversineKm } from '../core/geo';
import { MinHeap } from '../core/util';
import type { TileData } from './tiles';

/** Speeds in km/h including junctions, traffic lights and traffic. */
const CITY: Record<string, number> = { motorway: 75, trunk: 50, primary: 27, secondary: 25, tertiary: 23, minor: 19, busway: 28, bus_guideway: 30, service: 10, pedestrian: 12 };
const LONG: Record<string, number> = { motorway: 92, trunk: 74, primary: 52, secondary: 44, tertiary: 38, minor: 28, busway: 35, service: 12, pedestrian: 6 };
const TRAM = 23;

export interface Found {
  pts: [number, number][];
  km: number;
  min: number;
  /** km along streets without tram track */
  newKm: number;
}

/** Streets (or tram tracks) as a graph, joined where tiles or the map leave small gaps. */
export class Streets {
  private xs: number[] = [];
  private ys: number[] = [];
  private adj: { to: number; km: number; min: number; street: boolean }[][] = [];
  private at = new Map<string, number>();
  private grid = new Map<string, number[]>();
  private cell: number;
  /** segments for snapping: node pairs in grid cells */
  private seg = new Map<string, [number, number][]>();

  constructor(tiles: TileData[], private kind: 'bus' | 'tram' | 'coach') {
    const z = tiles[0]?.z ?? 14;
    const px = (360 / 2 ** z / 4096) * 1.0;
    this.cell = Math.max(0.0012, px * 40);
    const sp = kind === 'coach' ? LONG : CITY;
    const ends: number[] = [];
    const add = (pts: [number, number][], kmh: number, street: boolean) => {
      let last = -1;
      pts.forEach((p, i) => {
        const n = this.node(p, px);
        if (last >= 0 && last !== n) this.link(last, n, kmh, street, true);
        if (i === 0 || i === pts.length - 1) ends.push(n);
        last = n;
      });
    };
    for (const t of tiles) {
      for (const r of t.roads) {
        const v = sp[r.cls];
        if (!v || (kind === 'tram' && (r.cls === 'motorway' || r.cls === 'service'))) continue;
        // laying new tram track is possible anywhere, but existing track is far more attractive
        add(r.pts, kind === 'tram' ? 7 : v, true);
      }
      if (kind === 'tram') for (const l of t.trams) add(l, TRAM, false);
    }
    // loose ends within a few metres of another street belong to it
    const tol = Math.max(0.006, px * 111 * 7);
    for (const n of new Set(ends)) this.join(n, this.adj[n].length === 1 ? tol * 3 : tol);
  }

  get size() {
    return this.xs.length;
  }
  private key = (x: number, y: number) => `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;

  private node(p: [number, number], px: number): number {
    const k = `${Math.round(p[0] / px / 1.5)},${Math.round(p[1] / px / 1.5)}`;
    let n = this.at.get(k);
    if (n === undefined) {
      n = this.xs.length;
      this.xs.push(p[0]);
      this.ys.push(p[1]);
      this.adj.push([]);
      this.at.set(k, n);
      const g = this.key(p[0], p[1]);
      const l = this.grid.get(g);
      if (l) l.push(n);
      else this.grid.set(g, [n]);
    }
    return n;
  }
  private km(a: number, b: number) {
    return haversineKm(this.ys[a], this.xs[a], this.ys[b], this.xs[b]);
  }
  private link(a: number, b: number, kmh: number, street: boolean, seg = false) {
    const km = this.km(a, b);
    const min = (km / kmh) * 60;
    this.adj[a].push({ to: b, km, min, street });
    this.adj[b].push({ to: a, km, min, street });
    if (seg) {
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(this.xs[a] - this.xs[b]), Math.abs(this.ys[a] - this.ys[b])) / this.cell));
      for (let i = 0; i <= steps; i++) {
        const k = this.key(this.xs[a] + ((this.xs[b] - this.xs[a]) * i) / steps, this.ys[a] + ((this.ys[b] - this.ys[a]) * i) / steps);
        const l = this.seg.get(k);
        if (!l) this.seg.set(k, [[a, b]]);
        else if (l[l.length - 1][0] !== a || l[l.length - 1][1] !== b) l.push([a, b]);
      }
    }
  }
  private join(n: number, tol: number) {
    const s = this.nearSegment(this.xs[n], this.ys[n], tol, n);
    if (!s) return;
    const kmh = this.kind === 'coach' ? 40 : 18;
    for (const m of [s.a, s.b]) if (m !== n && !this.adj[n].some((e) => e.to === m)) this.link(n, m, kmh, this.kind !== 'tram' || s.street);
  }

  /** Closest point on any street to a position. */
  private nearSegment(x: number, y: number, maxKm: number, skip = -1, tramOnly = false) {
    const r = Math.ceil(maxKm / 111 / this.cell / 0.6);
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    const kx = Math.cos((y * Math.PI) / 180);
    let best: { a: number; b: number; x: number; y: number; km: number; street: boolean } | null = null;
    const own = skip >= 0 ? new Set(this.adj[skip].map((e) => e.to)) : null;
    for (let i = cx - r; i <= cx + r; i++)
      for (let j = cy - r; j <= cy + r; j++)
        for (const [a, b] of this.seg.get(`${i},${j}`) ?? []) {
          if (a === skip || b === skip || (own && (own.has(a) || own.has(b)))) continue;
          const ax = this.xs[a] * kx;
          const ay = this.ys[a];
          const dx = this.xs[b] * kx - ax;
          const dy = this.ys[b] - ay;
          const len = dx * dx + dy * dy;
          const t = len ? Math.max(0, Math.min(1, ((x * kx - ax) * dx + (y - ay) * dy) / len)) : 0;
          const px = ax + dx * t;
          const py = ay + dy * t;
          const km = Math.hypot(px - x * kx, py - y) * 111.2;
          if (km > maxKm || (best && km >= best.km)) continue;
          // rails in the street itself share its points: then it counts as track
          const street = !this.adj[a].some((e) => e.to === b && !e.street);
          if (tramOnly && street) continue;
          best = { a, b, x: px / kx, y: py, km, street };
        }
    return best;
  }

  snap(lon: number, lat: number, maxKm = 0.25): [number, number] | null {
    const s = (this.kind === 'tram' && this.nearSegment(lon, lat, 0.06, -1, true)) || this.nearSegment(lon, lat, maxKm);
    return s ? [s.x, s.y] : null;
  }

  route(from: [number, number], to: [number, number], maxSnap = 0.4): Found | null {
    const pick = (p: [number, number]) => (this.kind === 'tram' && this.nearSegment(p[0], p[1], 0.05, -1, true)) || this.nearSegment(p[0], p[1], maxSnap);
    const s = pick(from);
    const t = pick(to);
    if (!s || !t) return null;
    const top = this.kind === 'coach' ? 95 : 75;
    const h = (n: number) => (haversineKm(this.ys[n], this.xs[n], t.y, t.x) / top) * 60;
    const g = new Map<number, number>();
    const prev = new Map<number, number>();
    const open = new MinHeap<number>();
    const done = new Set<number>();
    const kmh = this.kind === 'coach' ? 35 : 18;
    const leg = (n: number, p: { x: number; y: number }) => haversineKm(this.ys[n], this.xs[n], p.y, p.x);
    if ((s.a === t.a && s.b === t.b) || (s.a === t.b && s.b === t.a)) {
      const km = haversineKm(s.y, s.x, t.y, t.x);
      return { pts: [[s.x, s.y], [t.x, t.y]], km, min: (km / kmh) * 60, newKm: s.street ? km : 0 };
    }
    for (const n of [s.a, s.b]) {
      const c = (leg(n, s) / kmh) * 60;
      if (c < (g.get(n) ?? Infinity)) {
        g.set(n, c);
        open.push(n, c + h(n));
      }
    }
    let end = -1;
    while (open.size) {
      const n = open.pop()!;
      if (done.has(n)) continue;
      done.add(n);
      if (n === t.a || n === t.b) {
        end = n;
        break;
      }
      const c = g.get(n)!;
      for (const e of this.adj[n]) {
        if (done.has(e.to)) continue;
        const x = c + e.min;
        if (x < (g.get(e.to) ?? Infinity)) {
          g.set(e.to, x);
          prev.set(e.to, n);
          open.push(e.to, x + h(e.to));
        }
      }
    }
    if (end < 0) return null;
    const ids = [end];
    while (prev.has(ids[ids.length - 1])) ids.push(prev.get(ids[ids.length - 1])!);
    ids.reverse();
    let km = leg(ids[0], s) + leg(end, t);
    let min = (km / kmh) * 60;
    let newKm = s.street ? km : 0;
    for (let i = 1; i < ids.length; i++) {
      const e = this.adj[ids[i - 1]].filter((q) => q.to === ids[i]).sort((a, b) => a.min - b.min)[0];
      km += e.km;
      // new track is planned at normal tram speed
      min += this.kind === 'tram' && e.street ? (e.km / (TRAM - 3)) * 60 : e.min;
      if (e.street) newKm += e.km;
    }
    const pts: [number, number][] = [[s.x, s.y], ...ids.map((n): [number, number] => [this.xs[n], this.ys[n]]), [t.x, t.y]];
    return { pts, km, min, newKm: this.kind === 'tram' ? newKm : 0 };
  }
}
