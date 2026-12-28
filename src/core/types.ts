export type LngLat = [number, number];
export type Mode = 'train' | 'tram' | 'bus' | 'coach' | 'plane';
export const MODES: Mode[] = ['train', 'tram', 'bus', 'coach', 'plane'];
export type DepotKind = 'rail' | 'tram' | 'road' | 'air';
export const depotKind = (m: Mode): DepotKind => (m === 'train' ? 'rail' : m === 'tram' ? 'tram' : m === 'plane' ? 'air' : 'road');

// ------------------------------------------------------------------ static data (public/data)

export interface RailNode {
  id: string;
  name: string;
  alt?: string;
  lat: number;
  lon: number;
  cc: string;
  /** journeys starting here on an average weekday, all operators */
  pax: number;
  /** thousands of people around who use this station for long journeys */
  hub?: number;
  /** Saturday / Sunday relative to a weekday */
  sat?: number;
  sun?: number;
  we?: number;
  /** boardings including transfers (Belgium) */
  brd?: number;
  /** 1 = a real published count, otherwise an estimate */
  real?: 1;
}
/** [a, b, km, tracks, voltage in kV (0 = no wires), vmax, gauge in mm (0 = dual), line] */
export type RawEdge = [number, number, number, number, number, number, number, string];

export interface Airport {
  id: string;
  icao: string;
  name: string;
  city: string;
  cc: string;
  lat: number;
  lon: number;
  runway: number;
  /** yearly passengers in millions */
  paxM: number;
  /** false = destination only (outside the launch countries) */
  core: boolean;
  /** station id at the airport */
  rail: string | null;
}
/** [name, country, lat, lon, population] */
export type City = [string, string, number, number, number];

export interface VehicleType {
  id: string;
  kind: Mode;
  name: string;
  op: string;
  cc: string;
  year: number;
  price: number;
  cap: number;
  vmax: number;
  comfort: number;
  rel: number;
  maint: number;
  km: number;
  power: string;
  /** kV systems for trains */
  volts: number[];
  /** track gauge in mm, 0 = gauge-changing (or not a train) */
  gauge: number;
  cars?: number;
  length?: number;
  body?: string;
  accent?: string;
  imgs?: string[];
  photo?: boolean;
  range?: number;
  runway?: number;
  wide?: boolean;
}
export interface GameData {
  rail: { nodes: RailNode[]; edges: RawEdge[] };
  airports: Airport[];
  airpairs: [string, string, number][];
  cities: City[];
  vehicles: VehicleType[];
}

// ------------------------------------------------------------------ game state (saved)

export type SourceMode = 'off' | 'sim' | 'live';

export interface Difficulty {
  id: 'relaxed' | 'normal' | 'hard' | 'realistic' | 'custom';
  cash: number;
  demand: number;
  cost: number;
  /** how attractive car and competitors are (1 = normal) */
  comp: number;
  /** disruptions per week for a mid-sized network, relative */
  incidents: number;
  severity: number;
  /** game minutes to answer a disruption */
  decide: number;
  subsidy: number;
  loanRate: number;
}

/** A stop placed by the player in a city. */
export interface CityStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  cc: string;
  city: string;
  cityPop: number;
  /** residents and jobs (including school and shopping places) within walking distance */
  pop: number;
  jobs: number;
}

export interface Plan {
  /** minutes between departures: rush hours, daytime, after 20:00 */
  peak: number;
  day: number;
  eve: number;
  first: number;
  last: number;
}

export interface RoadLeg {
  /** encoded polyline */
  g: string;
  km: number;
  /** average speed allowed by the streets */
  kmh: number;
  /** km of newly laid tram track */
  newKm?: number;
}

export type Response = 'wait' | 'detour' | 'bus' | 'turn' | 'reduce' | 'cancel' | 'divert' | 'deice' | 'rescue' | 'spare';

export interface DayStat {
  pax: number;
  rev: number;
  cost: number;
  left: number;
  trips: number;
  late: number;
  /** people who know the line, and regulars, at the end of the day (0..1) */
  known?: number;
  regs?: number;
}

