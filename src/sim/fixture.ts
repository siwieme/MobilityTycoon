import { encodeLine } from '../core/geo';
import { DIFFS, newGame } from '../core/state';
import type { CityStop, GameData, GameState, VehicleType } from '../core/types';
import { DEFAULT_PLAN } from './schedule';
import type { Draft } from './actions';
import type { Mode } from '../core/types';

/** A tiny country for tests: a main line, a longer way round, a wide-gauge branch, two airports. */
const n = (id: string, lat: number, lon: number, pax: number, cc = 'BE') => ({ id, name: id, lat, lon, cc, pax });
const T = (x: Partial<VehicleType> & Pick<VehicleType, 'id' | 'kind' | 'price' | 'cap' | 'vmax'>): VehicleType => ({
  name: x.id, op: '', cc: 'BE', year: 2015, comfort: 3, rel: 0.96, maint: 200, km: 2, power: 'electric', volts: [], gauge: x.kind === 'train' ? 1435 : 0, ...x,
});
export const DATA: GameData = {
  rail: {
    nodes: [n('A', 51.0, 3.7, 26000), n('B', 50.95, 4.0, 5000), n('C', 50.85, 4.35, 60000), n('D', 50.7, 4.0, 3000), n('E', 50.5, 4.6, 12000), n('F', 50.3, 4.9, 8000, 'FR')],
    edges: [
      [0, 1, 24, 2, 3, 140, 1435, 'L50'], [1, 2, 28, 2, 3, 140, 1435, 'L50'], [0, 3, 42, 1, 3, 120, 1435, 'L90'], [3, 2, 32, 1, 3, 120, 1435, 'L94'],
      [2, 4, 45, 2, 25, 160, 1435, 'L1'], [4, 5, 32, 1, 0, 100, 1668, 'W'],
    ],
  },
  airports: [
    { id: 'BRU', icao: 'EBBR', name: 'Brussels', city: 'Brussels', cc: 'BE', lat: 50.9, lon: 4.48, runway: 3600, paxM: 23, core: true, rail: null },
    { id: 'MAD', icao: 'LEMD', name: 'Madrid', city: 'Madrid', cc: 'ES', lat: 40.47, lon: -3.56, runway: 4300, paxM: 60, core: true, rail: null },
    { id: 'TNY', icao: 'TTTT', name: 'Tiny', city: 'Tiny', cc: 'FR', lat: 47, lon: 2, runway: 1100, paxM: 0.2, core: true, rail: null },
  ],
  airpairs: [['BRU', 'MAD', 1_100_000]],
  cities: [['Atown', 'BE', 51.0, 3.7, 260000], ['Ctown', 'BE', 50.85, 4.35, 1200000], ['Etown', 'BE', 50.5, 4.6, 90000]],
  vehicles: [
    T({ id: 'emu3', kind: 'train', price: 6e6, cap: 300, vmax: 160, volts: [3], km: 6, maint: 900 }),
    T({ id: 'emu25', kind: 'train', price: 7e6, cap: 300, vmax: 160, volts: [3, 25], km: 6, maint: 900 }),
    T({ id: 'dmu', kind: 'train', price: 5e6, cap: 150, vmax: 120, power: 'diesel', km: 5, maint: 700 }),
    T({ id: 'wide', kind: 'train', price: 5e6, cap: 150, vmax: 120, power: 'diesel', gauge: 1668 }),
    T({ id: 'bus', kind: 'bus', price: 300000, cap: 80, vmax: 80, power: 'diesel', km: 0.9, maint: 60 }),
    T({ id: 'tram', kind: 'tram', price: 2.6e6, cap: 220, vmax: 70, km: 2, maint: 250 }),
    T({ id: 'jet', kind: 'plane', price: 45e6, cap: 180, vmax: 830, km: 4.3, maint: 6500, range: 5000, runway: 2100 }),
    T({ id: 'prop', kind: 'plane', price: 18e6, cap: 70, vmax: 500, km: 2.6, maint: 3000, range: 1300, runway: 1000 }),
  ],
};
export const game = (o: Partial<Parameters<typeof newGame>[0]> = {}): GameState =>
  newGame({ mode: 'free', name: 'Test', color: '#fff', cc: 'BE', city: 'Atown', lat: 51, lon: 3.7, diff: { ...DIFFS.normal, cash: 500e6 }, live: { trains: 'off', weather: 'off', roads: 'off' }, seed: 7, ...o });

export const draft = (mode: Mode, stops: string[], type: string, count: number, x: Partial<Draft> = {}): Draft => ({
  mode, name: 'L', color: '#0af', stops, plan: { ...DEFAULT_PLAN[mode] }, fare: 1, type, count, lease: false, ...x,
});

export const cityStops = (k: number, near: [number, number] = [51.0, 3.7]): CityStop[] =>
  Array.from({ length: k }, (_, i) => ({
    id: `s${near[0]}${i}`, name: `Stop ${i}`, lat: near[0] - (k - 1) * 0.0025 + i * 0.005, lon: near[1], cc: 'BE', city: 'Atown', cityPop: 260000, pop: 5000, jobs: 3500,
  }));
export const cityRoad = (st: CityStop[]) => st.slice(1).map((s, i) => ({ g: encodeLine([[st[i].lon, st[i].lat], [s.lon, s.lat]]), km: 0.62, kmh: 26 }));
