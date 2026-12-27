import type { FeedEvent } from '../feeds/decode';
import { FEED_PROXY } from './config';
import { game } from './game.svelte.ts';
import type { LiveArea } from './protocol';
import type { SourceMode } from './types';

interface Row {
  id: string;
  name: string;
  state: 'wait' | 'ok' | 'bad' | 'off';
  n: number;
}
/** The live sources that matter for this network, and how they are doing. */
export const feeds = $state<{ list: Row[] }>({ list: [] });

const EVERY = 5 * 60_000;
type Kind = keyof typeof game.s.live;
type Box = [number, number, number, number];
interface Source {
  id: string;
  name: string;
  kind: Kind;
  /** cannot be read by a browser directly */
  helper?: boolean;
  /** does this network need it? */
  use: (a: LiveArea) => boolean;
  read: (a: LiveArea) => Promise<FeedEvent[]>;
}

const fetchOk = async (url: string) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(String(r.status));
  return r;
};
const json = async (url: string) => (await fetchOk(url)).json();
const bytes = async (url: string) => new Uint8Array(await (await fetchOk(url)).arrayBuffer());
const helper = async (id: string) => ((await json(`${FEED_PROXY}/${id}`)) as { events: FeedEvent[] }).events;
const dec = () => import('../feeds/decode');
const meets = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const roads = (a: LiveArea, box: Box) => a.boxes.some((x) => meets(x.box, box));
const inCc = (a: LiveArea, cc: string) => a.boxes.some((x) => x.cc.includes(cc));
const BRUSSELS: Box = [4.24, 50.76, 4.49, 50.92];
const PARIS: Box = [2.22, 48.81, 2.47, 48.91];
const LONDON: Box = [-0.52, 51.28, 0.34, 51.7];
const SNCF = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-';
const AB = 'https://verkehr.autobahn.de/o/autobahn/';
let abAreas: Record<string, Box> | null = null;

const SOURCES: Source[] = [
  { id: 'irail', name: 'iRail (BE)', kind: 'trains', use: (a) => a.rail.includes('BE'), read: async () => (await dec()).irail(await json('https://api.irail.be/v1/disturbances?format=json&lang=en')) },
  { id: 'ns', name: 'NS / OVapi (NL)', kind: 'trains', helper: true, use: (a) => a.rail.includes('NL'), read: () => helper('ns') },
  {
    id: 'sncf', name: 'SNCF (FR)', kind: 'trains', use: (a) => a.rail.includes('FR'),
    read: async () => {
      const [u, al] = await Promise.all([bytes(`${SNCF}trip-updates`), bytes(`${SNCF}service-alerts`).catch(() => null)]);
      const f = await stations();
      return (await dec()).sncf(u, al, (x) => !!f(x));
    },
  },
  {
    id: 'gipod', name: 'GIPOD (Vlaanderen)', kind: 'roads', use: (a) => inCc(a, 'BE'),
    read: async (a) => {
      const d = await dec();
      const list = await Promise.all(a.boxes.filter((x) => x.cc.includes('BE')).slice(0, 12).map((x) => json(`https://geo.api.vlaanderen.be/GIPOD/ogc/features/v1/collections/HINDER/items?f=json&limit=400&bbox=${x.box.map((v) => v.toFixed(4)).join()}`)));
      return list.flatMap((x) => d.gipod(x));
    },
  },
  { id: 'bxl', name: 'Brussels Mobility', kind: 'roads', use: (a) => roads(a, BRUSSELS), read: async () => (await dec()).brussels(await json('https://data.mobility.brussels/geoserver/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=bm_traffic:events&outputFormat=application/json&srsName=EPSG:4326')) },
  { id: 'ndw', name: 'NDW (NL)', kind: 'roads', helper: true, use: (a) => inCc(a, 'NL'), read: () => helper('ndw') },
  {
    id: 'autobahn', name: 'Autobahn (DE)', kind: 'roads', use: (a) => inCc(a, 'DE'),
    read: async (a) => {
      abAreas ??= (await json(`${import.meta.env.BASE_URL}data/autobahn.json`)) as Record<string, Box>;
      const size = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);
      const ours = a.boxes.filter((x) => x.cc.includes('DE')).map((x) => x.box);
      const near = Object.entries(abAreas).filter(([, b]) => ours.some((o) => meets(o, b))).sort((x, y) => size(x[1]) - size(y[1])).slice(0, 8);
      const d = await dec();
      const list = await Promise.all(near.flatMap(([r]) => ['roadworks', 'closure'].map((s) => json(`${AB}${r}/services/${s}`))));
      return list.flatMap((x) => d.autobahn(x));
    },
  },
  { id: 'paris', name: 'Ville de Paris', kind: 'roads', use: (a) => roads(a, PARIS), read: async () => (await dec()).paris(await json('https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/chantiers-perturbants/records?limit=100')) },
  { id: 'dir', name: 'Bison Futé (FR)', kind: 'roads', helper: true, use: (a) => inCc(a, 'FR'), read: () => helper('dir') },
  { id: 'dgt', name: 'DGT (ES)', kind: 'roads', helper: true, use: (a) => inCc(a, 'ES'), read: () => helper('dgt') },
  { id: 'tfl', name: 'Transport for London', kind: 'roads', use: (a) => roads(a, LONDON), read: async () => (await dec()).tfl(await json('https://api.tfl.gov.uk/Road/all/Disruption')) },
];

