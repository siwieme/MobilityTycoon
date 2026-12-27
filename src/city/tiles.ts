import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

/** One map tile reduced to what the game needs. Coordinates are [lon, lat]. */
export interface TileData {
  z: number;
  roads: { cls: string; name: string; pts: [number, number][] }[];
  trams: [number, number][][];
  /** streets under construction right now */
  works: [number, number][][];
  stops: { name: string; tram: boolean; p: [number, number] }[];
  /** building floor space: homes and workplaces, in people */
  blocks: { p: [number, number]; pop: number; jobs: number }[];
  names: { name: string; pts: [number, number][] }[];
}

const TILEJSON = 'https://tiles.openfreemap.org/planet';
/** m² of floor space per resident, corridors, shops and empty homes included */
const HOME_M2 = 78;
const JOBS: Record<string, number> = {
  school: 320, college: 900, hospital: 1400, office: 60, shop: 22, grocery: 60, clothing_store: 25, town_hall: 260, library: 160, stadium: 700, museum: 220,
  theatre: 160, cinema: 180, attraction: 140, lodging: 60, restaurant: 26, bar: 22, cafe: 18, fast_food: 20, bank: 25, police: 60, swimming_pool: 120, sports_centre: 120, music: 60, art_gallery: 40,
};

let template: Promise<string> | null = null;
function url(): Promise<string> {
  template ??= fetch(TILEJSON)
    .then((r) => r.json())
    .then((j: { tiles: string[] }) => j.tiles[0])
    .catch((e) => {
      template = null;
      throw e;
    });
  return template;
}

const cache = new Map<string, Promise<TileData>>();
const LIMIT = 260;

export const tileX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;
export const tileY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

