import type { LedgerDay } from './types';
/** What a day brought after all running costs, without investments. */
export const dayResult = (d: LedgerDay) => d.tickets + d.subsidy + d.shops + (d.charter ?? 0) - d.running - d.crew - d.access - d.upkeep - d.other;
