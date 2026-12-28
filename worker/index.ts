import { datex, ovapi, type FeedEvent } from '../src/feeds/decode.ts';

/**
 * Reads the live feeds a browser is not allowed to open itself, keeps the useful part, and caches it.
 *   GET /ns  /ndw  /dgt  /dir   -> { events }
 *   GET /metar?ids=EBBR,EHAM    -> airport reports
 */
const UA = { 'User-Agent': 'transit-game-feeds/1.0' };
const get = async (url: string) => {
  const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`source answered ${r.status}`);
  return r;
};
const SOURCES: Record<string, () => Promise<FeedEvent[]>> = {
  ns: async () => ovapi(new Uint8Array(await (await get('https://gtfs.ovapi.nl/nl/alerts.pb')).arrayBuffer())),
  ndw: async () => {
    const r = await get('https://opendata.ndw.nu/tijdelijke_verkeersmaatregelen_afsluitingen.xml.gz');
    return datex(await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).text(), 'ndw');
  },
  dgt: async () => datex(await (await get('https://nap.dgt.es/datex2/v3/dgt/SituationPublication/datex2_v36.xml')).text(), 'dgt'),
  dir: async () => datex(await (await get('https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/Evenementiel-DIR/grt/RRN/content.xml')).text(), 'dir'),
};

interface Store {
  match(k: string): Promise<Response | undefined>;
  put(k: string, r: Response): Promise<void>;
}
interface Ctx {
  waitUntil(p: Promise<unknown>): void;
}
const FRESH = 5 * 60_000;
/** after a failure the source gets this much rest */
const REST = 2 * 60_000;

export async function answer(url: URL, store: Store, ctx: Ctx): Promise<Response> {
  const name = url.pathname.split('/').filter(Boolean).pop() ?? '';
  let load: () => Promise<unknown>;
  let key = `https://feeds.cache/${name}`;
  if (name in SOURCES && Object.hasOwn(SOURCES, name)) load = async () => ({ events: await SOURCES[name]() });
  else if (name === 'metar') {
    const ids = [...new Set((url.searchParams.get('ids') ?? '').split(','))].filter((x) => /^[A-Z]{4}$/.test(x)).sort().slice(0, 60);
    if (!ids.length) return reply({ error: 'no airports' }, 400);
    key += `?${ids.join()}`;
    load = async () => (await get(`https://aviationweather.gov/api/data/metar?format=json&ids=${ids.join()}`)).json();
  } else return reply({ error: 'unknown feed' }, 404);

  const old = await store.match(key);
  if (old && Date.now() - Number(old.headers.get('x-at')) < FRESH) return cors(old);
  const failed = await store.match(`${key}${key.includes('?') ? '&' : '?'}failed`);
  if (failed && Date.now() - Number(failed.headers.get('x-at')) < REST) return old ? cors(old) : reply({ error: 'resting' }, 503);
  try {
    const r = reply(await load(), 200);
    ctx.waitUntil(store.put(key, r.clone()));
    return r;
  } catch (e) {
    ctx.waitUntil(store.put(`${key}${key.includes('?') ? '&' : '?'}failed`, reply({}, 200)));
    // an old report is better than none
    return old ? cors(old) : reply({ error: e instanceof Error ? e.message : 'failed' }, 502);
  }
}
const HEAD = { 'Access-Control-Allow-Origin': '*' };
const reply = (x: unknown, status: number) => new Response(JSON.stringify(x), { status, headers: { ...HEAD, 'Content-Type': 'application/json', 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store', 'x-at': String(Date.now()) } });
const cors = (r: Response) => new Response(r.body, { status: r.status, headers: { ...HEAD, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/**
 * Cloudflare's cache does nothing on some addresses, so each running copy also remembers by itself.
 * As plain text: a Response belongs to the request that made it and cannot be used in another one.
 */
const kept = new Map<string, { text: string; at: string }>();
export const remember = (cache: Store): Store => ({
  match: async (k) => {
    const x = kept.get(k);
    return x ? new Response(x.text, { headers: { 'x-at': x.at } }) : cache.match(k);
  },
  put: async (k, r) => {
    const x = { text: await r.text(), at: r.headers.get('x-at') ?? '0' };
    if (kept.size > 200) kept.clear();
    kept.set(k, x);
    await cache.put(k, new Response(x.text, { headers: r.headers }));
  },
});

export default {
  async fetch(req: Request, _env: unknown, ctx: Ctx): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEAD });
    if (req.method !== 'GET') return reply({ error: 'GET only' }, 405);
    return answer(new URL(req.url), remember((globalThis as unknown as { caches: { default: Store } }).caches.default), ctx);
  },
};
