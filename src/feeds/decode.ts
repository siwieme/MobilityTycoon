import type { Weather } from '../core/types';
import { decode } from './gtfsrt.ts';

/** A real report, before station names are looked up. */
export interface FeedEvent {
  id: string;
  src: 'trains' | 'roads';
  text: string;
  closed: boolean;
  hours: number;
  /** places along it, [lat, lon] */
  at: [number, number][];
  /** or: pairs of station names, or UIC numbers. One name means the station itself. */
  between?: string[][];
}
type At = [number, number];
const HOUR = 3600e3;

/** Game hours a report lasts: what is left of it, within what is fun to play. */
const span = (end: number, now: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, end > now ? (end - now) / HOUR : hi)));
const clean = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 280);
/** Active now, or starting within half a day. */
const active = (from: number, to: number, now: number) => (!from || from < now + 12 * HOUR) && (!to || to > now);
const time = (s: unknown) => (typeof s === 'string' && s ? Date.parse(s) || 0 : 0);
/** At most `max` points, spread evenly. */
const thin = (p: At[], max = 24): At[] => (p.length <= max ? p : Array.from({ length: max }, (_, i) => p[Math.round((i * (p.length - 1)) / (max - 1))]));
const inEurope = ([a, o]: At) => a > 27 && a < 72 && o > -32 && o < 45;

/** All corner points of a GeoJSON shape. */
function corners(g: unknown): At[] {
  const out: At[] = [];
  const walk = (c: unknown) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') out.push([c[1] as number, c[0]]);
    else c.forEach(walk);
  };
  const shape = g as { geometry?: unknown; coordinates?: unknown } | null;
  walk((shape?.geometry as { coordinates?: unknown } | undefined)?.coordinates ?? shape?.coordinates);
  return thin(out.filter(inEurope), 12);
}

// ------------------------------------------------------------------ trains

/** "between A and B", in the texts of NS and iRail. */
const between = (s: string) => [...s.replace(/\bSt\. /g, 'St ').matchAll(/between ([A-Z][^.,;:]*?) and ([A-Z][^.,;:]*?)(?= (?:no|far|fewer|buses|the|a|there|and|is|are|due|has|from|until|on|because)\b|[.,;:]|$)/g)].map((m) => [m[1], m[2]]);
const STOPPED = /buses are running|no trains|no train traffic|interrupted|suspended|not possible|train traffic is stopped|bus(?:es)? replace/i;

/** Works "during the weekend of 6-7/02" are listed weeks ahead: only count them on their days. */
function onDates(text: string, now: number): boolean {
  const t = new Date(now);
  let any = false;
  for (const m of text.matchAll(/((?:\d{1,2}(?:\s?-\s?\d{1,2})?(?:\s?(?:,|and|&|to|until)\s?)?)+)\/(\d{1,2})\b/g)) {
    any = true;
    const month = Number(m[2]) - 1;
    const year = t.getUTCFullYear() + (month < t.getUTCMonth() - 6 ? 1 : month > t.getUTCMonth() + 6 ? -1 : 0);
    for (const r of m[1].matchAll(/(\d{1,2})(?:\s?-\s?(\d{1,2}))?/g)) {
      const [a, b] = [Date.UTC(year, month, Number(r[1])), Date.UTC(year, month, Number(r[2] ?? r[1]) + 1)];
      if (now > a - 12 * HOUR && now < b) return true;
    }
  }
  return !any;
}

export function irail(json: { disturbance?: { id: string; title: string; description: string; type: string; timestamp: string; link?: string }[] }, now = Date.now()): FeedEvent[] {
  return (json.disturbance ?? []).flatMap((d) => {
    const names = d.title.split(':')[0].split(/ [-–] /).map((x) => x.trim()).filter(Boolean);
    const pairs = between(d.description);
    const list = pairs.length ? pairs : names.length ? [names.slice(0, 2)] : [];
    if (!list.length) return [];
    const planned = d.type === 'planned';
    const key = /messageID=(\d+)/.exec(d.link ?? '')?.[1] ?? `${d.timestamp}-${d.title}`;
    if (planned && !onDates(d.description, now)) return [];
    if (!planned && now - Number(d.timestamp) * 1000 > 24 * HOUR) return [];
    return [{ id: `irail-${key}`, src: 'trains' as const, text: clean(`${d.title}. ${d.description}`), closed: STOPPED.test(d.description), hours: planned ? 8 : 3, at: [], between: list }];
  });
}

