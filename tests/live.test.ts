import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RailNode } from '../src/core/types';
import * as d from '../src/feeds/decode';
import { finder } from '../src/feeds/stations';
import { answer } from '../worker/index';

/** Reads every live source for real: LIVE=1 npx vitest run tests/live.test.ts */
const nodes = (JSON.parse(readFileSync(new URL('../public/data/rail.json', import.meta.url), 'utf8')) as { nodes: RailNode[] }).nodes;
const find = finder(nodes);
const name = new Map(nodes.map((n) => [n.id, n.name]));
const json = async (u: string) => (await fetch(u)).json();
const bytes = async (u: string) => new Uint8Array(await (await fetch(u)).arrayBuffer());
const store = new Map<string, Response>();
const helper = async (p: string) => (await answer(new URL(`http://x/${p}`), { match: async (k) => store.get(k)?.clone(), put: async (k, r) => void store.set(k, r) }, { waitUntil: () => {} })).json();
const show = (id: string, e: d.FeedEvent[]) => {
  const closed = e.filter((x) => x.closed).length;
  const b = e.filter((x) => x.between);
  const lost = b.flatMap((x) => x.between!.flat()).filter((n) => !find(n));
  const some = e.slice(0, 4).map((x) => `   ${x.closed ? 'X' : '-'} ${x.hours}h ${x.between ? x.between.map((p) => p.map((n) => name.get(find(n) ?? '') ?? `?${n}`).join(' > ')).join(' | ') : x.at[0]?.map((v) => v.toFixed(3)).join()} :: ${x.text.slice(0, 110)}`);
  process.stderr.write(`${id}: ${e.length} events, ${closed} closed${b.length ? `, ${lost.length} unknown names: ${[...new Set(lost)].slice(0, 12).join('; ')}` : ''}\n${some.join('\n')}\n`);
  for (const x of e) {
    expect(x.id && x.text && x.hours > 0 && (x.at.length || x.between?.length)).toBeTruthy();
    for (const [a, o] of x.at) expect(a > 27 && a < 72 && o > -32 && o < 45).toBe(true);
  }
};

describe.runIf(process.env.LIVE)('live sources', () => {
  const list: [string, () => Promise<d.FeedEvent[]>][] = [
    ['irail', async () => d.irail(await json('https://api.irail.be/v1/disturbances?format=json&lang=en'))],
    ['ns', async () => (await helper('ns')).events],
    ['sncf', async () => d.sncf(await bytes('https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates'), await bytes('https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-service-alerts'), (x) => !!find(x))],
    ['gipod', async () => d.gipod(await json('https://geo.api.vlaanderen.be/GIPOD/ogc/features/v1/collections/HINDER/items?f=json&limit=400&bbox=3.69,51.02,3.76,51.08'))],
    ['brussels', async () => d.brussels(await json('https://data.mobility.brussels/geoserver/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=bm_traffic:events&outputFormat=application/json&srsName=EPSG:4326'))],
    ['ndw', async () => (await helper('ndw')).events],
    ['autobahn', async () => d.autobahn(await json('https://verkehr.autobahn.de/o/autobahn/A1/services/roadworks'))],
    ['paris', async () => d.paris(await json('https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/chantiers-perturbants/records?limit=100'))],
    ['dir', async () => (await helper('dir')).events],
    ['dgt', async () => (await helper('dgt')).events],
    ['tfl', async () => d.tfl(await json('https://api.tfl.gov.uk/Road/all/Disruption'))],
  ];
  it.concurrent.each(list)('%s', async (id, get) => {
    const e = await get();
    expect(Array.isArray(e), JSON.stringify(e)).toBe(true);
    show(id, e);
  }, 40_000);
  it.concurrent('weather', async () => {
    const w = d.meteo(await json('https://api.open-meteo.com/v1/forecast?latitude=50.9,40.5&longitude=4.5,-3.6&current=temperature_2m,wind_speed_10m,wind_gusts_10m,snowfall,visibility,weather_code'), ['BRU', 'MAD']);
    const m = d.metar(await helper('metar?ids=EBBR,LEMD'), w, new Map([['EBBR', 'BRU'], ['LEMD', 'MAD']]));
    process.stderr.write(`weather: ${JSON.stringify(w)}\n     metar ${JSON.stringify(m)}\n`);
    expect(Object.keys(m).sort()).toEqual(['BRU', 'MAD']);
  }, 40_000);
});
