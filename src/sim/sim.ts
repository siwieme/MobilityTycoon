import { decodeLine, haversineKm } from '../core/geo';
import { MinHeap, Rng, clamp } from '../core/util';
import { DAY, dayOf, emptyLedger, news } from '../core/state';
import type { GameData, GameState, Line, Vehicle, VehicleType } from '../core/types';
import { Career } from './career';
import { Demand } from './demand';
import { Disruptions } from './disruptions';
import { endOfDay } from './economy';
import { Charters } from './charters';
import { Events } from './events';
import { AIR_NAV, CREW, STOP_FEE, RAIL_SUPPORT_PAX, SUBSIDY, TRACK_FEE, landingFee, railSupport } from './fares';
import { Network, arrivals, headwayNow, rideKm, type Group, type Itin, type LegRt, type LineRt } from './network';
import { DWELL, ON_TIME, TURN, nextSlot } from './schedule';
import { adShare, isFree } from './popular';
import { announce } from './season';
import { World } from './world';

/** A vehicle in service. */
export interface Run {
  v: Vehicle;
  t: VehicleType;
  line: string;
  stop: number;
  dir: 1 | -1;
  phase: 'wait' | 'stop' | 'move' | 'hold';
  t0: number;
  t1: number;
  on: Group[];
  load: number;
  /** timetable departure of this trip from its terminus */
  trip: number | null;
  /** broken down or held until this minute */
  stuck: number;
  seq: number;
  key: string;
}

const CHANGE_MIN = 2;

export class Sim {
  world: World;
  demand: Demand;
  net: Network;
  dis: Disruptions;
  career: Career;
  events: Events;
  charters: Charters;
  rng: Rng;
  runs = new Map<string, Run>();
  dirty = true;
  /** changes whenever lines or infrastructure change, so views know when to refresh */
  version = 0;
  /** passenger bookkeeping: everybody who set out is done, gave up, or still in the system */
  count = { gen: 0, done: 0, lost: 0 };
  private heap = new MinHeap<{ r: Run; seq: number }>();
  private hour: number;

  constructor(data: GameData, public s: GameState) {
    this.rng = new Rng(s.rng);
    this.world = new World(data, s);
    this.demand = new Demand(this.world);
    this.net = new Network(this.world, this.demand, s);
    this.dis = new Disruptions(this);
    this.career = new Career(this);
    this.events = new Events(this);
    this.net.boost = this.events.boost;
    this.charters = new Charters(this);
    this.hour = Math.floor(s.min / 60);
    this.refresh();
  }

  /** Call after changing lines, vehicles, stops or infrastructure. */
  touch(world = false) {
    if (world) this.world.rebuild(this.s);
    this.dirty = true;
  }

  /** Bring the network up to date with the state. */
  refresh() {
    if (!this.dirty) return;
    this.dirty = false;
    this.version++;
    const lost = this.net.build(this.s.min);
    this.count.lost += lost;
    const seen = new Set<string>();
    for (const v of this.s.vehicles) {
      const rt = v.line ? this.net.rts.get(v.line) : undefined;
      let r = this.runs.get(v.id);
      if (!rt) {
        if (r) this.empty(r);
        this.runs.delete(v.id);
        continue;
      }
      seen.add(v.id);
      if (!r || r.line !== v.line || r.stop >= rt.line.stops.length || r.key !== rt.key) {
        if (r) this.empty(r);
        r = { v, t: this.world.type(v.type), line: rt.line.id, stop: 0, dir: 1, phase: 'wait', t0: this.s.min, t1: this.s.min, on: [], load: 0, trip: null, stuck: 0, seq: 0, key: rt.key };
        // spread a new fleet over both ends of the line
        const mates = [...this.runs.values()].filter((x) => x.line === rt.line.id).length;
        if (mates % 2) {
          r.stop = rt.line.stops.length - 1;
          r.dir = -1;
        }
        this.runs.set(v.id, r);
        const old = this.s.runs?.[v.id];
        if (old && old[0] < rt.line.stops.length) {
          [r.stop, r.dir, r.phase, r.t0, r.t1, r.trip] = old;
          this.plan(r, Math.max(this.s.min, r.t1));
        } else this.plan(r, this.s.min + 1);
      }
    }
    for (const id of [...this.runs.keys()]) if (!seen.has(id)) this.runs.delete(id);
    this.s.runs = undefined;
    this.dis.apply();
  }

