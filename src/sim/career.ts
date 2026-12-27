import { haversineKm } from '../core/geo';
import { dayOf, news, nextId } from '../core/state';
import type { Contract, GameState, Mode } from '../core/types';
import type { Itin } from './network';
import type { Sim } from './sim';
import type { CityRec } from './world';

export interface Goal {
  id: string;
  chapter: number;
  reward: number;
  rep: number;
  /** progress and target */
  at: (sim: Sim) => [number, number];
}

const avgPax = (s: GameState) => {
  const l = s.ledger.slice(-7);
  return l.length ? l.reduce((a, d) => a + d.pax, 0) / l.length : 0;
};
const modeLines = (s: GameState, ms: Mode[]) => s.lines.filter((l) => ms.includes(l.mode) && l.hist.some((h) => h.pax > 0)).length;
const profit7 = (s: GameState) => s.ledger.slice(-7).reduce((a, d) => a + d.tickets + d.subsidy + d.shops - d.running - d.crew - d.access - d.upkeep - d.other, 0);
const countries = (sim: Sim) => new Set(sim.s.lines.filter((l) => l.hist.some((h) => h.pax > 0)).flatMap((l) => l.stops.map((x) => sim.world.places.get(x)?.cc ?? ''))).size;
const cross = (sim: Sim) => sim.s.lines.filter((l) => l.hist.some((h) => h.pax > 0) && new Set(l.stops.map((x) => sim.world.places.get(x)?.cc)).size > 1).length;

/** Chapters: 1 local, 2 regional, 3 national, 4 international, 5 one network. */
export const GOALS: Goal[] = [
  { id: 'first', chapter: 1, reward: 500_000, rep: 1, at: (x) => [modeLines(x.s, ['bus', 'tram', 'coach', 'train', 'plane']), 1] },
  { id: 'profit', chapter: 1, reward: 1_000_000, rep: 1, at: (x) => [x.s.ledger.length >= 7 && profit7(x.s) > 0 ? 1 : 0, 1] },
  { id: 'pax1', chapter: 1, reward: 1_500_000, rep: 1, at: (x) => [avgPax(x.s), 2_000] },
  { id: 'solve1', chapter: 1, reward: 500_000, rep: 1, at: (x) => [x.s.totals.solved, 3] },
  { id: 'lines3', chapter: 2, reward: 2_000_000, rep: 1, at: (x) => [x.s.lines.filter((l) => l.hist.some((h) => h.pax > 0)).length, 3] },
  { id: 'transfer', chapter: 2, reward: 2_500_000, rep: 2, at: (x) => [x.s.totals.transfers, 10_000] },
  { id: 'pax2', chapter: 2, reward: 3_000_000, rep: 1, at: (x) => [avgPax(x.s), 10_000] },
  { id: 'two', chapter: 2, reward: 3_000_000, rep: 2, at: (x) => [(['bus', 'tram', 'coach', 'train', 'plane'] as Mode[]).filter((m) => modeLines(x.s, [m])).length, 2] },
  { id: 'pax3', chapter: 3, reward: 8_000_000, rep: 2, at: (x) => [avgPax(x.s), 40_000] },
  { id: 'rep', chapter: 3, reward: 5_000_000, rep: 0, at: (x) => [x.s.rep, 65] },
  { id: 'punct', chapter: 3, reward: 5_000_000, rep: 2, at: (x) => [x.s.lines.length >= 5 ? Math.min(...x.s.lines.map((l) => l.punct)) * 100 : 0, 85] },
  { id: 'cross', chapter: 4, reward: 8_000_000, rep: 2, at: (x) => [cross(x), 1] },
  { id: 'cc3', chapter: 4, reward: 12_000_000, rep: 2, at: (x) => [countries(x), 3] },
  { id: 'fly', chapter: 4, reward: 8_000_000, rep: 2, at: (x) => [x.s.totals.modes.plane ?? 0, 25_000] },
  { id: 'pax4', chapter: 5, reward: 25_000_000, rep: 3, at: (x) => [avgPax(x.s), 150_000] },
  { id: 'all', chapter: 5, reward: 25_000_000, rep: 3, at: (x) => [(['bus', 'tram', 'train', 'plane'] as Mode[]).filter((m) => modeLines(x.s, [m])).length, 4] },
  { id: 'cc6', chapter: 5, reward: 40_000_000, rep: 3, at: (x) => [countries(x), 6] },
];