export function loadTile(z: number, x: number, y: number): Promise<TileData> {
  const k = `${z}/${x}/${y}`;
  let p = cache.get(k);
  if (!p) {
    p = url()
      .then((t) => fetch(t.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`)))
      .then(async (r) => {
        if (r.status === 204 || r.status === 404) return empty(z);
        if (!r.ok) throw new Error(`tile ${r.status}`);
        return decode(new Uint8Array(await r.arrayBuffer()), z, x, y);
      })
      .catch((e) => {
        cache.delete(k);
        throw e;
      });
    cache.set(k, p);
    if (cache.size > LIMIT) cache.delete(cache.keys().next().value!);
  }
  return p;
}

const empty = (z: number): TileData => ({ z, roads: [], trams: [], works: [], stops: [], blocks: [], names: [] });

export function decode(buf: Uint8Array, z: number, x: number, y: number): TileData {
  const out = empty(z);
  if (!buf.length) return out;
  const t = new VectorTile(new PbfReader(buf));
  const n = 2 ** z;
  const conv = (ext: number) => (p: { x: number; y: number }): [number, number] => {
    const lon = ((x + p.x / ext) / n) * 360 - 180;
    const m = Math.PI * (1 - (2 * (y + p.y / ext)) / n);
    return [Math.round(lon * 1e6) / 1e6, Math.round(((Math.atan(Math.sinh(m)) * 180) / Math.PI) * 1e6) / 1e6];
  };
  const tr = t.layers.transportation;
  if (tr) {
    const c = conv(tr.extent);
    for (let i = 0; i < tr.length; i++) {
      const f = tr.feature(i);
      if (f.type !== 2) continue;
      const cls = String(f.properties.class ?? '');
      const sub = String(f.properties.subclass ?? '');
      const lines = f.loadGeometry().map((l) => l.map(c)).filter((l) => l.length > 1);
      if (cls === 'transit' || cls === 'rail') {
        if (sub === 'tram' || sub === 'light_rail') out.trams.push(...lines);
      } else if (cls.endsWith('_construction')) {
        if (cls !== 'path_construction' && cls !== 'track_construction') out.works.push(...lines);
      } else if (cls === 'path' || cls === 'track' || cls === 'pier' || cls === 'ferry' || cls === 'raceway') {
        // pedestrian shopping streets often carry buses and trams in European cities
        if (sub === 'pedestrian') for (const pts of lines) out.roads.push({ cls: 'pedestrian', name: '', pts });
      } else for (const pts of lines) out.roads.push({ cls, name: '', pts });
    }
  }
  const tn = t.layers.transportation_name;
  if (tn && z >= 14) {
    const c = conv(tn.extent);
    for (let i = 0; i < tn.length; i++) {
      const f = tn.feature(i);
      const name = String(f.properties.name ?? '');
      if (name && f.type === 2) for (const l of f.loadGeometry()) out.names.push({ name, pts: l.map(c) });
    }
  }
  const poi = t.layers.poi;
  if (poi && z >= 14) {
    const c = conv(poi.extent);
    for (let i = 0; i < poi.length; i++) {
      const f = poi.feature(i);
      const g = f.loadGeometry()[0]?.[0];
      if (!g || g.x < 0 || g.y < 0 || g.x >= poi.extent || g.y >= poi.extent) continue;
      const sub = String(f.properties.subclass ?? '');
      const cls = String(f.properties.class ?? '');
      if (sub === 'bus_stop' || sub === 'tram_stop' || sub === 'bus_station') out.stops.push({ name: String(f.properties.name ?? ''), tram: sub === 'tram_stop', p: c(g) });
      const j = JOBS[sub] ?? JOBS[cls];
      if (j) out.blocks.push({ p: c(g), pop: 0, jobs: j });
    }
  }
  const b = t.layers.building;
  if (b && z >= 14) {
    const c = conv(b.extent);
    const lat = c({ x: b.extent / 2, y: b.extent / 2 })[1];
    const m = (40075016 * Math.cos((lat * Math.PI) / 180)) / n / b.extent;
    for (let i = 0; i < b.length; i++) {
      const f = b.feature(i);
      const h = Number(f.properties.render_height ?? 6) || 6;
      for (const ring of f.loadGeometry()) {
        let a = 0;
        let cx = 0;
        let cy = 0;
        for (let k = 0; k < ring.length; k++) {
          const p = ring[k];
          const q = ring[(k + 1) % ring.length];
          a += p.x * q.y - q.x * p.y;
          cx += p.x;
          cy += p.y;
        }
        cx /= ring.length;
        cy /= ring.length;
        // the tile edge cuts buildings in two; the one whose centre is inside counts it
        if (cx < 0 || cy < 0 || cx >= b.extent || cy >= b.extent) continue;
        const area = (a / 2) * m * m;
        const floors = Math.max(1, Math.round(h / 3.2));
        const at = c({ x: cx, y: cy });
        // holes have a negative area and take floor space away again
        if (area > 2600 && floors <= 4) out.blocks.push({ p: at, pop: 0, jobs: (area * Math.min(floors, 2)) / 110 });
        else if (Math.abs(area) > 25) out.blocks.push({ p: at, pop: (area * floors) / HOME_M2, jobs: (area * floors) / HOME_M2 / 9 });
      }
    }
  }
  return out;
}

/** All tiles covering a box, a few at a time. */
export async function loadBox(w: number, s: number, e: number, n: number, z: number): Promise<TileData[]> {
  const jobs: [number, number][] = [];
  for (let x = Math.floor(tileX(w, z)); x <= Math.floor(tileX(e, z)); x++) for (let y = Math.floor(tileY(n, z)); y <= Math.floor(tileY(s, z)); y++) jobs.push([x, y]);
  const out: TileData[] = [];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let j = jobs.pop(); j; j = jobs.pop()) out.push(await loadTile(z, j[0], j[1]));
    }),
  );
  return out;
}
export const boxTiles = (w: number, s: number, e: number, n: number, z: number) =>
  (Math.floor(tileX(e, z)) - Math.floor(tileX(w, z)) + 1) * (Math.floor(tileY(s, z)) - Math.floor(tileY(n, z)) + 1);