  /** The state to save, with vehicles where they are. People on the way are not kept. */
  save(): GameState {
    const runs: GameState['runs'] = {};
    for (const r of this.runs.values()) runs[r.v.id] = [r.stop, r.dir, r.phase, r.t0, r.t1, r.trip];
    return { ...this.s, rng: this.rng.s, runs };
  }

  /** Passengers on a vehicle that is taken off its line have to give up. */
  private empty(r: Run) {
    for (const g of r.on) this.count.lost += g.n;
    r.on = [];
    r.load = 0;
    r.seq++;
  }

  plan(r: Run, at: number) {
    r.t1 = at;
    r.seq++;
    this.heap.push({ r, seq: r.seq }, at);
  }

  /** Run the simulation up to the given minute. */
  advance(to: number) {
    this.refresh();
    while (this.s.min < to) {
      const nextHour = (this.hour + 1) * 60;
      const until = Math.min(to, nextHour);
      while (this.heap.top <= until) {
        const { r, seq } = this.heap.pop()!;
        if (seq !== r.seq || !this.runs.has(r.v.id)) continue;
        this.s.min = Math.max(this.s.min, r.t1);
        this.step(r);
      }
      this.s.min = until;
      if (until === nextHour) {
        this.hour++;
        this.hourly();
      }
      this.dis.tick();
    }
    this.s.rng = this.rng.s;
  }

  /** Changing passengers whose connection never came go home after a few hours. */
  private giveUp() {
    const now = this.s.min;
    for (const rt of this.net.rts.values()) {
      const max = rt.mode === 'plane' || rt.mode === 'coach' ? 1500 : Math.max(180, rt.line.plan.day * 2.5);
      for (const d of rt.queue)
        for (let i = 0; i < d.length; i++) {
          if (!d[i].some((g) => now - g.since > max)) continue;
          for (const g of d[i]) if (now - g.since > max) this.count.lost += g.n;
          d[i] = d[i].filter((g) => now - g.since <= max);
        }
    }
  }

  private hourly() {
    const s = this.s;
    this.giveUp();
    this.dis.hourly();
    this.charters.hourly();
    for (const p of s.projects.filter((x) => x.done <= s.min)) {
      s.projects.splice(s.projects.indexOf(p), 1);
      for (const k of p.edges) s.infra[k] = { ...s.infra[k], ...p.up };
      if (p.link) s.links.push(p.link);
      news(s, 'news.built', 'good');
      this.touch(true);
    }
    if (s.min % DAY === 0) {
      endOfDay(this);
      this.career.daily();
      s.today = emptyLedger(dayOf(s.min));
      this.events.daily();
      this.charters.daily();
      announce(this);
      // people discover new connections: refresh the journeys once a week
      if (dayOf(s.min) % 7 === 0) this.dirty = true;
    }
    this.refresh();
  }

  // ------------------------------------------------------------------ vehicles

  private step(r: Run) {
    const rt = this.net.rts.get(r.line);
    if (!rt || !rt.ok || rt.line.paused) {
      r.phase = 'wait';
      this.plan(r, this.s.min + 30);
      return;
    }
    if (r.phase === 'move') this.arrive(r, rt);
    else this.depart(r, rt);
  }

