import type { Forecast } from '../sim/actions';
import type { Option } from '../sim/disruptions';
import type { GameState, LngLat, Mode } from './types';

/** A line as the map and panels need it. Rail legs list data-file edges; the page adds their geometry. */
export interface LineView {
  id: string;
  mode: Mode;
  ok: boolean;
  err: string | null;
  errArgs?: { a: string; b: string };
  have: number;
  need: number;
  cap: number;
  cycle: number;
  run: number;
  km: number;
  legs: LegView[];
}
export interface LegView {
  from: LngLat;
  to: LngLat;
  km: number;
  min: number;
  busy: number;
  /** [edge index in the data file, 1 = reversed]; -1 = straight link built by the player */
  rail?: [number, 0 | 1, LngLat, LngLat][];
  road?: string;
  detour?: [number, 0 | 1, LngLat, LngLat][];
  hit?: { id: string; closed: boolean; answer: string };
}
/** [vehicle id, line index, leg, direction, phase, t0, t1, load, stop] */
export type VehView = [string, number, number, 1 | -1, 0 | 1 | 2 | 3, number, number, number, number];

export interface Tick {
  min: number;
  speed: number;
  veh: VehView[];
  lineIds: string[];
}
export interface NetView {
  version: number;
  lines: LineView[];
}
export type Slim = Omit<GameState, 'lines' | 'runs'> & { lines: Omit<GameState['lines'][number], 'road'>[] };

export type HostEvent =
  | { ev: 'tick'; data: Tick }
  | { ev: 'net'; data: NetView }
  | { ev: 'state'; data: Slim }
  | { ev: 'alert'; data: { id: string; pause: boolean } }
  | { ev: 'save'; data: GameState };

export interface PlaceInfo {
  id: string;
  /** daily passengers on us: boardings per line */
  lines: { id: string; daily: number }[];
  /** passengers we could carry, by destination */
  top: { id: string; name: string; cc: string; pool: number; ours: number }[];
  waiting: number;
  stationCost: number;
  gateCost: number;
}
export interface DisruptionInfo {
  place: string;
  lines: { line: string; name: string; mode: Mode; color: string; options: Option[]; answer?: string }[];
}
export type Expect = Omit<Forecast, 'others' | 'now' | 'year'>;

export interface LiveArea {
  /** countries our trains run in */
  rail: string[];
  /** around each street line: [west, south, east, north] */
  boxes: { mode: Mode; cc: string[]; box: [number, number, number, number] }[];
  airports: string[];
}
