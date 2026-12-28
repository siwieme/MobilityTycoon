import { DAY, dayOf, dayType, news } from '../core/state';
import type { AdKind, DealKind, Line } from '../core/types';
import { clamp } from '../core/util';
import { estimate, type Expected } from './actions';
import { rideFare } from './network';
import type { Sim } from './sim';

/**
 * How a line gets its passengers over time:
 * - `fame`: the share of people who know it exists; grows by itself, faster with advertising
 * - `regulars`: the share of passengers who come back because they are satisfied; bring others along
 * - campaigns and offers: extra curiosity for a while, part of which turns into regulars
 */
export const ADS: Record<AdKind, { days: number; lift: number; fame: number; base: number }> = {
  local: { days: 14, lift: 0.08, fame: 0.008, base: 1500 },
  online: { days: 21, lift: 0.13, fame: 0.016, base: 4000 },
  big: { days: 30, lift: 0.22, fame: 0.03, base: 20000 },
};
export const AD_KINDS = Object.keys(ADS) as AdKind[];
/** After a campaign, interest fades over this many days. */
export const FADE = 14;
/** Days until people are open to a new campaign for the same line again. */
const REST = 45;
/** A free weekend draws this many times the usual crowd, and can be repeated after so many days. */
export const FREE_LIFT = 1.9;
export const FREE_PAUSE = 60;
export const DEALS: Record<DealKind, { price: number }> = { day: { price: 0.9 }, pass: { price: 0.83 } };
const DAY_TICKET_WEEKEND = 1.25;
/** Largest possible share of regulars, without and with season tickets. */
export const REGULARS_MAX = 0.6;
export const REGULARS_PASS = 0.75;
/** Extra passengers when everybody would be a regular. */
export const REGULARS_LIFT = 0.5;

/** Part of the ticket price that passengers pay on average with the offers of this line. */
export const dealPrice = (l: Line) => (l.deals ?? []).reduce((a, d) => a * DEALS[d].price, 1);
export const isFree = (l: Line, min: number) => !!l.free && l.free.start <= min && min < l.free.end;

/** Extra interest from the last campaign: 0.2 = 20% more people. */
export function adLift(l: Line, min: number): number {
  const a = l.ad;
  if (!a || min < a.start) return 0;
  const f = min < a.end ? 1 : 1 - (min - a.end) / DAY / FADE;
  return f > 0 ? ADS[a.kind].lift * a.fresh * f : 0;
}
/** Part of today's passengers who come because of the campaign: interest, and people who learned about the line. */
export function adShare(l: Line, min: number): number {
  const a = l.ad;
  if (!a || min < a.start || min >= a.end + FADE * DAY) return 0;
  return Math.max(0, 1 - 1 / ((1 + adLift(l, min)) * (l.fame / Math.max(0.01, a.known))));
}
/** All temporary interest in a line, 1 = none. */
export function hype(l: Line, min: number): number {
  let x = 1 + adLift(l, min);
  if (isFree(l, min)) x *= FREE_LIFT;
  if (l.deals?.includes('day') && dayType(dayOf(min)) !== 0) x *= DAY_TICKET_WEEKEND;
  return x;
}
/** How well a new campaign works so soon after the previous one. */
export function freshness(l: Line, min: number): number {
  return l.ad ? clamp(0.4 + (0.6 * (min - l.ad.end)) / DAY / REST, 0.4, 1) : 1;
}

export interface Mood {
  /** points lost to each cause, 0..1; negative = a plus */
  late: number;
  full: number;
  price: number;
  comfort: number;
  /** satisfied passengers, 0..1 */
  happy: number;
  /** where the share of regulars is heading */
  goal: number;
}
/** What passengers think of the line, from the last few days. */
export function mood(l: Line, comfort: number): Mood {
  const h = l.hist.slice(-3);
  const left = h.reduce((a, d) => a + d.left, 0) / Math.max(1, h.reduce((a, d) => a + d.pax + d.left, 0));
  const fare = l.fare * dealPrice(l);
  const m = {
    late: clamp((0.92 - l.punct) * 2.2, 0, 1),
    full: clamp(left * 2.5 + Math.max(0, l.crowd - 0.9) * 1.5, 0, 1),
    price: clamp((fare - 1) * 0.5, -0.06, 0.5),
    comfort: clamp((3 - comfort) * 0.06, -0.12, 0.12),
  };
  const happy = clamp(1 - m.late - m.full - m.price - m.comfort, 0, 1);
  return { ...m, happy, goal: happy * (l.deals?.includes('pass') ? REGULARS_PASS : REGULARS_MAX) };
}

/** Midnight: more people know the line, and satisfied passengers become regulars. Slowly up, faster down. */
export function habits(l: Line, comfort: number, min: number) {
  // the day that just ended counts, not the one that begins
  const h = hype(l, min - 1);
  const ad = l.ad && l.ad.start < min && min <= l.ad.end ? ADS[l.ad.kind].fame * l.ad.fresh : 0;
  const usual = 0.02 * (0.4 + l.punct * 0.6);
  if (l.ad) l.ad.known = Math.min(l.fame, l.ad.known + usual);
  l.fame = Math.min(1, l.fame + usual + ad + (isFree(l, min - 1) ? 0.05 : 0));
  const goal = mood(l, comfort).goal;
  const speed = goal > l.regulars ? 0.02 * (1 + 5 * (h - 1)) * (l.deals?.includes('pass') ? 1.6 : 1) : 0.05;
  l.regulars = clamp(l.regulars + (goal - l.regulars) * Math.min(0.2, speed), 0, 1);
}

