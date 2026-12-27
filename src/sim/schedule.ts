import type { Mode, Plan } from '../core/types';

/** Rush hours: 06:30–09:00 and 16:00–19:00. */
export const PEAKS: [number, number][] = [[390, 540], [960, 1140]];
export const EVENING = 1200;
/** Arriving within this many minutes of the timetable counts as on time. */
export const ON_TIME: Record<Mode, number> = { train: 5, tram: 3, bus: 4, coach: 10, plane: 15 };
export const HEADWAYS: Record<Mode, number[]> = {
  train: [10, 15, 20, 30, 60, 120, 180, 240],
  tram: [4, 5, 6, 8, 10, 12, 15, 20, 30],
  bus: [5, 6, 8, 10, 12, 15, 20, 30, 60],
  coach: [30, 60, 90, 120, 180, 240, 360, 720],
  plane: [60, 90, 120, 180, 240, 360, 480, 720, 1440],
};
/** Minutes at an intermediate stop and at the terminus. */
export const DWELL: Record<Mode, number> = { train: 1.5, tram: 0.5, bus: 0.5, coach: 6, plane: 40 };
export const TURN: Record<Mode, number> = { train: 9, tram: 5, bus: 5, coach: 20, plane: 40 };

export const DEFAULT_PLAN: Record<Mode, Plan> = {
  train: { peak: 30, day: 60, eve: 60, first: 330, last: 1350 },
  tram: { peak: 8, day: 10, eve: 20, first: 330, last: 1410 },
  bus: { peak: 10, day: 15, eve: 30, first: 330, last: 1380 },
  coach: { peak: 120, day: 120, eve: 240, first: 360, last: 1260 },
  plane: { peak: 240, day: 240, eve: 240, first: 390, last: 1290 },
};

export function headwayAt(p: Plan, m: number): number {
  if (m >= EVENING) return p.eve;
  return PEAKS.some(([a, b]) => m >= a && m < b) ? p.peak : p.day;
}

/** Departure minutes of one day from a terminus. */
export function slots(p: Plan): number[] {
  const out: number[] = [];
  for (let m = p.first; m <= p.last; ) {
    out.push(m);
    // step to the next departure; a change of frequency takes effect right away
    m += headwayAt(p, m);
  }
  return out;
}

/** First free departure at or after `min` (a little lateness is allowed), later than the last one taken. */
export function nextSlot(day: number[], min: number, taken: number, grace = 3): number {
  const from = Math.max(min - grace, taken + 0.01);
  let d = Math.floor(from / 1440);
  for (;;) {
    for (const s of day) if (d * 1440 + s >= from) return d * 1440 + s;
    d++;
  }
}

/** Vehicles needed to run the plan: round trip time over the shortest headway that lasts long enough to matter. */
export function vehiclesNeeded(p: Plan, cycleMin: number): number {
  const n = (h: number) => Math.ceil(cycleMin / h - 0.02);
  return Math.max(1, n(p.peak), n(p.day), n(p.eve));
}

/** Average wait in minutes: people time their arrival when services are rare. */
export function waitFor(headway: number, mode: Mode): number {
  if (mode === 'plane') return Math.min(110, headway / 5);
  if (mode === 'coach') return Math.min(45, 5 + headway / 8);
  return headway <= 12 ? headway / 2 : Math.min(40, 6 + (headway - 12) / 5);
}

// ------------------------------------------------------------------ demand over the day

export type DemandKind = 'local' | 'rail' | 'air';
const RAW: Record<DemandKind, number[]> = {
  local: [0.15, 0.05, 0.03, 0.03, 0.15, 0.6, 1.4, 2.4, 2.2, 1.2, 1.1, 1.2, 1.4, 1.3, 1.3, 1.7, 2.0, 2.1, 1.7, 1.2, 0.9, 0.8, 0.6, 0.35],
  rail: [0.05, 0.02, 0.01, 0.02, 0.15, 0.7, 1.6, 2.6, 2.1, 1.2, 0.9, 0.95, 1.1, 1.05, 1.0, 1.4, 2.1, 2.3, 1.6, 1.0, 0.75, 0.65, 0.45, 0.2],
  air: [0, 0, 0, 0, 0.2, 0.9, 1.7, 1.7, 1.5, 1.4, 1.3, 1.2, 1.2, 1.2, 1.3, 1.4, 1.5, 1.6, 1.5, 1.4, 1.2, 0.9, 0.3, 0.05],
};
/** Cumulative share of the day's trips at each minute (0..1440). */
export const CUM: Record<DemandKind, Float64Array> = Object.fromEntries(
  Object.entries(RAW).map(([k, raw]) => {
    const sum = raw.reduce((a, b) => a + b, 0) * 60;
    const c = new Float64Array(1441);
    for (let m = 0; m < 1440; m++) c[m + 1] = c[m] + raw[Math.floor(m / 60)] / sum;
    return [k, c];
  }),
) as Record<DemandKind, Float64Array>;

export function shareOfDay(kind: DemandKind, a: number, b: number): number {
  const c = CUM[kind];
  const at = (m: number) => {
    const i = Math.floor(m);
    return i >= 1440 ? c[1440] : c[i] + (c[i + 1] - c[i]) * (m - i);
  };
  return at(b) - at(a);
}
