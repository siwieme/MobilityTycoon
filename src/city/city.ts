import { encodeLine, haversineKm } from '../core/geo';
import type { CityStop, RoadLeg } from '../core/types';
import type { CityRec } from '../sim/world';
import { Streets } from './streets';
import { boxTiles, loadBox, type TileData } from './tiles';

/** Residents and workplaces around a point, by walking distance. */
export function catchment(tiles: TileData[], lat: number, lon: number, cityPop: number): { pop: number; jobs: number } {
  let pop = 0;
  let jobs = 0;
  const dy = 0.45 / 111;
  const dx = dy / Math.cos((lat * Math.PI) / 180);
  for (const t of tiles)
    for (const b of t.blocks) {
      if (Math.abs(b.p[1] - lat) > dy || Math.abs(b.p[0] - lon) > dx) continue;
      const km = haversineKm(lat, lon, b.p[1], b.p[0]);
      if (km > 0.45) continue;
      const f = km < 0.25 ? 1 : 1 - (km - 0.25) * 3;
      pop += b.pop * f;
      jobs += b.jobs * f;
    }
  // no more than Europe's densest districts, or than live in a small town
  pop = Math.min(pop, 13_000, cityPop * 0.55);
  jobs = Math.min(jobs * 0.7, 9_000, cityPop * 0.4 + 400);
  return { pop: Math.round(Math.max(0, pop)), jobs: Math.round(Math.max(0, jobs)) };
}

const bbox = (pts: [number, number][], km: number): [number, number, number, number] => {
  const lats = pts.map((p) => p[1]);
  const lons = pts.map((p) => p[0]);
  const dy = km / 111;
  const dx = dy / Math.cos((lats[0] * Math.PI) / 180);
  return [Math.min(...lons) - dx, Math.min(...lats) - dy, Math.max(...lons) + dx, Math.max(...lats) + dy];
};

export type RoadMode = 'bus' | 'tram' | 'coach';
export interface StopSpot {
  name: string;
  lat: number;
  lon: number;
  tram: boolean;
}

/** Opens any city from the map tiles: stops, districts and routes along real streets. */
export class Cities {
  private graphs = new Map<string, Streets>();
  constructor(private cityAt: (lat: number, lon: number) => CityRec | null) {}

  private tiles(b: [number, number, number, number], z = 14) {
    return loadBox(b[0], b[1], b[2], b[3], z);
  }
  private async graph(b: [number, number, number, number], z: number, mode: RoadMode): Promise<Streets> {
    // round the box so that neighbouring legs share one graph
    const u = 360 / 2 ** z;
    const k = `${mode}/${z}/${b.map((v, i) => (i < 2 ? Math.floor(v / u) : Math.ceil(v / u))).join()}`;
    let g = this.graphs.get(k);
    if (!g) {
      g = new Streets(await this.tiles(b, z), mode);
      this.graphs.set(k, g);
      if (this.graphs.size > 8) this.graphs.delete(this.graphs.keys().next().value!);
    }
    return g;
  }

  /** Real stops in view, one per name and side of the street. */
  async spots(w: number, s: number, e: number, n: number): Promise<StopSpot[]> {
    if (boxTiles(w, s, e, n, 14) > 40) return [];
    const out: StopSpot[] = [];
    const near = new Map<string, StopSpot[]>();
    for (const t of await this.tiles([w, s, e, n]))
      for (const x of t.stops) {
        const k = x.name || `${Math.round(x.p[0] * 500)},${Math.round(x.p[1] * 700)}`;
        const l = near.get(k) ?? [];
        const old = l.find((q) => haversineKm(q.lat, q.lon, x.p[1], x.p[0]) < 0.22);
        if (old) old.tram ||= x.tram;
        else {
          const sp = { name: x.name, lat: x.p[1], lon: x.p[0], tram: x.tram };
          l.push(sp);
          near.set(k, l);
          out.push(sp);
        }
      }
    return out;
  }