export class Career {
  private city = new Map<string, string>();
  constructor(private sim: Sim) {}

  /** The chapter the player is in: the first one with open goals. */
  chapter(): number {
    return GOALS.find((g) => !this.sim.s.goals.includes(g.id))?.chapter ?? 6;
  }

  daily() {
    const s = this.sim.s;
    if (s.mode === 'career') {
      const ch = this.chapter();
      for (const g of GOALS) {
        if (s.goals.includes(g.id) || g.chapter > ch + 1) continue;
        const [a, b] = g.at(this.sim);
        if (a < b) continue;
        s.goals.push(g.id);
        s.cash += g.reward;
        s.rep = Math.min(100, s.rep + g.rep);
        news(s, 'news.goal', 'good', { goal: g.id, reward: g.reward });
      }
    }
    for (const c of [...s.contracts]) {
      if (c.accepted && c.got >= c.need) {
        s.contracts.splice(s.contracts.indexOf(c), 1);
        s.cash += c.reward;
        s.rep = Math.min(100, s.rep + 1);
        news(s, 'news.contract', 'good', { a: c.a.slice(3), b: c.b.slice(3), reward: c.reward });
      } else if (c.until < s.min) {
        s.contracts.splice(s.contracts.indexOf(c), 1);
        if (c.accepted) {
          s.rep = Math.max(0, s.rep - 1);
          news(s, 'news.contractLost', 'bad', { a: c.a.slice(3), b: c.b.slice(3) });
        }
      }
    }
    if (s.mode === 'career' && dayOf(s.min) % 3 === 0 && s.contracts.filter((c) => !c.accepted).length < 3) this.offer();
  }

  /** A city wants a better connection to another one. */
  offer(): Contract | null {
    const s = this.sim.s;
    const w = this.sim.world;
    const rng = this.sim.rng;
    const homes: { lat: number; lon: number }[] = [s.company, ...s.lines.flatMap((l) => l.stops.map((x) => w.places.get(x)!).filter(Boolean))];
    const h = rng.pick(homes);
    const allowed = (c: CityRec) => s.mode === 'free' || s.licences.includes(c.cc);
    const reach = [40, 90, 200, 500, 900, 900][this.chapter() - 1];
    const from = w.cityGrid.near(h.lat, h.lon, 25).map((x) => x.item).filter((c) => c.pop > 15_000 && allowed(c));
    if (!from.length) return null;
    const a = from.slice(0, 6)[Math.floor(rng.next() * Math.min(6, from.length))];
    const to = w.cityGrid.near(a.lat, a.lon, reach).filter((x) => x.km > 8 && x.item.pop > 25_000 && allowed(x.item)).map((x) => x.item);
    if (!to.length) return null;
    const b = rng.pick(to);
    const km = haversineKm(a.lat, a.lon, b.lat, b.lon);
    const need = Math.max(150, Math.round(((Math.sqrt(a.pop * b.pop) * 0.05) / (1 + km / 60)) / 50) * 50);
    const c: Contract = {
      id: nextId(s, 'c'), a: `${a.cc}:${a.name}`, b: `${b.cc}:${b.name}`, need, got: 0,
      reward: Math.round((need * (22 + km * 0.9) + 150_000 + km * 2500) / 10_000) * 10_000,
      until: s.min + 60 * 1440, accepted: false,
    };
    if (s.contracts.some((x) => x.a === c.a && x.b === c.b)) return null;
    s.contracts.push(c);
    return c;
  }

  private cityOf(id: string): string {
    let c = this.city.get(id);
    if (c === undefined) {
      const p = this.sim.world.places.get(id);
      const r = p?.stop ? { cc: p.cc, name: p.stop.city } : p && this.sim.world.cityAt(p.lat, p.lon);
      c = r ? `${r.cc}:${r.name}` : '';
      this.city.set(id, c);
    }
    return c;
  }
  delivered(it: Itin, n: number) {
    const open = this.sim.s.contracts;
    if (!open.length) return;
    for (const c of open) {
      if (!c.accepted) continue;
      const o = this.cityOf(it.o);
      const d = this.cityOf(it.d);
      if ((o === c.a && d === c.b) || (o === c.b && d === c.a)) c.got += n;
    }
  }
}