export function ovapi(buf: Uint8Array, now = Date.now()): FeedEvent[] {
  return decode(buf, { alerts: true }).alerts.flatMap((a) => {
    // "I+" are the reports about trains; the others are about buses and trams of other companies
    if (!a.id.startsWith('I+') || /international schedule/i.test(a.text)) return [];
    const p = a.periods.find(([f, t]) => active(f * 1000, t * 1000, now));
    const pairs = between(a.text);
    const via = /from, via and to ([A-Z][^.,;:]*?) (?:fewer|buses|no|far|there|the)\b/.exec(a.text.replace(/\bSt\. /g, 'St '));
    if (!p || (!pairs.length && !via)) return [];
    return [{ id: `ns-${a.id}`, src: 'trains' as const, text: clean(a.text || a.head), closed: STOPPED.test(a.text), hours: span(p[1] * 1000, now, 2, 10), at: [], between: pairs.length ? pairs : [[via![1]]] }];
  });
}

/** SNCF reports single trains, so stretches with several late or cancelled ones become one event. */
export function sncf(updates: Uint8Array, alerts: Uint8Array | null, known: (uic: string) => boolean = () => true, now = Date.now()): FeedEvent[] {
  const why = new Map<string, string>();
  if (alerts) for (const a of decode(alerts, { alerts: true }).alerts) if (a.cause !== 9 && !/booked|purchase|complet\b|v[ée]lo|bike|platform|quai/i.test(`${a.head} ${a.text}`)) for (const i of a.informed) if (i.trip && !why.has(i.trip)) why.set(i.trip, a.text || a.head);
  const uic = (s: string) => /(\d{7})\d$/.exec(s)?.[1];
  const legs = new Map<string, { n: number; stop: number; text: string }>();
  for (const t of decode(updates, { trips: true }).trips) {
    const off = t.cancelled || t.skipped.length > 0;
    if (!off && t.delay < 900) continue;
    const stops = (t.cancelled || !t.skipped.length ? t.stops : t.stops.filter((_, i) => t.skipped.includes(t.stops[i]) || t.skipped.includes(t.stops[i + 1]) || t.skipped.includes(t.stops[i - 1]))).map(uic).filter((x) => x && known(x));
    for (let i = 1; i < stops.length; i++) {
      const [a, b] = [stops[i - 1], stops[i]];
      if (!a || !b || a === b) continue;
      const k = a < b ? `${a}/${b}` : `${b}/${a}`;
      const x = legs.get(k) ?? { n: 0, stop: 0, text: '' };
      x.n++;
      if (off) x.stop++;
      x.text ||= why.get(/^OCESN\d+F/.exec(t.trip)?.[0] ?? '') ?? '';
      legs.set(k, x);
    }
  }
  const day = new Date(now).toISOString().slice(0, 10);
  return [...legs].sort((a, b) => b[1].stop - a[1].stop || b[1].n - a[1].n).slice(0, 80).map(([k, x]) => ({
    id: `sncf-${day}-${k}`, src: 'trains' as const, text: clean(x.text) || (x.stop ? 'Trains supprimés' : 'Trains retardés'), closed: x.stop >= 3, hours: x.stop ? 4 : 2, at: [], between: [k.split('/')],
  }));
}

// ------------------------------------------------------------------ roads

