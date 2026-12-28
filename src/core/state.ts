import type { DayStat, Difficulty, GameState, LedgerDay, NewsItem } from './types';

export const START_YEAR = 2026;
export const DAY = 1440;

export const DIFFS: Record<'relaxed' | 'normal' | 'hard' | 'realistic', Difficulty> = {
  relaxed: { id: 'relaxed', cash: 40e6, demand: 1.5, cost: 0.75, comp: 0.82, incidents: 0.5, severity: 0.7, decide: 180, subsidy: 1.5, loanRate: 0.03 },
  normal: { id: 'normal', cash: 25e6, demand: 1.05, cost: 0.95, comp: 0.95, incidents: 1, severity: 1, decide: 120, subsidy: 1, loanRate: 0.045 },
  hard: { id: 'hard', cash: 14e6, demand: 0.9, cost: 1.1, comp: 1.08, incidents: 1.7, severity: 1.3, decide: 75, subsidy: 0.85, loanRate: 0.06 },
  realistic: { id: 'realistic', cash: 18e6, demand: 0.85, cost: 1.15, comp: 1.12, incidents: 2.2, severity: 1.4, decide: 60, subsidy: 0.9, loanRate: 0.055 },
};

/** How many people already know a line on its first day. */
export const FAME0: Record<Difficulty['id'], number> = { relaxed: 0.8, normal: 0.6, hard: 0.5, realistic: 0.45, custom: 0.6 };

/** Bring a game saved by an earlier version up to date: today's balance for the standard levels, and fields that are new. */
export function modernize(s: GameState): GameState {
  if (s.diff.id !== 'custom') s.diff = { ...DIFFS[s.diff.id] };
  s.events ??= [];
  s.charters ??= [];
  s.clients ??= {};
  // lines from before regulars were counted: people have had time to get used to them
  for (const l of s.lines) l.regulars ??= Math.min(0.3, Math.max(0, dayOf(s.min) - l.openedDay) * 0.005) * l.punct;
  return s;
}

export const emptyDay = (): DayStat => ({ pax: 0, rev: 0, cost: 0, left: 0, trips: 0, late: 0 });
export const emptyLedger = (day: number): LedgerDay => ({
  day, tickets: 0, subsidy: 0, shops: 0, running: 0, crew: 0, access: 0, upkeep: 0, other: 0, invest: 0, cash: 0, pax: 0, charter: 0,
});

export interface NewGameOptions {
  mode: 'career' | 'free';
  name: string;
  color: string;
  cc: string;
  city: string;
  lat: number;
  lon: number;
  diff: Difficulty;
  rich?: boolean;
  live?: GameState['live'];
  seed?: number;
}

export function newGame(o: NewGameOptions): GameState {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  return {
    v: 1, mode: o.mode, diff: { ...o.diff }, rich: !!o.rich, autoPause: true, seed, rng: seed,
    company: { name: o.name, color: o.color, cc: o.cc, city: o.city, lat: o.lat, lon: o.lon },
    live: o.live ?? { trains: 'sim', weather: 'sim', roads: 'sim' },
    // Monday 5 January 2026, 05:00
    cash: o.diff.cash, loan: 0, rep: 50, min: 4 * DAY + 300, uid: 1,
    licences: o.mode === 'free' ? [] : [o.cc],
    concessions: [], stops: [], presence: {}, gates: {}, depots: [], vehicles: [], lines: [], growth: {}, disruptions: [], events: [], seenLive: [], liveHit: { trains: -1e9, roads: -1e9 },
    weather: {}, infra: {}, links: [], projects: [], goals: [], contracts: [], charters: [], clients: {}, ledger: [], today: emptyLedger(4),
    totals: { pax: 0, transfers: 0, modes: {}, solved: 0 }, news: [],
  };
}

export const dayOf = (min: number) => Math.floor(min / DAY);
export const gameDate = (min: number) => new Date(Date.UTC(START_YEAR, 0, 1) + min * 60000);
/** 0 = weekday, 1 = Saturday, 2 = Sunday */
export function dayType(day: number): 0 | 1 | 2 {
  const d = (day + 4) % 7; // 1 January 2026 is a Thursday
  return d === 6 ? 1 : d === 0 ? 2 : 0;
}
export const nextId = (s: GameState, p: string) => `${p}${(s.uid++).toString(36)}`;

export function news(s: GameState, key: string, tone: NewsItem['tone'], args?: NewsItem['args']) {
  s.news.unshift({ min: s.min, key, tone, args });
  if (s.news.length > 60) s.news.length = 60;
}