  private depart(r: Run, rt: LineRt) {
    const now = this.s.min;
    const last = rt.line.stops.length - 1;
    if (r.stuck > now) {
      r.phase = 'hold';
      r.t0 = now;
      this.plan(r, r.stuck);
      return;
    }
    if (r.stop === 0) r.dir = 1;
    else if (r.stop === last) r.dir = -1;
    if (r.trip === null) {
      if (r.stop === 0 || r.stop === last) {
        const k = r.dir === 1 ? 'slotF' : 'slotB';
        const times = r.dir === 1 ? rt.slots : rt.slotsB;
        const slot = nextSlot(times, now, rt.line[k]);
        // running fewer services: every second departure is dropped
        if (rt.legs.some((l) => l.fx?.answer === 'reduce') && rt.slots.length > 3) rt.line[k] = nextSlot(times, slot, slot, 0);
        else rt.line[k] = slot;
        r.trip = slot;
        if (slot > now) {
          r.phase = 'wait';
          r.t0 = now;
          this.plan(r, slot);
          return;
        }
      } else {
        // turned back halfway: continue as soon as possible, on a timetable of its own
        r.trip = now - (r.dir === 1 ? rt.depF : rt.depB)[r.stop];
      }
    }
    const leg = rt.legs[r.dir === 1 ? r.stop : r.stop - 1];
    const fx = leg.fx && leg.fx.until > now ? leg.fx : null;
    if (fx?.closed) {
      if (fx.answer === 'turn' || fx.answer === 'bus') {
        this.turnBack(r, rt, fx.answer === 'bus', leg);
        return;
      }
      if (fx.answer !== 'detour' || !fx.detour) {
        if (fx.answer === 'cancel') this.sendHome(r, rt);
        r.phase = 'hold';
        r.t0 = now;
        this.plan(r, Math.max(now, Math.min(fx.until, now + 10)) + 0.5);
        return;
      }
    }
    this.board(r, rt);
    let min = leg.min * leg.busy;
    let km = leg.km;
    if (fx) {
      if (fx.answer === 'detour' && fx.detour) {
        min = fx.detour.min;
        km = fx.detour.km;
      } else min = min * fx.mult + fx.extra;
    }
    // small everyday delays; timetables have some slack to recover
    const due = r.trip + (r.dir === 1 ? rt.depF : rt.depB)[r.stop];
    if (now > due + 1) min *= 0.95;
    if (this.rng.next() < (1 - r.t.rel) * 0.16) min += this.rng.range(1, rt.mode === 'plane' ? 35 : rt.mode === 'train' ? 9 : 5);
    this.charge(r, rt, leg, km, min);
    r.phase = 'move';
    r.t0 = now;
    this.plan(r, now + min);
  }

  private charge(r: Run, rt: LineRt, leg: LegRt, km: number, min: number) {
    const c = this.s.diff.cost;
    const run = km * r.t.km * c;
    const crew = (min + DWELL[rt.mode]) * CREW[rt.mode] * (rt.mode === 'plane' ? 0.4 + r.t.cap / 250 : rt.mode === 'train' ? 0.6 + r.t.cap / 700 : 1) * c;
    let access = STOP_FEE[rt.mode];
    if (rt.mode === 'train') access += km * (TRACK_FEE[this.world.place(leg.from).cc] ?? 3) * (0.55 + r.t.cap / 900);
    if (rt.mode === 'plane') access += landingFee(r.t.cap) + km * AIR_NAV;
    access *= c;
    r.v.km += km;
    const d = this.s.today;
    d.running += run;
    d.crew += crew;
    d.access += access;
    rt.line.today.cost += run + crew + access;
    this.s.cash -= run + crew + access;
  }

  private arrive(r: Run, rt: LineRt) {
    const now = this.s.min;
    r.stop += r.dir;
    const last = rt.line.stops.length - 1;
    const end = r.stop === 0 || r.stop === last;
    const due = r.trip! + (r.dir === 1 ? rt.depF : rt.depB)[r.stop] - (end ? 0 : DWELL[rt.mode]);
    const late = now - due;
    this.alight(r, rt, late);
    if (end) {
      rt.line.today.trips++;
      if (late > ON_TIME[rt.mode]) rt.line.today.late++;
      r.trip = null;
    }
    r.phase = 'stop';
    r.t0 = now;
    const dwell = end ? TURN[rt.mode] : DWELL[rt.mode];
    this.plan(r, end ? now + dwell : Math.max(now + dwell, Math.min(due + dwell, now + 20)));
  }

