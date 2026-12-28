import type { Mode } from '../core/types';

/** Ticket price of one ride at price level 1. */
export function baseFare(mode: Mode, km: number, kmh: number): number {
  switch (mode) {
    case 'train':
      return (2.1 + 0.14 * Math.min(km, 150) + 0.095 * Math.max(0, km - 150)) * (kmh > 150 ? 1.25 : 1);
    case 'coach':
      return 2 + 0.07 * km;
    case 'plane':
      return km > 3500 ? 120 + 0.068 * km : 36 + 0.09 * km;
    default:
      return 1.45;
  }
}
/** Changing between city buses and trams costs little extra, and a train or plane ticket covers most of it. */
export const LOCAL_TRANSFER = 0.35;

export const TRACK_FEE: Record<string, number> = { BE: 3.2, NL: 2.6, LU: 2.2, DE: 4.4, FR: 4.2, ES: 3.4, PT: 2.0, AT: 2.6, CH: 3.6, GB: 4.2 };
/** Staff cost per minute in service. */
export const CREW: Record<Mode, number> = { train: 1.7, tram: 0.62, bus: 0.56, coach: 0.55, plane: 6.5 };
export const STOP_FEE: Record<Mode, number> = { train: 5, tram: 0, bus: 0, coach: 3, plane: 0 };
export const landingFee = (cap: number) => 280 + 6.5 * cap;
export const AIR_NAV = 0.7;
/** Public service payment for regional trains: per passenger on rides up to REGIONAL km, for the first passengers of the day on every line. */
export const REGIONAL = 100;
export const RAIL_SUPPORT_PAX = 2500;
export const railSupport = (km: number) => (km <= REGIONAL ? 1 + 0.035 * km : 0);
/** Public service payment per city passenger. */
export const SUBSIDY = 0.95;