interface Fc {
  features?: { id?: string; geometry: unknown; properties: Record<string, unknown> }[];
}
export function gipod(json: Fc, now = Date.now()): FeedEvent[] {
  return (json.features ?? []).flatMap((f) => {
    const p = f.properties;
    const [from, to] = [time(p.HindranceStart ?? p.StartDate ?? p.Start), time(p.HindranceEnd ?? p.EndDate ?? p.End)];
    const at = corners(f.geometry);
    if (!at.length || !active(from, to, now)) return [];
    const what = String(p.Consequences ?? '');
    const text = clean(['Wegenwerken', what, p.HindranceOwner].filter(Boolean).join('. '));
    return [{ id: `gipod-${p.HindranceGipodId ?? f.id}`, src: 'roads' as const, text, closed: /geen doorgang|afgesloten|onderbroken/i.test(what) && !/fiets|voetg/i.test(what), hours: span(to, now, 8, 60), at }];
  });
}
export function brussels(json: Fc, now = Date.now()): FeedEvent[] {
  return (json.features ?? []).flatMap((f) => {
    const p = f.properties;
    const at = corners(f.geometry);
    if (!at.length || !p.is_active || !active(time(p.start_time), time(p.end_time), now)) return [];
    const what = String(p.consequences_nl ?? '');
    return [{ id: `bxl-${p.fid}-${String(p.start_time).slice(0, 10)}`, src: 'roads' as const, text: clean(`${p.location_nl} / ${p.location_fr}: ${p.type_nl}. ${what}`), closed: /(weg|rijrichtingen) afgesloten|volledig/i.test(what), hours: span(time(p.end_time), now, 8, 60), at }];
  });
}
export function paris(json: { results?: Record<string, unknown>[] }, now = Date.now()): FeedEvent[] {
  return (json.results ?? []).flatMap((p) => {
    const at = corners(p.geo_shape);
    if (!at.length || !active(time(p.date_debut), time(p.date_fin), now)) return [];
    const text = [p.voie, String(p.objet ?? 'Travaux').replace(/_/g, ' ').toLowerCase(), p.impact_circulation_detail].filter(Boolean).join('. ');
    return [{ id: `paris-${p.identifiant}`, src: 'roads' as const, text: clean(text), closed: /BARRAGE|FERM/i.test(String(p.impact_circulation ?? '')), hours: span(time(p.date_fin), now, 8, 60), at }];
  });
}
export function tfl(json: Record<string, unknown>[], now = Date.now()): FeedEvent[] {
  return json.flatMap((p) => {
    const m = /\[(-?[\d.]+),\s*(-?[\d.]+)\]/.exec(String(p.point ?? ''));
    if (!m || !active(time(p.startDateTime), time(p.endDateTime), now)) return [];
    const at = corners(p.geography);
    return [{ id: `tfl-${p.id}`, src: 'roads' as const, text: clean(`${p.comments ?? p.location}`), closed: p.hasClosures === true || /road is closed/i.test(String(p.comments ?? '')), hours: span(time(p.endDateTime), now, 6, 48), at: at.length ? at : [[Number(m[2]), Number(m[1])] as At] }];
  });
}
export function autobahn(json: { roadworks?: AutobahnItem[]; closure?: AutobahnItem[] }): FeedEvent[] {
  return [...(json.closure ?? []).map((x) => ({ x, c: true })), ...(json.roadworks ?? []).map((x) => ({ x, c: false }))].flatMap(({ x, c }) => {
    if (x.future) return [];
    const at = x.geometry ? corners(x.geometry) : [];
    const e = String(x.extent ?? '').split(',').map(Number);
    const ends: At[] = e.length === 4 && e.every(Number.isFinite) ? [[e[0], e[1]], [e[2], e[3]]] : [];
    const p: At = [Number(x.coordinate?.lat), Number(x.coordinate?.long)];
    const pts = (at.length ? at : ends.length ? ends : [p]).filter(inEurope);
    return pts.length ? [{ id: `ab-${x.identifier.slice(0, 80)}`, src: 'roads' as const, text: clean(`${x.title}. ${x.subtitle ?? ''}`), closed: c || String(x.isBlocked) === 'true', hours: 24, at: pts }] : [];
  });
}
interface AutobahnItem {
  identifier: string;
  title: string;
  subtitle?: string;
  isBlocked?: string | boolean;
  future?: boolean;
  extent?: string;
  coordinate?: { lat: number | string; long: number | string };
  geometry?: unknown;
}

