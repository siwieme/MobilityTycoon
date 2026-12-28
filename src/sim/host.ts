import { Cities, type RoadMode } from '../city/city';
import type { HostEvent, LegView, LineView, NetView, PlaceInfo, Slim, VehView, LiveArea } from '../core/protocol';
import { modernize, nextId } from '../core/state';
import type { AdKind, DealKind, GameData, GameState, LngLat, Weather } from '../core/types';
import { Actions, type Draft } from './actions';
import { Advisor, between } from './advice';
import { GOALS } from './career';
import type { LiveEvent } from './disruptions';
import { companyValue, creditLimit, gateCost, parked, resale, room, stationCost } from './economy';
import type { LineRt } from './network';
import { Promotion, popularity } from './popular';
import { Sim } from './sim';
import { calendar, lineSeason } from './season';
import { summary } from './summary';
import { ANY_RAIL, commonProfile, type RailPath } from './world';

/** Runs inside the worker: owns the simulation, advances the clock, and answers the page. */
const post = (e: HostEvent) => (self as unknown as Worker).postMessage(e);

let data: GameData;
let sim: Sim | null = null;
let act: Actions;
let advisor: Advisor;
let cities: Cities;
/** game minutes per real second; 0 = paused */
let speed = 0;
let last = 0;
let netSent = '';
let stateAt = 0;
let saveAt = 0;
let dirty = true;
/** something changed since the last automatic save */
let unsaved = false;
const PH = { wait: 0, stop: 1, move: 2, hold: 3 } as const;

const railView = (p: RailPath): LegView['rail'] => {
  const N = data.rail.nodes;
  return p.edges.map((ei, k) => {
    const e = sim!.world.edges[ei];
    const a: LngLat = [N[e.a].lon, N[e.a].lat];
    const b: LngLat = [N[e.b].lon, N[e.b].lat];
    return p.nodes[k] === e.a ? [e.raw, 0, a, b] : [e.raw, 1, b, a];
  });
};
export function lineView(rt: LineRt): LineView {
  const pos = (id: string): LngLat => {
    const p = sim!.world.places.get(id);
    return p ? [p.lon, p.lat] : [0, 0];
  };
  return {
    id: rt.line.id, mode: rt.mode, ok: rt.ok, err: rt.err, errArgs: rt.errArgs, have: rt.have, need: rt.need, cap: rt.cap, cycle: rt.cycle, run: rt.run, km: rt.cum[rt.cum.length - 1],
    legs: rt.legs.map((l, i) => ({
      from: pos(l.from), to: pos(l.to), km: l.km, min: l.min, busy: l.busy,
      rail: l.path && railView(l.path), road: rt.line.road?.[i]?.g,
      detour: l.fx?.answer === 'detour' && l.fx.detour?.path ? railView(l.fx.detour.path) : undefined,
      hit: l.fx ? { id: l.fx.dis, closed: l.fx.closed, answer: l.fx.answer } : undefined,
    })),
  };
}

function sendNet() {
  const key = `${sim!.version}/${sim!.dis.version}`;
  if (key === netSent) return;
  netSent = key;
  const view: NetView = { version: sim!.version, lines: [...sim!.net.rts.values()].map(lineView) };
  post({ ev: 'net', data: view });
}
function sendTick() {
  const lineIds = [...sim!.net.rts.keys()];
  const ix = new Map(lineIds.map((id, i) => [id, i]));
  const veh: VehView[] = [];
  for (const r of sim!.runs.values()) {
    const l = ix.get(r.line);
    if (l === undefined) continue;
    veh.push([r.v.id, l, r.dir === 1 ? r.stop : r.stop - 1, r.dir, PH[r.phase], r.t0, r.t1, Math.round(r.load), r.stop]);
  }
  post({ ev: 'tick', data: { min: sim!.s.min, speed, veh, lineIds } });
}
function sendState() {
  const s = sim!.s;
  const slim: Slim = { ...s, lines: s.lines.map(({ road: _, ...l }) => l) };
  delete (slim as { runs?: unknown }).runs;
  post({ ev: 'state', data: slim });
  dirty = false;
}