export type AdKind = 'local' | 'online' | 'big';
export type DealKind = 'day' | 'pass';
/** The last advertising campaign of a line. */
export interface Ad {
  kind: AdKind;
  start: number;
  end: number;
  paid: number;
  /** 1 = new to people, less when the previous campaign was recent */
  fresh: number;
  /** share of people who would know the line without it */
  known: number;
  /** what it brought so far, with subsidy */
  pax: number;
  income: number;
  done?: boolean;
}

export interface Line {
  id: string;
  mode: Mode;
  name: string;
  color: string;
  stops: string[];
  /** street or tram geometry per leg (rail and air legs are computed) */
  road?: RoadLeg[];
  plan: Plan;
  /** price level, 1 = normal */
  fare: number;
  openedDay: number;
  /** 0.35 when new, grows to 1 as people discover the line */
  fame: number;
  /** share of passengers who keep coming back, 0..0.75 */
  regulars: number;
  ad?: Ad;
  deals?: DealKind[];
  /** free opening weekend, planned or the last one */
  free?: { start: number; end: number };
  /** share of trips on time, moving average */
  punct: number;
  /** average load of the busiest section, moving average */
  crowd: number;
  today: DayStat;
  hist: DayStat[];
  /** last departure slot already taken, per direction */
  slotF: number;
  slotB: number;
  /** response used when a disruption is not answered in time */
  standing: Response;
  paused?: boolean;
}

export interface Vehicle {
  id: string;
  type: string;
  name: string;
  line: string | null;
  boughtMin: number;
  /** leased vehicles cost a daily fee instead of the price */
  lease?: boolean;
  km: number;
  /** booked for this private trip */
  charter?: string;
}

export interface Depot {
  id: string;
  kind: DepotKind;
  place: string;
  level: number;
}

export interface LedgerDay {
  day: number;
  tickets: number;
  subsidy: number;
  shops: number;
  running: number;
  crew: number;
  access: number;
  upkeep: number;
  other: number;
  invest: number;
  cash: number;
  pax: number;
  /** private trips, after paying hired vehicles */
  charter?: number;
}

export type CharterKind = 'fans' | 'team' | 'school' | 'staff' | 'ski' | 'holiday' | 'shuttle';
export type CharterMode = 'coach' | 'train' | 'plane';
export interface CharterPlace {
  name: string;
  lat: number;
  lon: number;
  /** station or airport */
  id?: string;
}
/** A private trip for a group: there, a stay, and back. */
export interface Charter {
  id: string;
  kind: CharterKind;
  mode: CharterMode;
  /** the same customer comes back when satisfied */
  client: string;
  /** how often we carried this customer before */
  again: number;
  from: CharterPlace;
  to: CharterPlace;
  people: number;
  /** vehicles of usual size this takes */
  size: number;
  /** one way */
  km: number;
  min: number;
  leave: number;
  stay: number;
  /** answer before this moment */
  until: number;
  pay: number;
  state: 'offer' | 'booked' | 'out';
  /** event whose visitors ride back and forth all day */
  event?: string;
  own: string[];
  hired: number;
  hire: number;
  /** what our own vehicles cost to run */
  cost: number;
  /** line each vehicle returns to */
  back?: Record<string, string | null>;
  /** minutes of delay */
  late: number;
  /** street geometry, or edges of the railway */
  g?: string;
  rail?: [number, 0 | 1, LngLat, LngLat][];
}

export type DisruptionKind = 'block' | 'slow' | 'breakdown' | 'weather' | 'road';