/** DATEX II, the European format of national road centres (Netherlands, Spain, France). */
export function datex(xml: string, name: string, now = Date.now()): FeedEvent[] {
  const out: FeedEvent[] = [];
  for (const m of xml.matchAll(/<(?:\w+:)?situationRecord\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?situationRecord>/g)) {
    const [, head, r] = m;
    const type = /type="(?:\w+:)?(\w+)"/.exec(head)?.[1] ?? '';
    if (!/^(RoadOrCarriagewayOrLaneManagement|MaintenanceWorks|ConstructionWorks|GeneralObstruction|VehicleObstruction|EnvironmentalObstruction)$/.test(type)) continue;
    const get = (tag: string) => new RegExp(`<(?:\\w+:)?${tag}>([^<]+)<`).exec(r)?.[1] ?? '';
    const what = get('roadOrCarriagewayOrLaneManagementType');
    if (/weightRestriction|Allowed|closedPermanentlyForTheWinter/.test(what) || get('probabilityOfOccurrence') === 'riskOf') continue;
    const end = time(get('overallEndTime'));
    if (!active(time(get('overallStartTime')), end, now)) continue;
    const at: At[] = [];
    for (const p of r.matchAll(/<(?:\w+:)?posList[^>]*>([^<]+)</g)) {
      const v = p[1].trim().split(/\s+/).map(Number);
      for (let i = 1; i < v.length; i += 2) at.push([v[i - 1], v[i]]);
    }
    if (!at.length) for (const p of r.matchAll(/<(?:\w+:)?latitude>([^<]+)<\/(?:\w+:)?latitude>\s*<(?:\w+:)?longitude>([^<]+)</g)) at.push([Number(p[1]), Number(p[2])]);
    const pts = thin(at.filter(inEurope));
    if (!pts.length) continue;
    const road = get('roadName') || get('roadNumber');
    const note = [...r.matchAll(/<(?:\w+:)?generalPublicComment>[\s\S]*?<(?:\w+:)?value[^>]*>([^<]+)</g)].map((x) => x[1]).filter((x) => !/^Point particulier/.test(x))[0] ?? '';
    const kind = (what || get('roadMaintenanceType') || get('causeType') || type).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    out.push({ id: `${name}-${/id="([^"]+)"/.exec(head)?.[1]}`, src: 'roads', text: clean([road, kind, note].filter(Boolean).join('. ')), closed: /^(roadClosed|carriagewayClosures)$/.test(what), hours: span(end, now, 6, 48), at: pts });
  }
  return out;
}

// ------------------------------------------------------------------ weather

export interface MeteoNow {
  temperature_2m: number;
  wind_speed_10m: number;
  wind_gusts_10m: number;
  snowfall: number;
  visibility: number;
  weather_code: number;
}
export function meteo(json: { current: MeteoNow } | { current: MeteoNow }[], ids: string[]): Record<string, Weather> {
  const list = Array.isArray(json) ? json : [json];
  return Object.fromEntries(list.flatMap((x, i) => (ids[i] && x.current ? [[ids[i], {
    // snowfall is per quarter of an hour
    wind: x.current.wind_speed_10m, gust: x.current.wind_gusts_10m, vis: Math.min(10, (x.current.visibility ?? 10_000) / 1000), snow: x.current.snowfall * 4, storm: x.current.weather_code >= 95, temp: x.current.temperature_2m,
  }]] : [])));
}
interface Metar {
  icaoId: string;
  temp?: number | null;
  wspd?: number | null;
  wgst?: number | null;
  visib?: string | number | null;
  wxString?: string | null;
}
/** Observations of the airports themselves; knots and miles become km/h and km. */
export function metar(json: Metar[], base: Record<string, Weather>, idOf: Map<string, string>): Record<string, Weather> {
  const out = { ...base };
  for (const m of json) {
    const id = idOf.get(m.icaoId);
    if (!id || m.wspd == null) continue;
    const wx = m.wxString ?? '';
    const miles = parseFloat(String(m.visib ?? '6'));
    const snow = /SN/.test(wx) ? (/\+SN/.test(wx) ? 3.2 : /-SN/.test(wx) ? 0.3 : 1) : 0;
    out[id] = { wind: m.wspd * 1.852, gust: (m.wgst ?? m.wspd * 1.25) * 1.852, vis: Number.isFinite(miles) ? Math.min(10, miles * 1.609) : 10, snow, storm: /TS/.test(wx), temp: m.temp ?? base[id]?.temp ?? 10 };
  }
  return out;
}