function loop() {
  const now = performance.now();
  const dt = Math.min(0.5, (now - last) / 1000);
  last = now;
  if (!sim) return;
  if (speed > 0) {
    const target = sim.s.min + dt * speed;
    // in small steps, so that a new disruption can pause the game
    while (sim.s.min < target && speed > 0) {
      sim.advance(Math.min(target, sim.s.min + 10));
      alerts();
      if (performance.now() - now > 60) break;
    }
  }
  sendNet();
  sendTick();
  if (now - stateAt > 500 && (dirty || speed > 0)) {
    stateAt = now;
    sendState();
  }
  if (speed > 0) unsaved = true;
  // every half minute while running, and soon after a change while paused
  if (unsaved && now - saveAt > (speed > 0 ? 30_000 : 1500)) {
    saveAt = now;
    unsaved = false;
    post({ ev: 'save', data: sim.save() });
  }
}
function alerts() {
  for (const id of sim!.dis.fresh.splice(0)) {
    const pause = sim!.s.autoPause;
    if (pause) speed = 0;
    // the page needs the disruption itself, also when the clock has just stopped
    dirty = true;
    post({ ev: 'alert', data: { id, pause } });
  }
}

function begin(s: GameState) {
  sim = new Sim(data, modernize(s));
  act = new Actions(sim);
  advisor = new Advisor(sim, act);
  speed = 0;
  netSent = '';
  dirty = true;
  stateAt = 0;
  saveAt = performance.now();
  loop();
}

let asked = 0;
/** not a message for the player: the page simply ignores answers it no longer needs */
const STALE = 'stale';
/** Long searches give the clock and the player a turn between two steps. */
function turn() {
  const me = ++asked;
  const mine = sim;
  return async () => {
    await new Promise((ok) => setTimeout(ok));
    if (me !== asked || mine !== sim) throw new Error(STALE);
  };
}

