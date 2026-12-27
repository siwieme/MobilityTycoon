import { PbfReader } from 'pbf';

/** Just enough of GTFS-realtime: service alerts, and trains that are cancelled or very late. */
export interface Alert {
  id: string;
  /** [start, end] in seconds, 0 = open */
  periods: [number, number][];
  informed: { agency?: string; route?: string; routeType?: number; trip?: string; stop?: string }[];
  cause: number;
  effect: number;
  head: string;
  text: string;
}
export interface Trip {
  trip: string;
  route: string;
  cancelled: boolean;
  /** stops that are skipped, or all known stops */
  skipped: string[];
  stops: string[];
  delay: number;
}

type Fields<T> = Record<number, (into: T, p: PbfReader) => void>;
function message<T>(p: PbfReader, into: T, f: Fields<T>, end = p.readVarint() + p.pos): T {
  p.readFields((tag, x, q) => f[tag]?.(x, q), into, end);
  return into;
}
/** The text in the wanted language, else the first one. */
function text(p: PbfReader): string {
  const all: { t: string; l: string }[] = [];
  message(p, all, { 1: (a, q) => a.push(message(q, { t: '', l: '' }, { 1: (x, r) => (x.t = r.readString()), 2: (x, r) => (x.l = r.readString()) })) });
  return (all.find((x) => x.l.startsWith('en')) ?? all[0])?.t ?? '';
}

export function decode(buf: Uint8Array, want: { alerts?: boolean; trips?: boolean }): { alerts: Alert[]; trips: Trip[] } {
  const alerts: Alert[] = [];
  const trips: Trip[] = [];
  const p = new PbfReader(buf);
  p.readFields((tag, _, top) => {
    if (tag !== 2) return;
    message(top, { id: '' }, {
      1: (e, q) => (e.id = q.readString()),
      3: (_e, q) => {
        if (!want.trips) return;
        trips.push(message(q, { trip: '', route: '', cancelled: false, skipped: [], stops: [], delay: 0 } as Trip, {
          1: (t, r) => message(r, t, { 1: (x, s) => (x.trip = s.readString()), 4: (x, s) => (x.cancelled = s.readVarint() === 3), 5: (x, s) => (x.route = s.readString()) }),
          2: (t, r) => {
            const u = message(r, { stop: '', rel: 0, delay: 0 }, {
              2: (x, s) => message(s, x, { 1: (y, z) => (y.delay = z.readVarint(true)) }),
              3: (x, s) => message(s, x, { 1: (y, z) => (y.delay = z.readVarint(true)) }),
              4: (x, s) => (x.stop = s.readString()),
              5: (x, s) => (x.rel = s.readVarint()),
            });
            t.stops.push(u.stop);
            if (u.rel === 1) t.skipped.push(u.stop);
            t.delay = Math.max(t.delay, u.delay);
          },
        }));
      },
      5: (e, q) => {
        if (!want.alerts) return;
        alerts.push(message(q, { id: e.id, periods: [], informed: [], cause: 0, effect: 0, head: '', text: '' } as Alert, {
          1: (a, r) => a.periods.push(message(r, [0, 0] as [number, number], { 1: (x, s) => (x[0] = s.readVarint()), 2: (x, s) => (x[1] = s.readVarint()) })),
          5: (a, r) => a.informed.push(message(r, {} as Alert['informed'][number], {
            1: (x, s) => (x.agency = s.readString()),
            2: (x, s) => (x.route = s.readString()),
            3: (x, s) => (x.routeType = s.readVarint()),
            4: (x, s) => message(s, x, { 1: (y, z) => (y.trip = z.readString()), 5: (y, z) => (y.route ??= z.readString()) }),
            5: (x, s) => (x.stop = s.readString()),
          })),
          6: (a, r) => (a.cause = r.readVarint()),
          7: (a, r) => (a.effect = r.readVarint()),
          10: (a, r) => (a.head = text(r)),
          11: (a, r) => (a.text = text(r)),
        }));
      },
    });
  }, null);
  return { alerts, trips };
}