  private alight(r: Run, rt: LineRt, late: number) {
    const keep: Group[] = [];
    for (const g of r.on) {
      if (g.it.legs[g.leg].to !== r.stop) keep.push(g);
      else {
        r.load -= g.n;
        this.arriveGroup(g, late);
      }
    }
    r.on = keep;
    if (r.load < 1e-6) r.load = 0;
  }

  /** People get off: they change to their next line or have arrived. */
  private arriveGroup(g: Group, late: number) {
    const next = g.it.legs[g.leg + 1];
    if (next) {
      const to = this.net.rts.get(next.l.line.id);
      if (to && to.key === next.l.key && to.ok) {
        this.enqueue(to, next.from < next.to ? 0 : 1, next.from, { it: g.it, leg: g.leg + 1, n: g.n, since: this.s.min + CHANGE_MIN });
        this.s.totals.transfers += g.n;
      } else this.count.lost += g.n;
      return;
    }
    this.count.done += g.n;
    this.s.totals.pax += g.n;
    this.s.today.pax += g.n;
    this.career.delivered(g.it, g.n);
    if (late > 10) this.s.rep = clamp(this.s.rep - g.n * 0.00001 * Math.min(60, late), 0, 100);
  }

  private enqueue(rt: LineRt, dir: 0 | 1, stop: number, g: Group) {
    const q = rt.queue[dir][stop];
    const same = q.find((x) => x.it === g.it && x.leg === g.leg);
    if (same) same.n += g.n;
    else q.push(g);
  }

  /** New arrivals at a stop since the last look; those who waited too long have left. */
  private collect(it: Itin, patience: number) {
    const now = this.s.min;
    if (now <= it.last) return;
    const n = arrivals(it, it.last, now);
    const from = Math.max(it.last, now - patience);
    const stay = from === it.last ? n : arrivals(it, from, now);
    this.count.gen += n;
    this.count.lost += n - stay;
    // who missed the previous vehicle mostly waits for this one
    it.w += stay;
    it.last = now;
  }