const api = {
  init(d: GameData) {
    data = d;
    last = performance.now();
    setInterval(loop, 100);
  },
  start: (s: GameState) => begin(s),
  stop() {
    sim = null;
  },
  speed(x: number) {
    speed = x;
    dirty = true;
    if (sim) sim.dis.direct = x > 0 && x < 0.1;
  },
  save: () => sim!.save(),
  set(p: Partial<Pick<GameState, 'autoPause' | 'live'>>) {
    Object.assign(sim!.s, p);
  },

  // -------- lines
  quote: (d: Draft) => act.quote(d),
  forecast: (d: Draft) => act.forecast(d),
  recommend: (d: Draft) => act.recommend(d),
  between: (ids: string[], type: string | null) => between(sim!.world, ids, type),
  partners: (stops: string[]) => advisor.partners(stops),
  /** Both searches stop as soon as a newer question comes in. */
  improve: (d: Draft) => advisor.improve(d, turn()),
  propose: (lat: number, lon: number, d: Draft) => advisor.propose(lat, lon, d, turn()),
  tune: (d: Draft) => act.tune(d),
  openLine: (d: Draft) => act.openLine(d),
  setLine: (...a: Parameters<Actions['setLine']>) => act.setLine(...a),
  setPlan: (...a: Parameters<Actions['setPlan']>) => act.setPlan(...a),
  closeLine: (id: string) => act.closeLine(id),
  expect: (id: string) => act.expect(id),
  /** the line with its streets, for editing */
  draft(id: string): Draft {
    const l = sim!.line(id);
    return { id, mode: l.mode, name: l.name, color: l.color, stops: [...l.stops], road: l.road?.slice(), plan: { ...l.plan }, fare: l.fare, type: null, count: 0, lease: false };
  },
  /** track between stations for the line editor, for a given train or any train */
  railLegs(stops: string[], type: string | null) {
    const prof = type ? commonProfile([sim!.world.type(type)]) : ANY_RAIL;
    return stops.slice(1).map((b, i) => {
      const p = sim!.world.path(stops[i], b, prof) ?? sim!.world.path(stops[i], b);
      return p ? { rail: railView(p)!, km: p.km, min: p.min } : null;
    });
  },
  buy: (...a: Parameters<Actions['buy']>) => act.buy(...a),
  assign: (...a: Parameters<Actions['assign']>) => act.assign(...a),
  sell: (ids: string[]) => act.sell(ids),
  renameVehicle: (id: string, n: string) => act.renameVehicle(id, n),
  depot: (...a: Parameters<Actions['depot']>) => act.depot(...a),
  upgradeDepot: (id: string) => act.upgradeDepot(id),
  upgradeStation: (id: string) => act.upgradeStation(id),
  licence: (cc: string) => act.licence(cc),
  concession: (cc: string, city: string) => act.concession(cc, city),
  loan: (x: number) => act.loan(x),
  contract: (id: string, yes: boolean) => act.contract(id, yes),
  answer: (...a: Parameters<Actions['answer']>) => act.answer(...a),
  event: (id: string) => sim!.events.info(id),
  supportEvent: (id: string, what: 'promo' | 'room') => sim!.events.support(id, what),
  popularity: (id: string) => popularity(sim!, id),
  advertise: (id: string, kind: AdKind) => new Promotion(sim!).advertise(id, kind),
  freeWeekend: (id: string) => new Promotion(sim!).freeWeekend(id),
  deal: (id: string, kind: DealKind, on: boolean) => new Promotion(sim!).deal(id, kind, on),
  charter: (id: string, picks?: Record<string, number>) => sim!.charters.info(id, picks),
  /** Accept a private trip and look up its route for the map. */
  async acceptCharter(id: string, picks: Record<string, number>) {
    const c = sim!.charters.get(id);
    const mine = sim;
    let road;
    if (c.mode === 'coach') road = await cities.leg([c.from.lon, c.from.lat], [c.to.lon, c.to.lat], 'coach').catch(() => undefined);
    else if (c.mode === 'train') {
      const p = sim!.world.path(c.from.id!, c.to.id!);
      if (p) c.rail = railView(p);
    }
    if (sim !== mine) throw new Error(STALE);
    sim!.charters.accept(id, picks, road);
  },
  declineCharter: (id: string) => sim!.charters.decline(id),
  summary: () => summary(sim!),
  season: (id: string) => lineSeason(sim!, id),
  calendar: () => calendar(sim!),
  quoteProject: (...a: Parameters<Actions['quoteProject']>) => act.quoteProject(...a),
  startProject: (...a: Parameters<Actions['startProject']>) => act.startProject(...a),

  // -------- questions
  company() {
    const s = sim!.s;
    const w = sim!.world;
    return {
      value: companyValue(s, w), credit: creditLimit(s, w), chapter: sim!.career.chapter(),
      goals: GOALS.map((g) => ({ id: g.id, chapter: g.chapter, reward: g.reward, done: s.goals.includes(g.id), at: g.at(sim!) })),
      room: { rail: room(s, 'rail'), tram: room(s, 'tram'), road: room(s, 'road'), air: room(s, 'air') },
      parked: { rail: parked(s, w, 'rail'), tram: parked(s, w, 'tram'), road: parked(s, w, 'road'), air: parked(s, w, 'air') },
    };
  },
  resale: (ids: string[]) => ids.reduce((a, id) => {
    const v = sim!.s.vehicles.find((x) => x.id === id);
    return a + (v ? resale(sim!.world.type(v.type), v, sim!.s.min) : 0);
  }, 0),
  disruption(id: string) {
    const d = sim!.dis.get(id);
    if (!d) return null;
    const ids = [...new Set(d.hits.map((h) => h.line))];
    return {
      place: sim!.dis.placeName(d),
      lines: ids.flatMap((line) => {
        const l = sim!.s.lines.find((x) => x.id === line);
        return l ? [{ line, name: l.name, mode: l.mode, color: l.color, options: sim!.dis.options(d, line), answer: d.answer[line] }] : [];
      }),
    };
  },
  place(id: string): PlaceInfo | null {
    const w = sim!.world;
    const p = w.places.get(id);
    if (!p) return null;
    const ours = new Map<string, number>();
    const pools = new Map<string, number>();
    const lines = new Map<string, number>();
    let waiting = 0;
    for (const it of sim!.net.itins) {
      if (it.o === id) {
        ours.set(it.d, (ours.get(it.d) ?? 0) + it.daily);
        pools.set(it.d, (pools.get(it.d) ?? 0) + it.pool);
        waiting += it.w;
      }
      for (const l of it.legs) if (l.l.line.stops[l.from] === id) lines.set(l.l.line.id, (lines.get(l.l.line.id) ?? 0) + it.daily);
    }
    for (const rt of sim!.net.rts.values()) rt.line.stops.forEach((x, i) => {
      if (x === id) for (const q of rt.queue) waiting += q[i].reduce((a, g) => a + g.n, 0);
    });
    if (p.node) for (const n of data.rail.nodes) {
      if (n.id === id) continue;
      const x = sim!.demand.rail(p, w.place(n.id));
      if (x > 3) pools.set(n.id, Math.max(pools.get(n.id) ?? 0, x));
    }
    if (p.airport) for (const a of data.airports) {
      const x = sim!.demand.air(p, w.place(a.id));
      if (x > 5) pools.set(a.id, x);
    }
    const top = [...pools].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([q, pool]) => ({ id: q, name: w.places.get(q)?.name ?? q, cc: w.places.get(q)?.cc ?? '', pool, ours: ours.get(q) ?? 0 }));
    const lv = sim!.s.presence[id] ?? 0;
    return { id, lines: [...lines].map(([l, daily]) => ({ id: l, daily })), top, waiting, stationCost: p.stop ? 0 : stationCost(p, Math.min(3, lv + 1)), gateCost: p.airport ? gateCost(p) : 0 };
  },

  // -------- city
  spots: (w: number, s: number, e: number, n: number) => cities.spots(w, s, e, n),
  density: (w: number, s: number, e: number, n: number) => cities.density(w, s, e, n),
  works: (w: number, s: number, e: number, n: number) => cities.works(w, s, e, n),
  stopAt: (lat: number, lon: number, mode: RoadMode) => cities.stopAt(lat, lon, mode, nextId(sim!.s, 's')),
  leg: (a: LngLat, b: LngLat, mode: RoadMode) => cities.leg(a, b, mode),
  suggest: (lat: number, lon: number, mode: 'bus' | 'tram') => cities.suggest(lat, lon, mode, sim!.s.stops, () => nextId(sim!.s, 's')),

  // -------- live data
  /** Where live reports would matter: around our street lines, on our railways, at our airports. */
  area(): LiveArea {
    const w = sim!.world;
    const rail = new Set<string>();
    const boxes: LiveArea['boxes'] = [];
    for (const rt of sim!.net.rts.values()) {
      if (rt.mode === 'plane') continue;
      const ps = rt.line.stops.map((x) => w.place(x));
      if (rt.mode === 'train') {
        for (const p of ps) rail.add(p.cc);
        continue;
      }
      const la = ps.map((p) => p.lat);
      const lo = ps.map((p) => p.lon);
      boxes.push({ mode: rt.mode, cc: [...new Set(ps.map((p) => p.cc))], box: [Math.min(...lo) - 0.01, Math.min(...la) - 0.01, Math.max(...lo) + 0.01, Math.max(...la) + 0.01] });
    }
    return { rail: [...rail], boxes, airports: sim!.dis.airports() };
  },
  live: (e: LiveEvent[]) => sim?.dis.offer(e),
  weather: (w: Record<string, Weather>) => sim?.dis.setWeather(w),
  /** for the tutorial and testing: make something happen now */
  incident(kind: 'rail' | 'road' | 'breakdown', closed?: boolean) {
    const rts = [...sim!.net.rts.values()].filter((r) => r.ok && r.have);
    const x = kind === 'breakdown' ? sim!.dis.breakdown(rts) : sim!.dis.simulate(rts.filter((r) => (kind === 'rail' ? r.mode === 'train' : ['bus', 'tram', 'coach'].includes(r.mode))), { closed });
    alerts();
    return x?.id ?? null;
  },
};
export type Api = typeof api;
const passive = new Set<string>(['area', 'between', 'partners', 'improve', 'propose', 'event', 'popularity', 'charter', 'summary', 'season', 'calendar', 'quote', 'forecast', 'recommend', 'tune', 'expect', 'draft', 'railLegs', 'company', 'resale', 'disruption', 'place', 'spots', 'density', 'works', 'leg', 'save', 'init']);

self.onmessage = async (e: MessageEvent<{ id: number; fn: keyof Api; args: unknown[] }>) => {
  const { id, fn, args } = e.data;
  try {
    if (fn === 'start') cities = new Cities((la, lo) => sim!.world.cityAt(la, lo));
    const value = await (api[fn] as (...a: unknown[]) => unknown)(...args);
    if (!passive.has(fn) && sim) {
      dirty = true;
      unsaved = true;
      sendNet();
      sendState();
    }
    (self as unknown as Worker).postMessage({ id, value });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