/** Midnight: tell what a finished campaign brought. */
export function closeAds(sim: Sim) {
  const s = sim.s;
  for (const l of s.lines) {
    if (l.ad && !l.ad.done && l.ad.end + FADE * DAY <= s.min) {
      l.ad.done = true;
      if (l.ad.pax >= 1) news(s, 'news.adOver', 'good', { line: l.name, n: Math.round(l.ad.pax), income: Math.round(l.ad.income) });
    }
    if (l.free && l.free.end === s.min) news(s, 'news.freeOver', 'good', { line: l.name, pct: Math.round(l.regulars * 100) });
  }
}

const round = (x: number) => Math.round(x / 500) * 500;

/** Everything the page shows about how popular a line is, and what each measure should bring. */
export function popularity(sim: Sim, id: string) {
  const { s, net } = sim;
  const l = sim.line(id);
  const rt = net.rts.get(id);
  if (!rt) return null;
  const now = estimate(sim, net, rt);
  // people who travel here by any means, and what they would pay us
  let market = 0;
  for (const it of net.itins) for (const g of it.legs) if (g.l === rt) market += it.pool * s.diff.demand * rideFare(rt, g.from, g.to);
  const grid = [0.4, 0.7, 1, 1.15, 1.4, 1.8, 2.4].map((k) => ({ k, f: k === 1 ? now : estimate(sim, net, rt, false, rt, k) }));
  const at = (k: number, what: (f: Expected) => number) => {
    const i = Math.max(1, grid.findIndex((g) => g.k >= k));
    const [a, b] = [grid[i - 1], grid[i]];
    return what(a.f) + ((what(b.f) - what(a.f)) * (clamp(k, 0.4, 2.4) - a.k)) / (b.k - a.k);
  };
  const fresh = freshness(l, s.min);
  // a campaign in a quiet season reaches fewer travellers
  const today = dayOf(s.min);
  const season = sim.world.seasons.line(rt, sim.world.seasons.mix(net.itins), Array.from({ length: 45 }, (_, i) => today + i));
  const ads = AD_KINDS.map((kind) => {
    const a = ADS[kind];
    let pax = 0;
    let income = 0;
    let [w, wo] = [l.fame, l.fame];
    const usual = 0.02 * (0.4 + l.punct * 0.6);
    for (let d = 0; d < a.days + FADE; d++) {
      const lift = a.lift * fresh * (d < a.days ? 1 : 1 - (d - a.days) / FADE);
      const [k, k0] = [season[d] * (w / l.fame) * (1 + lift), (season[d] * wo) / l.fame];
      pax += at(k, (f) => f.pax) - at(k0, (f) => f.pax);
      income += at(k, (f) => f.rev) - at(k0, (f) => f.rev);
      w = Math.min(1, w + usual + (d < a.days ? a.fame * fresh : 0));
      wo = Math.min(1, wo + usual);
    }
    return { kind, days: a.days, cost: round(a.base * s.diff.cost + market * a.lift * a.days * 0.18), pax: Math.max(0, pax), income: Math.max(0, income) };
  });
  const wk = net.itins.filter((it) => it.legs.some((g) => g.l === rt));
  const sum = wk.reduce((a, it) => a + it.base, 0);
  const weekend = (sum ? wk.reduce((a, it) => a + it.base * (it.sat + it.sun), 0) / sum : 1.2) * season[Math.min(44, dayOf(nextWeekend(s.min)) - today)];
  return {
    mood: mood(l, rt.comfort), hype: hype(l, s.min), fresh, ads,
    /** hardly any seats left at busy hours: more interest would mean more people left behind */
    full: now.peak > 1.02 || l.crowd > 0.9,
    freeCost: Math.round((now.rev - now.support) * weekend),
    freeFrom: l.free ? l.free.end + FREE_PAUSE * DAY : 0,
    weekend: nextWeekend(s.min),
  };
}
/** Midnight before the next Saturday that is not today. */
export function nextWeekend(min: number): number {
  let d = dayOf(min) + 1;
  while (dayType(d) !== 1) d++;
  return d * DAY;
}

/** What the player can do to make a line more popular. */
export class Promotion {
  constructor(private sim: Sim) {}

  advertise(id: string, kind: AdKind) {
    const { s, net } = this.sim;
    const l = this.sim.line(id);
    if (l.ad && s.min < l.ad.end) throw new Error('have');
    const x = popularity(this.sim, id)?.ads.find((a) => a.kind === kind);
    if (!x || l.paused) throw new Error('other');
    this.pay(x.cost);
    l.today.cost += x.cost;
    l.ad = { kind, start: s.min, end: s.min + ADS[kind].days * DAY, paid: x.cost, fresh: freshness(l, s.min), known: l.fame, pax: 0, income: 0 };
    net.volumes();
  }
  freeWeekend(id: string) {
    const { s } = this.sim;
    const l = this.sim.line(id);
    if (l.mode === 'plane') throw new Error('other');
    if (l.free && s.min < l.free.end + FREE_PAUSE * DAY) throw new Error('soon');
    const start = nextWeekend(s.min);
    l.free = { start, end: start + 2 * DAY };
  }
  deal(id: string, kind: DealKind, on: boolean) {
    const l = this.sim.line(id);
    l.deals = (l.deals ?? []).filter((d) => d !== kind);
    if (on) l.deals.push(kind);
    // tickets cost less, so journeys and choices change
    this.sim.touch();
    this.sim.refresh();
  }
  private pay(x: number) {
    const s = this.sim.s;
    if (!s.rich && s.cash < x) throw new Error('money');
    s.cash -= x;
    s.today.other += x;
  }
}