  /** Density on a 120 m grid: [lon, lat, residents, jobs]. */
  async density(w: number, s: number, e: number, n: number): Promise<[number, number, number, number][]> {
    if (boxTiles(w, s, e, n, 14) > 40) return [];
    const g = new Map<string, [number, number, number, number]>();
    const [cx, cy] = [0.0017, 0.0011];
    for (const t of await this.tiles([w, s, e, n]))
      for (const b of t.blocks) {
        const x = Math.floor(b.p[0] / cx);
        const y = Math.floor(b.p[1] / cy);
        const k = `${x},${y}`;
        const o = g.get(k);
        if (o) {
          o[2] += b.pop;
          o[3] += b.jobs;
        } else g.set(k, [(x + 0.5) * cx, (y + 0.5) * cy, b.pop, b.jobs]);
      }
    return [...g.values()].filter((c) => c[2] + c[3] > 8).map((c) => [c[0], c[1], Math.round(c[2]), Math.round(c[3])]);
  }

  /** Streets being dug up according to the map. */
  async works(w: number, s: number, e: number, n: number): Promise<[number, number][][]> {
    if (boxTiles(w, s, e, n, 14) > 40) return [];
    return (await this.tiles([w, s, e, n])).flatMap((t) => t.works);
  }

  /** Turn a click into a stop on the nearest street, with its name and the people around it. */
  async stopAt(lat: number, lon: number, mode: RoadMode, id: string): Promise<CityStop> {
    const box = bbox([[lon, lat]], 0.6);
    const tiles = await this.tiles(box);
    const g = await this.graph(box, 14, mode === 'coach' ? 'bus' : mode);
    const p = g.snap(lon, lat);
    if (p) [lon, lat] = p;
    let name = '';
    let best = 0.16;
    for (const t of tiles)
      for (const x of t.stops) {
        const km = haversineKm(lat, lon, x.p[1], x.p[0]);
        if (x.name && km < best) [best, name] = [km, x.name];
      }
    if (!name) {
      best = 0.12;
      for (const t of tiles) for (const l of t.names) for (const q of l.pts) {
        const km = haversineKm(lat, lon, q[1], q[0]);
        if (km < best) [best, name] = [km, l.name];
      }
    }
    const c = this.cityAt(lat, lon);
    const cityPop = c?.pop ?? 1500;
    return { id, name: name || c?.name || 'Stop', lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6, cc: c?.cc ?? '', city: c?.name ?? '', cityPop, ...catchment(tiles, lat, lon, cityPop) };
  }

  /** Way over the streets from one stop to the next. */
  async leg(a: [number, number], b: [number, number], mode: RoadMode): Promise<RoadLeg> {
    const d = haversineKm(a[1], a[0], b[1], b[0]);
    const pad = Math.min(30, 0.5 + d * 0.22);
    const box = bbox([a, b], pad);
    let z = mode === 'coach' && d > 6 ? 13 : 14;
    while (z > 8 && boxTiles(...box, z) > (z >= 13 ? 30 : 24)) z--;
    let f = null;
    try {
      const g = await this.graph(box, z, mode === 'coach' && z === 14 ? 'bus' : mode);
      f = g.route(a, b, z >= 13 ? 0.4 : 12);
    } catch {
      /* offline: straight line below */
    }
    // a wild detour means the map has a gap
    if (!f || f.km > d * 4 + 1.5) {
      const km = d * 1.3;
      return { g: encodeLine([a, b]), km, kmh: mode === 'coach' ? 60 : 20, ...(mode === 'tram' ? { newKm: km } : {}) };
    }
    const ends = haversineKm(a[1], a[0], f.pts[0][1], f.pts[0][0]) + haversineKm(b[1], b[0], f.pts[f.pts.length - 1][1], f.pts[f.pts.length - 1][0]);
    const km = Math.max(0.05, f.km + ends);
    const min = f.min + (ends / 30) * 60;
    return { g: encodeLine([a, ...f.pts, b]), km, kmh: Math.max(8, (km / Math.max(0.05, min)) * 60), ...(mode === 'tram' ? { newKm: f.newKm < 0.03 ? 0 : f.newKm } : {}) };
  }