let find: ((name: string) => string | null) | null = null;
const stations = async () => (find ??= (await import('../feeds/stations')).finder(game.nodes.values()));
/** Look up station names; a report about places we do not know is dropped. */
async function locate(e: FeedEvent[]): Promise<FeedEvent[]> {
  const f = await stations();
  return e.flatMap((x) => {
    if (!x.between) return [x];
    const ids = x.between.map((p) => p.map((n) => f(n))).filter((p): p is string[] => p.every((id) => !!id) && (p.length === 1 || p[0] !== p[1]));
    return ids.length ? [{ ...x, between: ids }] : [];
  });
}

async function weather(ids: string[]) {
  const d = await dec();
  const ap = ids.slice(0, 80).map((id) => game.airports.get(id)!).filter(Boolean);
  const q = (f: (a: (typeof ap)[number]) => number) => ap.map((a) => f(a).toFixed(2)).join();
  let w = d.meteo(await json(`https://api.open-meteo.com/v1/forecast?latitude=${q((a) => a.lat)}&longitude=${q((a) => a.lon)}&current=temperature_2m,wind_speed_10m,wind_gusts_10m,snowfall,visibility,weather_code`), ap.map((a) => a.id));
  // reports of the airports themselves are better where we can get them
  if (FEED_PROXY) {
    const icao = new Map(ap.map((a) => [a.icao, a.id]));
    try {
      w = d.metar(await json(`${FEED_PROXY}/metar?ids=${[...icao.keys()].join()}`), w, icao);
    } catch {
      /* the forecast model will do */
    }
  }
  return w;
}

let busy = false;
let again = false;
let last = 0;
let mark = '';

/** Read all sources this network needs. One that fails leaves the others alone. */
export async function pollNow() {
  if (game.phase !== 'play') return;
  if (busy) return void (again = true);
  busy = true;
  last = Date.now();
  try {
    const live = game.s.live as Record<Kind, SourceMode>;
    const a = await game.call('area');
    const list = SOURCES.filter((x) => live[x.kind] === 'live' && x.use(a));
    const wx = live.weather === 'live' && a.airports.length > 0;
    feeds.list = [...list.map((x) => ({ id: x.id, name: x.name, state: x.helper && !FEED_PROXY ? ('off' as const) : ('wait' as const), n: 0 })), ...(wx ? [{ id: 'weather', name: 'Open-Meteo / METAR', state: 'wait' as const, n: 0 }] : [])];
    const done = (id: string, state: Row['state'], n = 0) => {
      const r = feeds.list.find((x) => x.id === id);
      if (r) Object.assign(r, { state, n });
    };
    const got = await Promise.all([
      ...list.filter((x) => !x.helper || FEED_PROXY).map(async (x) => {
        try {
          const e = await locate(await x.read(a));
          done(x.id, 'ok', e.length);
          return e;
        } catch {
          done(x.id, 'bad');
          return [];
        }
      }),
      (async () => {
        if (wx) try {
          const w = await weather(a.airports);
          await game.call('weather', w);
          done('weather', 'ok', Object.keys(w).length);
        } catch {
          done('weather', 'bad');
        }
        return [];
      })(),
    ]);
    if (game.phase === 'play') await game.call('live', got.flat());
  } catch {
    /* the simulation was closed meanwhile */
  } finally {
    busy = false;
    if (again) {
      again = false;
      void pollNow();
    }
  }
}

/** Every five minutes, and soon after the network or the settings change. */
export function startFeeds(): () => void {
  const t = setInterval(() => {
    if (game.phase !== 'play' || document.hidden || !Object.values(game.s.live).includes('live')) return;
    const m = `${game.s.company.name}/${game.net.lines.map((l) => `${l.id}${l.legs.length}`).join()}/${Object.values(game.s.live).join()}`;
    if (m !== mark ? Date.now() - last > 4000 : Date.now() - last > EVERY) {
      mark = m;
      void pollNow();
    }
  }, 2000);
  return () => clearInterval(t);
}
