import { decodeLine, haversineKm } from './geo';
import type { DisruptionInfo, HostEvent, LineView, NetView, Slim, Tick } from './protocol';
import { AUTO, save } from './save';
import type { Airport, CityStop, GameData, GameState, LngLat, Mode, RailNode, RoadLeg, VehicleType } from './types';
import type { Api } from '../sim/host';
import type { Draft, Forecast, Quote } from '../sim/actions';
import { DEFAULT_PLAN } from '../sim/schedule';
import { COUNTRIES, LINE_COLORS } from './config';
import { t } from './i18n.svelte.ts';

type Fn = keyof Api;
type Ret<K extends Fn> = Awaited<ReturnType<Api[K]>>;

export type Panel = null | 'lines' | 'fleet' | 'shop' | 'build' | 'finance' | 'alerts' | 'career' | 'settings' | 'editor' | 'line' | 'place' | 'vehicle' | 'credits';
export interface Sprite {
  w: number;
  h: number;
  sides: ('left' | 'right')[];
}
export interface Credit {
  id: string;
  name: string;
  by: string;
  lic: string;
  licUrl: string;
  page: string;
}
export interface RailGhost {
  rail: [number, 0 | 1, LngLat, LngLat][];
  km: number;
  min: number;
}

const BASE = import.meta.env.BASE_URL;
const json = async <T>(f: string): Promise<T> => {
  const r = await fetch(`${BASE}data/${f}`);
  if (!r.ok) throw new Error(`${f}: ${r.status}`);
  return r.json() as Promise<T>;
};

/** Everything the interface shows, plus the line to the simulation worker. */
class Game {
  phase = $state<'loading' | 'menu' | 'play' | 'error'>('loading');
  loadError = $state('');
  data!: GameData;
  sprites: Record<string, Sprite> = {};
  credits: Credit[] = [];
  types = new Map<string, VehicleType>();
  nodes = new Map<string, RailNode>();
  airports = new Map<string, Airport>();
  geom = new Map<number, LngLat[]>();
  geomVersion = $state(0);

  s = $state.raw<Slim>(null as unknown as Slim);
  net = $state.raw<NetView>({ version: 0, lines: [] });
  tick: Tick = { min: 0, speed: 0, veh: [], lineIds: [] };
  tickAt = 0;
  speed = $state(0);
  min = $state(0);

  panel = $state<Panel>(null);
  lineId = $state<string | null>(null);
  placeId = $state<string | null>(null);
  vehicleId = $state<string | null>(null);
  shopMode = $state<Mode>('train');
  /** the disruption shown in the middle of the screen */
  alert = $state<string | null>(null);
  /** the disruption panel asks for this one to be opened */
  toasts = $state<{ id: number; text: string; tone: 'good' | 'bad' | 'info' }[]>([]);
  tutorial = $state(0);

  // the line being drawn
  draft = $state<Draft | null>(null);
  ghosts = $state.raw<(RailGhost | null)[]>([]);
  forecast = $state.raw<Forecast | null>(null);
  quote = $state.raw<Quote | null>(null);
  autoCount = $state(true);
  /** the timetable follows demand until the player changes it */
  autoPlan = $state(true);
  busy = $state(0);
  /** show today's residents and jobs on the map */
  heat = $state(false);
  networkOn = $state(true);
  /** choosing two stations for an infrastructure project */
  picking = $state<string[] | null>(null);
  flyTo: (at: LngLat, zoom?: number) => void = () => {};
  fit: (pts: LngLat[]) => void = () => {};
  /** like fit, but leaves the map alone when all of it is already in good view */
  reveal: (pts: LngLat[]) => void = () => {};

  private worker!: Worker;
  private seq = 1;
  private wait = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();

  lineById = $derived(new Map(this.net.lines.map((l) => [l.id, l] as [string, LineView])));