  /** A sensible first line: from the busiest place through dense districts, using real stop locations. */
  async suggest(lat: number, lon: number, mode: 'bus' | 'tram', used: { lat: number; lon: number }[], mk: () => string): Promise<{ stops: CityStop[]; road: RoadLeg[] }> {
    const c = this.cityAt(lat, lon);
    const pop = c?.pop ?? 20_000;
    const R = Math.max(1.3, Math.min(5.5, Math.sqrt(pop / 3500 / Math.PI) * 0.95));
    const box = bbox([[lon, lat]], R + 0.5);
    const tiles = await this.tiles(box);
    const g = await this.graph(box, 14, mode);
    let best: { score: number; pts: [number, number][] } | null = null;
    const kx = Math.cos((lat * Math.PI) / 180);
    const sum = new Map<string, number>();
    const cat = (p: [number, number]) => {
      const k = `${Math.round(p[0] * 400)},${Math.round(p[1] * 600)}`;
      let v = sum.get(k);
      if (v === undefined) {
        const x = catchment(tiles, p[1], p[0], pop);
        v = x.pop + x.jobs * 0.9;
        if (used.some((u) => haversineKm(u.lat, u.lon, p[1], p[0]) < 0.4)) v *= 0.25;
        sum.set(k, v);
      }
      return v;
    };
    const end = (deg: number): [number, number] => {
      // the densest spot in that direction, not too close
      let top: [number, number] = [lon, lat];
      let v = -1;
      for (const r of [0.6, 0.8, 1])
        for (const o of [-12, 0, 12]) {
          const a = ((deg + o) * Math.PI) / 180;
          const p: [number, number] = [lon + (Math.sin(a) * R * r) / 111 / kx, lat + (Math.cos(a) * R * r) / 111];
          const q = cat(p) * (0.6 + r * 0.4);
          if (q > v) [v, top] = [q, p];
        }
      return top;
    };
    for (let deg = 0; deg < 180; deg += 30) {
      const [a, b] = [end(deg), end(deg + 180)];
      const x = g.route(a, [lon, lat]);
      const y = g.route([lon, lat], b);
      if (!x || !y || x.km + y.km < 1.2) continue;
      const pts = [...spread(x.pts, 0.48), ...spread(y.pts, 0.48).slice(1)];
      const score = (pts.reduce((s, p) => s + cat(p), 0) / Math.sqrt(pts.length)) * (haversineKm(a[1], a[0], b[1], b[0]) / (x.km + y.km)) - (x.newKm + y.newKm) * 3000;
      if (!best || score > best.score) best = { score, pts };
    }
    if (!best) throw new Error('nostreets');
    const spots = await this.spots(...box);
    const stops: CityStop[] = [];
    for (const p of best.pts) {
      const s = spots.filter((q) => !(mode === 'tram' && !q.tram && spots.some((t) => t.tram))).map((q) => ({ q, km: haversineKm(q.lat, q.lon, p[1], p[0]) })).sort((m, n) => m.km - n.km)[0];
      const at = s && s.km < 0.17 ? s.q : { lat: p[1], lon: p[0] };
      if (stops.some((t) => haversineKm(t.lat, t.lon, at.lat, at.lon) < 0.22)) continue;
      const st = await this.stopAt(at.lat, at.lon, mode, mk());
      if (stops[stops.length - 1]?.name === st.name) continue;
      if (pop > 40_000 && stops.length && st.pop + st.jobs < 700) continue;
      stops.push(st);
    }
    // turn back where hardly anybody lives any more
    while (stops.length > 4 && stops[0].pop + stops[0].jobs < 250) stops.shift();
    while (stops.length > 4 && stops[stops.length - 1].pop + stops[stops.length - 1].jobs < 250) stops.pop();
    const road: RoadLeg[] = [];
    for (let i = 1; i < stops.length; i++) road.push(await this.leg([stops[i - 1].lon, stops[i - 1].lat], [stops[i].lon, stops[i].lat], mode));
    return { stops, road };
  }
}

/** Points every `km` along a line, both ends included. */
function spread(pts: [number, number][], km: number): [number, number][] {
  const total = pts.slice(1).reduce((s, p, i) => s + haversineKm(pts[i][1], pts[i][0], p[1], p[0]), 0);
  const n = Math.max(1, Math.round(total / km));
  const out: [number, number][] = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = haversineKm(pts[i - 1][1], pts[i - 1][0], pts[i][1], pts[i][0]);
    while (out.length < n && acc + d >= (out.length * total) / n) {
      const f = ((out.length * total) / n - acc) / d;
      out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]);
    }
    acc += d;
  }
  out.push(pts[pts.length - 1]);
  return out;
}
