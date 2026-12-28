import type { GameState } from './types';

/** Saves live in the browser's IndexedDB. 'auto' is written while playing, m1–m5 by hand. */
export const AUTO = 'auto';
/** the game that was running before another one was started or opened */
export const PREV = 'prev';
export const SLOTS = ['m1', 'm2', 'm3', 'm4', 'm5'];
export interface SaveMeta {
  key: string;
  company: string;
  color: string;
  mode: 'career' | 'free';
  min: number;
  cash: number;
  lines: number;
  savedAt: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('ttbp-tycoon', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('state');
      r.result.createObjectStore('meta');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, f: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(['state', 'meta'], mode);
      const r = f(t);
      t.oncomplete = () => resolve(r ? r.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export const save = (key: string, s: GameState) => put(key, s, Date.now());
export async function put(key: string, s: GameState, savedAt: number) {
  const m: SaveMeta = { key, company: s.company.name, color: s.company.color, mode: s.mode, min: s.min, cash: s.cash, lines: s.lines.length, savedAt };
  await tx('readwrite', (t) => {
    t.objectStore('state').put(s, key);
    t.objectStore('meta').put(m, key);
  });
}
export const load = (key: string) => tx<GameState>('readonly', (t) => t.objectStore('state').get(key) as IDBRequest<GameState>);
/** Another game is about to take over the automatic save: keep the running one, if anything was built in it. */
export async function keepRunning() {
  const s = await load(AUTO);
  if (s?.lines.length) await save(PREV, s);
}
export async function list(): Promise<SaveMeta[]> {
  const l = (await tx<SaveMeta[]>('readonly', (t) => t.objectStore('meta').getAll() as IDBRequest<SaveMeta[]>)) ?? [];
  return l.sort((a, b) => b.savedAt - a.savedAt);
}
export const remove = (key: string) =>
  tx('readwrite', (t) => {
    t.objectStore('state').delete(key);
    t.objectStore('meta').delete(key);
  });

export function exportFile(s: GameState) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(s)], { type: 'application/json' }));
  a.download = `${s.company.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.mobility.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const parseFile = (text: string): GameState => checkState(JSON.parse(text));
export function checkState(x: unknown): GameState {
  const s = x as GameState;
  if (s?.v !== 1 || !Array.isArray(s.lines) || !Array.isArray(s.vehicles) || typeof s.cash !== 'number' || !s.company) throw new Error('badfile');
  return s;
}
