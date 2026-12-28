import { DAY, dayOf } from '../core/state';
import type { LedgerDay, NewsItem } from '../core/types';
import { dayResult } from '../core/result';
import { estimate } from './actions';
import { countries, onHoliday, today } from './season';
import type { Sim } from './sim';

export const result = dayResult;

export type Go = { panel: 'line'; line: string } | { panel: 'lines' | 'fleet' | 'alerts' | 'events' | 'charters' | 'finance' };
export interface Point {
  key: string;
  line?: string;
  n?: number;
  x?: number;
  go?: Go;
}
export interface Summary {
  /** the day that ended last, and the usual day before it */
  day: number | null;
  result: number;
  usual: number;
  pax: number;
  usualPax: number;
  good: Point[];
  bad: Point[];
  next: Point;
  /** how busy travel was that day, 1 = average, and who had school holidays */
  season: number;
  holiday: string | null;
  news: NewsItem[];
}

/** What went well yesterday, what did not, and the most useful thing to do now. */
export function summary(sim: Sim): Summary {
  const { s, net } = sim;
  const past = s.ledger.slice(-8);
  const last = past.at(-1);
  const before = past.slice(0, -1);
  const avg = (f: (d: LedgerDay) => number) => (before.length ? before.reduce((a, d) => a + f(d), 0) / before.length : 0);
  const good: Point[] = [];
  const bad: Point[] = [];
  const lines = s.lines.flatMap((l) => {
    const h = l.hist.at(-1);
    const rt = net.rts.get(l.id);
    if (!h || !rt || l.paused) return [];
    const week = l.hist.slice(-7);
    return [{ l, h, rt, profit: h.rev - h.cost, week: week.reduce((a, d) => a + d.rev - d.cost, 0) / week.length, left: h.left / Math.max(1, h.pax + h.left), short: rt.need - rt.have }];
  });
  const line = (l: { id: string }): { line: string; go: Go } => ({ line: l.id, go: { panel: 'line', line: l.id } });
  const by = <T>(list: T[], f: (x: T) => number) => [...list].sort((a, b) => f(b) - f(a));

  const best = by(lines, (x) => x.profit)[0];
  if (best && best.profit > 0) good.push({ key: lines.length > 1 ? 'best' : 'only', x: best.profit, ...line(best.l) });
  const up = by(lines.filter((x) => x.l.hist.length >= 8 && x.l !== best?.l), (x) => x.h.pax / Math.max(1, x.l.hist.at(-8)!.pax))[0];
  if (up && up.h.pax > up.l.hist.at(-8)!.pax * 1.05 && up.h.pax > 50) good.push({ key: 'grows', n: up.h.pax / Math.max(1, up.l.hist.at(-8)!.pax) - 1, ...line(up.l) });
  const loved = by(lines.filter((x) => x.l.regulars > 0.25), (x) => x.l.regulars)[0];
  if (loved) good.push({ key: 'loved', n: loved.l.regulars, ...line(loved.l) });
  for (const { l } of lines) if (l.ad && !l.ad.done && l.ad.pax >= 1) good.push({ key: 'ad', n: Math.round(l.ad.pax), ...line(l) });
  if (last?.charter && last.charter > 0) good.push({ key: 'charter', x: last.charter, go: { panel: 'charters' } });

  const open = s.disruptions.filter((d) => d.hits.some((h) => !d.answer[h.line])).length;
  if (open) bad.push({ key: 'open', n: open, go: { panel: 'alerts' } });
  const short = by(lines.filter((x) => x.short > 0), (x) => x.short / x.rt.need)[0];
  if (short) bad.push({ key: 'short', n: short.short, ...line(short.l) });
  const full = by(lines.filter((x) => x.left > 0.05 && x.h.left > 10), (x) => x.h.left)[0];
  if (full) bad.push({ key: 'full', n: Math.round(full.h.left), ...line(full.l) });
  const loss = by(lines.filter((x) => x.profit < 0 && x.week < 0), (x) => -x.week)[0];
  if (loss) bad.push({ key: 'loss', x: -loss.week, ...line(loss.l) });
  const late = by(lines.filter((x) => x.l.punct < 0.78), (x) => -x.l.punct)[0];
  if (late) bad.push({ key: 'late', n: late.l.punct, ...line(late.l) });
  const idle = s.vehicles.filter((v) => !v.line && !v.charter).length;
  if (idle) bad.push({ key: 'idle', n: idle, go: { panel: 'fleet' } });

  // lines that will not cope with the weeks to come
  const day = dayOf(s.min);
  const mix = sim.world.seasons.mix(net.itins);
  const soon = by(lines.flatMap((x) => {
    const [now, ...later] = sim.world.seasons.line(x.rt, mix, [day, day + 7, day + 14, day + 21, day + 28]);
    const up = Math.max(...later) / now - 1;
    return up > 0.15 && x.short <= 0 && estimate(sim, net, x.rt, false, x.rt, Math.max(...later)).peak > 1.05 ? [{ ...x, up }] : [];
  }), (x) => x.up)[0];
  if (soon) bad.push({ key: 'season', n: soon.up, ...line(soon.l) });

  // the first that applies is the most useful
  const offers = s.charters.filter((c) => c.state === 'offer').length;
  const quiet = by(lines.filter((x) => x.l.crowd < 0.6 && x.week > 0 && !(x.l.ad && x.l.ad.end + 30 * DAY > s.min) && (x.l.fame < 0.9 || x.l.crowd < 0.45)), (x) => x.h.rev * (1.4 - x.l.fame))[0];
  let next: Point = { key: 'grow', go: { panel: 'lines' } };
  if (!s.lines.length) next = { key: 'start', go: { panel: 'lines' } };
  else if (open) next = { key: 'open', n: open, go: { panel: 'alerts' } };
  else if (short) next = { key: 'short', n: short.short, ...line(short.l) };
  else if (s.cash < 0 && !s.rich) next = { key: 'debt', go: { panel: 'finance' } };
  else if (full) next = { key: 'full', n: Math.round(full.h.left), ...line(full.l) };
  else if (soon) next = { key: 'season', n: soon.up, ...line(soon.l) };
  else if (loss && loss.l.fame < 0.85) next = { key: 'known', n: loss.l.fame, ...line(loss.l) };
  else if (loss) next = { key: 'loss', ...line(loss.l) };
  else if (offers) next = { key: 'offers', n: offers, go: { panel: 'charters' } };
  else if (quiet) next = { key: 'promote', ...line(quiet.l) };

  const from = last ? last.day * DAY : 0;
  return {
    day: last?.day ?? null, result: last ? result(last) : 0, usual: avg(result), pax: last?.pax ?? 0, usualPax: avg((d) => d.pax),
    season: last ? today(sim, last.day) : 1,
    holiday: last ? countries(sim).find((cc) => onHoliday(cc, last.day) > 0.5) ?? null : null,
    good: good.slice(0, 4), bad: bad.slice(0, 4), next,
    news: s.news.filter((n) => n.min > from && n.tone !== 'info' && /goal|contract|charter|eventOver|adOver|freeOver|built/i.test(n.key)).slice(0, 4),
  };
}