  private board(r: Run, rt: LineRt) {
    const now = this.s.min;
    const dir = r.dir === 1 ? 0 : 1;
    const first = rt.boards[dir][r.stop];
    const queue = rt.queue[dir][r.stop];
    if (!first.length && !queue.length) return;
    const head = headwayNow(rt, now % DAY);
    const patience = Math.max(rt.mode === 'plane' ? 400 : rt.mode === 'coach' ? 120 : 40, head * 1.6);
    const crosses = this.blockedBeyond(rt, r);
    let want = 0;
    for (const it of first) {
      this.collect(it, patience);
      if (!crosses || !crosses(it.legs[0].to)) want += it.w;
    }
    const ready = queue.filter((g) => g.since <= now + 0.5 && (!crosses || !crosses(g.it.legs[g.leg].to)));
    for (const g of ready) want += g.n;
    const cap = r.t.cap * this.events.room(rt.line.stops);
    const room = Math.max(0, cap - r.load);
    if (want <= 0 && !crosses) return;
    const f = want > 0 ? Math.min(1, room / want) : 0;
    let paid = 0;
    let n = 0;
    let regional = 0;
    const free = isFree(rt.line, now);
    const take = (it: Itin, leg: number, k: number) => {
      if (k < 1e-4) return;
      const have = r.on.find((g) => g.it === it && g.leg === leg);
      if (have) have.n += k;
      else r.on.push({ it, leg, n: k, since: now });
      const fare = free ? 0 : it.legs[leg].fare;
      paid += k * fare;
      if (it.ev && it.extra) {
        if (leg === 0) it.ev.pax += k * it.extra;
        it.ev.income += k * it.extra * fare;
      }
      if (rt.mode === 'train') regional += k * railSupport(rideKm(rt, it.legs[leg].from, it.legs[leg].to));
      n += k;
    };
    // people changing here go first in line, but everybody shares a full vehicle
    for (const g of ready) {
      const k = g.n * f;
      take(g.it, g.leg, k);
      g.n -= k;
      const quit = g.n * 0.12;
      g.n -= quit;
      this.count.lost += quit;
      rt.line.today.left += quit;
    }
    rt.queue[dir][r.stop] = queue.filter((g) => {
      if (g.n > 1e-3) return true;
      this.count.lost += g.n;
      return false;
    });
    for (const it of first) {
      if (crosses?.(it.legs[0].to)) {
        // no way across: most people give up and travel another way
        const quit = it.w * 0.5;
        it.w -= quit;
        this.count.lost += quit;
        rt.line.today.left += quit;
        continue;
      }
      const k = it.w * f;
      take(it, 0, k);
      it.w -= k;
      const quit = it.w * 0.35;
      it.w -= quit;
      this.count.lost += quit;
      rt.line.today.left += quit;
    }
    r.load += n;
    const s = this.s;
    let sub = 0;
    if (rt.mode === 'bus' || rt.mode === 'tram') {
      const st = this.world.place(rt.line.stops[r.stop]).stop;
      if (st && s.concessions.includes(`${st.cc}:${st.city}`)) sub = n * SUBSIDY * s.diff.subsidy;
    } else if (regional && n > 0) sub = regional * Math.min(1, Math.max(0, RAIL_SUPPORT_PAX - rt.line.today.pax) / n) * s.diff.subsidy;
    s.cash += paid + sub;
    s.today.tickets += paid;
    s.today.subsidy += sub;
    const share = n > 0 ? adShare(rt.line, now) : 0;
    if (share > 0) {
      rt.line.ad!.pax += n * share;
      rt.line.ad!.income += (paid + sub) * share;
    }
    s.totals.modes[rt.mode] = (s.totals.modes[rt.mode] ?? 0) + n;
    rt.line.today.pax += n;
    rt.line.today.rev += paid + sub;
    this.peak(rt, r.load / cap);
  }

  private loads = new Map<string, { sum: number; n: number }>();
  private peak(rt: LineRt, f: number) {
    const x = this.loads.get(rt.line.id) ?? { sum: 0, n: 0 };
    x.sum += f * f;
    x.n += f;
    this.loads.set(rt.line.id, x);
  }
  /** Load as an average passenger experiences it, and start a new day. */
  takeLoad(line: Line): number | null {
    const x = this.loads.get(line.id);
    this.loads.delete(line.id);
    return x && x.n > 0 ? x.sum / x.n : null;
  }

  // ------------------------------------------------------------------ disruptions on the road

  /** If the line is cut ahead without replacement buses: tells whether a trip to stop `to` is impossible. */
  private blockedBeyond(rt: LineRt, r: Run): ((to: number) => boolean) | null {
    let cut = -1;
    for (let i = r.dir === 1 ? r.stop : r.stop - 1; i >= 0 && i < rt.legs.length; i += r.dir) {
      const fx = rt.legs[i].fx;
      if (fx?.closed && fx.answer === 'turn') {
        cut = i;
        break;
      }
    }
    if (cut < 0) return null;
    return r.dir === 1 ? (to) => to > cut : (to) => to <= cut;
  }