  async boot() {
    try {
      this.worker = new Worker(new URL('../sim/host.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => this.receive(e.data as { id?: number; value?: unknown; error?: string } & Partial<HostEvent>);
      const [rail, airports, airpairs, cities, vehicles, sprites, credits] = await Promise.all([
        json<GameData['rail']>('rail.json'), json<Airport[]>('airports.json'), json<GameData['airpairs']>('airpairs.json'), json<GameData['cities']>('cities.json'),
        json<VehicleType[]>('vehicles.json'), json<Record<string, Sprite>>('sprites.json'), json<Credit[]>('credits.json'),
      ]);
      this.data = { rail, airports, airpairs, cities, vehicles };
      this.sprites = sprites;
      this.credits = credits;
      for (const v of vehicles) this.types.set(v.id, v);
      for (const n of rail.nodes) this.nodes.set(n.id, n);
      for (const a of airports) this.airports.set(a.id, a);
      await this.call('init', this.data);
      this.phase = 'menu';
      void this.loadGeom();
    } catch (e) {
      this.loadError = String(e);
      this.phase = 'error';
    }
  }
  /** Track geometry comes after the first paint, one country at a time. */
  private async loadGeom() {
    for (const cc of COUNTRIES) {
      try {
        for (const [i, g] of await json<[number, string][]>(`geom/${cc}.json`)) this.geom.set(i, decodeLine(g));
        this.geomVersion++;
      } catch {
        /* straight lines until the next visit */
      }
    }
  }

  call<K extends Fn>(fn: K, ...args: Parameters<Api[K]>): Promise<Ret<K>> {
    return new Promise((ok, no) => {
      const id = this.seq++;
      this.wait.set(id, { ok: ok as (v: unknown) => void, no });
      this.worker.postMessage({ id, fn, args: $state.snapshot(args) });
    });
  }
  /** Call an action; a refusal becomes a message on screen. Returns whether it worked. */
  async do<K extends Fn>(fn: K, ...args: Parameters<Api[K]>): Promise<boolean> {
    try {
      await this.call(fn, ...args);
      return true;
    } catch (e) {
      this.toast(t(`err.${(e as Error).message}`), 'bad');
      return false;
    }
  }

  private receive(m: { id?: number; value?: unknown; error?: string } & Partial<HostEvent>) {
    if (m.id !== undefined) {
      const w = this.wait.get(m.id);
      this.wait.delete(m.id);
      if (m.error !== undefined) w?.no(new Error(m.error));
      else w?.ok(m.value);
      return;
    }
    const e = m as HostEvent;
    if (e.ev === 'tick') {
      this.tick = e.data;
      this.tickAt = performance.now();
      if (this.speed !== e.data.speed) this.speed = e.data.speed;
      const min = Math.floor(e.data.min);
      if (this.min !== min) this.min = min;
    } else if (e.ev === 'net') this.net = e.data;
    else if (e.ev === 'state') this.s = e.data;
    else if (e.ev === 'save') void save(AUTO, e.data).catch(() => this.toast(t('err.save'), 'bad'));
    else if (e.ev === 'alert') {
      if (e.data.pause || !this.alert) this.alert = e.data.id;
      if (this.tutorial === 0) this.toast(t('alert.new'), 'bad');
    }
  }

  toast(text: string, tone: 'good' | 'bad' | 'info' = 'info') {
    const id = this.seq++;
    this.toasts = [...this.toasts.slice(-2), { id, text, tone }];
    setTimeout(() => (this.toasts = this.toasts.filter((x) => x.id !== id)), 4500);
  }

  async start(s: GameState) {
    await this.call('start', s);
    this.panel = null;
    this.draft = null;
    this.alert = null;
    this.phase = 'play';
  }
  async quit() {
    await save(AUTO, await this.call('save'));
    await this.call('speed', 0);
    this.phase = 'menu';
  }
  setSpeed(x: number) {
    this.speed = x;
    void this.call('speed', x);
  }

  name(id: string): string {
    return this.nodes.get(id)?.name ?? this.airports.get(id)?.name ?? this.s?.stops.find((x) => x.id === id)?.name ?? this.draft?.newStops?.find((x) => x.id === id)?.name ?? id;
  }
  pos(id: string): LngLat | null {
    const p = this.nodes.get(id) ?? this.airports.get(id) ?? this.s?.stops.find((x) => x.id === id) ?? this.draft?.newStops?.find((x) => x.id === id);
    return p ? [p.lon, p.lat] : null;
  }
  line(id: string | null) {
    return this.s?.lines.find((l) => l.id === id);
  }
  open(p: Panel) {
    if (this.panel === 'editor' && p !== 'editor') this.closeEditor();
    this.picking = null;
    this.panel = this.panel === p ? null : p;
  }
  showLine(id: string) {
    this.lineId = id;
    this.panel = 'line';
    const pts = this.line(id)?.stops.map((x) => this.pos(x)).filter((p): p is LngLat => !!p);
    if (pts?.length) this.reveal(pts);
  }
  showPlace(id: string) {
    this.placeId = id;
    this.panel = 'place';
  }
  showVehicle(id: string) {
    this.vehicleId = id;
    this.panel = 'vehicle';
  }

  // ---------------------------------------------------------------- line editor

  newLine(mode: Mode) {
    const n = this.s.lines.filter((l) => l.mode === mode).length + 1;
    const used = new Set(this.s.lines.map((l) => l.color));
    this.draft = {
      mode, name: `${{ train: 'IC', tram: 'T', bus: '', coach: 'X', plane: 'F' }[mode]}${n}`, color: LINE_COLORS.find((c) => !used.has(c)) ?? LINE_COLORS[n % LINE_COLORS.length],
      stops: [], road: mode === 'train' || mode === 'plane' ? undefined : [], newStops: [], plan: { ...DEFAULT_PLAN[mode] }, fare: 1, type: null, count: 1, lease: mode === 'plane' && !this.s.rich,
    };
    this.ghosts = [];
    this.forecast = this.quote = null;
    this.autoCount = this.autoPlan = true;
    this.picked = false;
    this.panel = 'editor';
  }
  async editLine(id: string) {
    const d = await this.call('draft', id);
    this.draft = { ...d, newStops: [] };
    this.autoCount = this.autoPlan = false;
    this.panel = 'editor';
    await this.refreshDraft();
  }
  closeEditor() {
    this.draft = null;
    this.ghosts = [];
    this.forecast = this.quote = null;
    if (this.panel === 'editor') this.panel = null;
  }

  async addStop(id: string) {
    const d = this.draft;
    if (!d || d.stops[d.stops.length - 1] === id) return;
    if (d.stops.includes(id)) {
      this.toast(t('editor.twice'), 'info');
      return;
    }
    d.stops.push(id);
    await this.refreshDraft();
  }
  async fillStops() {
    const d = this.draft;
    if (!d || d.mode !== 'train' || d.stops.length < 2) return;
    const r = await this.call('between', d.stops, d.type);
    if (this.draft !== d) return;
    if (r.length === d.stops.length) return void this.toast(t('editor.noBetween'), 'info');
    d.stops = r;
    await this.refreshDraft();
  }
  /** Bus, tram and coach stops go on the street nearest to the click. */
  async addStreetStop(lat: number, lon: number) {
    const d = this.draft;
    if (!d || d.mode === 'train' || d.mode === 'plane') return;
    const mode = d.mode;
    // an existing stop close by is reused so that lines connect
    const near = [...this.s.stops, ...(d.newStops ?? [])].find((x) => Math.hypot((x.lat - lat) * 111000, (x.lon - lon) * 111000 * Math.cos((lat * Math.PI) / 180)) < 45);
    this.busy++;
    try {
      const st = near ?? (await this.call('stopAt', lat, lon, mode));
      if (this.draft !== d) return;
      if (!st.cc) return void this.toast(t('err.outside'), 'bad');
      if (d.stops.includes(st.id)) return;
      if (!near) d.newStops!.push(st);
      const prev = d.stops.length ? this.pos(d.stops[d.stops.length - 1]) : null;
      d.stops.push(st.id);
      if (prev) {
        const leg = await this.call('leg', prev, [st.lon, st.lat], mode);
        d.road!.push(leg);
      }
      await this.refreshDraft();
    } catch {
      this.toast(t('err.map'), 'bad');
    } finally {
      this.busy--;
    }
  }
  async removeStop(i: number) {
    const d = this.draft;
    if (!d) return;
    d.stops.splice(i, 1);
    if (d.road) {
      const mid = i > 0 && i < d.road.length;
      d.road.splice(Math.max(0, i - 1), mid ? 2 : 1);
      if (mid) {
        this.busy++;
        try {
          d.road.splice(i - 1, 0, await this.call('leg', this.pos(d.stops[i - 1])!, this.pos(d.stops[i])!, d.mode as 'bus'));
        } finally {
          this.busy--;
        }
      }
    }
    await this.refreshDraft();
  }
  /** centre of the largest city around a point */
  private middle([lon, lat]: LngLat): LngLat | null {
    const c = this.data.cities.filter((x) => Math.abs(x[2] - lat) < 0.1 && haversineKm(x[2], x[3], lat, lon) < 7).sort((a, b) => b[4] - a[4])[0];
    return c ? [c[3], c[2]] : null;
  }
  async suggestLine(at?: LngLat) {
    const d = this.draft;
    if (!d || (d.mode !== 'bus' && d.mode !== 'tram')) return;
    this.busy++;
    try {
      const home: LngLat = [this.s.company.lon, this.s.company.lat];
      const here = at ?? home;
      const mode = d.mode;
      const put = async (r: { stops: CityStop[]; road: RoadLeg[] }) => {
        d.newStops = r.stops;
        d.stops = r.stops.map((x) => x.id);
        d.road = r.road;
        await this.refreshDraft();
        return this.forecast?.ok ? this.forecast.profit : -Infinity;
      };
      let r = await this.call('suggest', here[1], here[0], mode);
      if (this.draft !== d) return;
      const earns = await put(r);
      if (this.draft !== d) return;
      // a line that would lose money: see whether one through the middle of the city does better
      const mid = this.middle(here);
      if (earns <= 0 && mid && haversineKm(mid[1], mid[0], here[1], here[0]) > 0.4) {
        const other = await this.call('suggest', mid[1], mid[0], mode).catch(() => null);
        if (this.draft !== d) return;
        if (other) {
          if ((await put(other)) > earns) r = other;
          else if (this.draft === d) await put(r);
          if (this.draft !== d) return;
        }
      }
      this.fit(r.stops.map((x): LngLat => [x.lon, x.lat]));
    } catch {
      this.toast(t('err.map'), 'bad');
    } finally {
      this.busy--;
    }
  }

  /** the player chose the vehicle */
  picked = false;
  private calc = 0;
  /** Recalculate track, forecast and costs after a change to the draft. */
  async refreshDraft() {
    const d = this.draft;
    if (!d) return;
    const run = ++this.calc;
    const stale = () => run !== this.calc || this.draft !== d;
    this.busy++;
    try {
      if (d.mode === 'train') {
        const g = await this.call('railLegs', d.stops, d.type);
        if (stale()) return;
        this.ghosts = g;
      }
      if (d.stops.length < 2) {
        this.forecast = this.quote = null;
        return;
      }
      if (this.autoPlan && !d.id) {
        const best = await this.call('tune', this.picked ? d : { ...$state.snapshot(d), type: null });
        if (stale()) return;
        if (best) Object.assign(d, { type: best.type, plan: best.plan }, this.autoCount ? { count: best.count } : {});
      }
      if (!d.type && !d.id) {
        const r = await this.call('recommend', d);
        if (stale()) return;
        d.type = r.find((x) => x.ok)?.type ?? r[0]?.type ?? null;
      }
      let f = await this.call('forecast', d);
      if (stale()) return;
      if (this.autoCount && f.ok && d.type && !d.id && f.need !== d.count) {
        d.count = f.need;
        f = await this.call('forecast', d);
        if (stale()) return;
      }
      const q = await this.call('quote', d);
      if (stale()) return;
      this.forecast = f;
      this.quote = q;
    } catch (e) {
      this.toast(t(`err.${(e as Error).message}`), 'bad');
    } finally {
      this.busy--;
    }
  }
  async commit() {
    const d = this.draft;
    if (!d) return;
    const fresh = !d.id;
    try {
      const id = await this.call('openLine', d);
      this.closeEditor();
      this.showLine(id);
      this.toast(t(fresh ? 'editor.opened' : 'editor.saved', { name: d.name }), 'good');
    } catch (e) {
      this.toast(t(`err.${(e as Error).message}`), 'bad');
    }
  }

  info = (id: string): Promise<DisruptionInfo | null> => this.call('disruption', id);
}

export const game = new Game();