export interface Disruption {
  id: string;
  kind: DisruptionKind;
  src: 'sim' | 'live';
  /** translation key of the cause, or free text from a live feed */
  cause: string;
  text?: string;
  lat: number;
  lon: number;
  start: number;
  end: number;
  /** running time multiplier for slow running and roadworks */
  mult: number;
  /** full closure */
  closed: boolean;
  /** rail edges hit (edge keys) */
  edges?: string[];
  airport?: string;
  vehicle?: string;
  /** affected leg index per line */
  hits: { line: string; leg: number }[];
  decideBy: number;
  /** the player's answer per line; missing = not answered yet */
  answer: Record<string, Response>;
  cost: number;
  paxHit: number;
  /** the player decided, not the standing instruction */
  byPlayer?: boolean;
}

export type EventKind = 'calendar' | 'match' | 'concert' | 'fair' | 'festival' | 'sale' | 'fuel';
/** Something that brings extra travellers for a few days. */
export interface TravelEvent {
  id: string;
  kind: EventKind;
  /** a well-known yearly event: translation key */
  key?: string;
  /** empty for events that are felt everywhere */
  city: string;
  lat: number;
  lon: number;
  /** km around the place where stops notice it */
  radius: number;
  start: number;
  end: number;
  /** travellers to and from the place, 1 = normal */
  mult: number;
  /** the player pays for advertising / for hired extra vehicles */
  promo?: boolean;
  room?: boolean;
  /** extra passengers carried and what they paid */
  pax: number;
  income: number;
}

export interface Weather {
  wind: number;
  gust: number;
  /** km */
  vis: number;
  /** cm per hour */
  snow: number;
  storm: boolean;
  temp: number;
  live?: boolean;
}

export interface EdgeUpgrade {
  v?: number;
  tr?: number;
  vmax?: number;
}
export interface NewLink {
  a: string;
  b: string;
  km: number;
  tr: number;
  v: number;
  vmax: number;
  gg: number;
}
export interface Project {
  id: string;
  type: 'electrify' | 'double' | 'speed' | 'link';
  edges: string[];
  up?: EdgeUpgrade;
  link?: NewLink;
  start: number;
  done: number;
  cost: number;
}

export interface Contract {
  id: string;
  a: string;
  b: string;
  /** passengers to carry on journeys between the two places */
  need: number;
  got: number;
  reward: number;
  until: number;
  accepted: boolean;
}

export interface NewsItem {
  min: number;
  key: string;
  args?: Record<string, string | number>;
  tone: 'good' | 'bad' | 'info';
}

export interface GameState {
  v: 1;
  mode: 'career' | 'free';
  company: { name: string; color: string; cc: string; city: string; lat: number; lon: number };
  diff: Difficulty;
  live: { trains: SourceMode; weather: SourceMode; roads: SourceMode };
  /** unlimited money (free mode) */
  rich: boolean;
  autoPause: boolean;
  seed: number;
  rng: number;
  cash: number;
  loan: number;
  rep: number;
  /** game minutes since 1 January 2026 00:00 */
  min: number;
  uid: number;
  licences: string[];
  concessions: string[];
  stops: CityStop[];
  /** station or airport id -> level (1 = open, 2 = shops, 3 = lounge) */
  presence: Record<string, number>;
  gates: Record<string, number>;
  depots: Depot[];
  vehicles: Vehicle[];
  lines: Line[];
  /** demand growth per place served well, 1 = today's real figures */
  growth: Record<string, number>;
  disruptions: Disruption[];
  events: TravelEvent[];
  seenLive: string[];
  /** when a live event last touched the network, per source */
  liveHit: { trains: number; roads: number };
  weather: Record<string, Weather>;
  infra: Record<string, EdgeUpgrade>;
  links: NewLink[];
  projects: Project[];
  goals: string[];
  contracts: Contract[];
  charters: Charter[];
  /** trips done per customer */
  clients: Record<string, number>;
  ledger: LedgerDay[];
  today: LedgerDay;
  totals: { pax: number; transfers: number; modes: Partial<Record<Mode, number>>; solved: number };
  news: NewsItem[];
  /** where vehicles were when saving: stop, direction, phase, from, until, trip */
  runs?: Record<string, [number, 1 | -1, 'wait' | 'stop' | 'move' | 'hold', number, number, number | null]>;
}