  /** Reverse at the last reachable stop; replacement buses carry people across the gap. */
  private turnBack(r: Run, rt: LineRt, buses: boolean, leg: LegRt) {
    const far = r.stop + r.dir;
    const dir = r.dir === 1 ? 0 : 1;
    const fx = leg.fx!;
    const move = (g: Group) => {
      if (!buses) {
        this.count.lost += g.n;
        this.refund(rt, g);
        return;
      }
      this.dis.payBus(fx.dis, g.n, leg.km);
      const min = 14 + leg.km * 1.45;
      if (g.it.legs[g.leg].to === far) {
        // their stop is right across the gap
        this.count.done += g.n;
        this.s.totals.pax += g.n;
        this.s.today.pax += g.n;
        this.career.delivered(g.it, g.n);
      } else this.enqueue(rt, dir as 0 | 1, far, { ...g, since: this.s.min + min });
    };
    for (const g of r.on) move(g);
    r.on = [];
    r.load = 0;
    if (buses) {
      // people waiting here to cross the gap take the bus as well
      for (const it of rt.boards[dir][r.stop]) {
        this.collect(it, 60);
        if (it.w > 0.01) {
          const n = it.w;
          it.w = 0;
          const fare = isFree(rt.line, this.s.min) ? 0 : n * it.legs[0].fare;
          this.s.cash += fare;
          this.s.today.tickets += fare;
          rt.line.today.rev += fare;
          rt.line.today.pax += n;
          move({ it, leg: 0, n, since: this.s.min });
        }
      }
      for (const g of rt.queue[dir][r.stop]) move(g);
      rt.queue[dir][r.stop] = [];
    }
    r.dir = r.dir === 1 ? -1 : 1;
    r.trip = null;
    r.phase = 'stop';
    r.t0 = this.s.min;
    const next = rt.legs[r.dir === 1 ? r.stop : r.stop - 1];
    // nothing to run on this side: wait for the line to reopen
    if (!next || (next.fx?.closed && next.fx.until > this.s.min && (next.fx.answer === 'turn' || next.fx.answer === 'bus'))) {
      r.phase = 'hold';
      r.dir = r.dir === 1 ? -1 : 1;
      this.plan(r, Math.max(this.s.min, Math.min(fx.until, this.s.min + 20)) + 0.5);
      return;
    }
    this.plan(r, this.s.min + TURN[rt.mode]);
    // depart() keeps the new direction at intermediate stops only; termini turn by themselves
  }

  private refund(rt: LineRt, g: Group) {
    const x = g.n * g.it.legs[g.leg].fare;
    this.s.cash -= x;
    this.s.today.other += x;
    rt.line.today.cost += x;
    this.s.rep = clamp(this.s.rep - g.n * 0.0003, 0, 100);
  }

  /** Service cancelled: everybody on board gets the money back. */
  sendHome(r: Run, rt: LineRt) {
    for (const g of r.on) {
      this.count.lost += g.n;
      this.refund(rt, g);
    }
    r.on = [];
    r.load = 0;
  }

  /** People still travelling or waiting, for the passenger balance. */
  inSystem(): number {
    let n = 0;
    for (const it of this.net.itins) n += it.w;
    for (const rt of this.net.rts.values()) for (const d of rt.queue) for (const q of d) for (const g of q) n += g.n;
    for (const r of this.runs.values()) for (const g of r.on) n += g.n;
    return n;
  }

  private pts = new WeakMap<object, [number, number][]>();
  /** Points along a street leg, for matching roadworks. */
  roadPoints(line: Line, i: number): [number, number][] {
    const r = line.road?.[i];
    if (!r) return [];
    let p = this.pts.get(r);
    if (!p) {
      p = [];
      const raw = decodeLine(r.g);
      // add points on long straight pieces so nothing slips through
      raw.forEach((q, k) => {
        if (k) {
          const o = raw[k - 1];
          const n = Math.min(40, Math.floor(haversineKm(o[1], o[0], q[1], q[0]) / 0.05));
          for (let j = 1; j < n; j++) p!.push([o[0] + ((q[0] - o[0]) * j) / n, o[1] + ((q[1] - o[1]) * j) / n]);
        }
        p!.push(q);
      });
      this.pts.set(r, p);
    }
    return p;
  }

  line(id: string): Line {
    const l = this.s.lines.find((x) => x.id === id);
    if (!l) throw new Error('unknown line');
    return l;
  }
}
