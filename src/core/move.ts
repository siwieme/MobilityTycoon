import { ADDRESSES, NEW_ADDRESS } from './config';
import { SLOTS, checkState, list, load, put, type SaveMeta } from './save';
import type { GameState } from './types';

/**
 * The game moved to another web address, and browsers keep saves per address.
 * An earlier address opens the current one and hands its saves over, only after a click and only between addresses of the game.
 */
interface Parcel {
  savedAt: number;
  key: string;
  state: GameState;
}
interface Load {
  mobility: 'games';
  games: Parcel[];
  lang: string | null;
  tut: string | null;
}
type Message = { mobility: 'ready' } | Load | { mobility: 'done'; n: number };

export const atOldAddress = () => ADDRESSES.indexOf(location.origin) >= 0 && location.origin !== NEW_ADDRESS;
type Moment = Pick<SaveMeta, 'company' | 'min' | 'cash' | 'lines'>;
/** The same moment of the same game, whenever it was saved. */
const same = (a: Moment, b: Moment) => a.company === b.company && a.min === b.min && a.cash === b.cash && a.lines === b.lines;

/** Where an arriving game goes: its own place, else a free one. Null when it is already here. */
export function placeFor(here: SaveMeta[], x: Moment & { key: string }): string | null {
  if (here.some((h) => same(h, x))) return null;
  const free = (k: string) => !here.some((h) => h.key === k);
  if (/^(auto|prev|m[1-5]|moved\d+)$/.test(x.key) && free(x.key)) return x.key;
  const slot = SLOTS.find(free);
  if (slot) return slot;
  let i = 1;
  while (!free(`moved${i}`)) i++;
  return `moved${i}`;
}

/** Everything saved in this browser or app. */
async function pack(): Promise<Load> {
  const games: Parcel[] = [];
  for (const m of await list()) {
    const state = await load(m.key);
    if (state) games.push({ key: m.key, savedAt: m.savedAt, state });
  }
  return { mobility: 'games', games, lang: localStorage.getItem('ttbp-lang'), tut: localStorage.getItem('ttbp-tut') };
}
/** Adds games that are not here yet; returns how many. */
async function unpack({ games, tut }: Load): Promise<number> {
  let n = 0;
  for (const g of games) {
    const s = checkState(g.state);
    const key = placeFor(await list(), { key: String(g.key), company: s.company.name, min: s.min, cash: s.cash, lines: s.lines.length });
    if (!key) continue;
    await put(key, s, Number(g.savedAt) || Date.now());
    n++;
  }
  if (tut && !localStorage.getItem('ttbp-tut')) localStorage.setItem('ttbp-tut', String(tut).slice(0, 20));
  return n;
}

/**
 * An app on the home screen of an iPhone, iPad or Safari's Dock has its own storage, which no web page can reach.
 * There, games travel as text over the clipboard.
 */
export const ownStorage = () => ((navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches) && !('BeforeInstallPromptEvent' in window);

const MARK = 'MOBILITY1:';
const through = async (b: Blob, s: ReadableWritablePair<Uint8Array<ArrayBuffer>, BufferSource>) => new Response(b.stream().pipeThrough(s)).arrayBuffer();
export async function toText(x: unknown): Promise<string> {
  const z = new Uint8Array(await through(new Blob([JSON.stringify(x)]), new CompressionStream('gzip')));
  let s = '';
  for (let i = 0; i < z.length; i += 8192) s += String.fromCharCode(...z.subarray(i, i + 8192));
  return MARK + btoa(s);
}
export async function fromText(text: string): Promise<Load> {
  const at = text.indexOf(MARK);
  if (at < 0) throw new Error('nogames');
  try {
    const s = atob(text.slice(at + MARK.length).replace(/\s+/g, ''));
    const x = JSON.parse(new TextDecoder().decode(await through(new Blob([Uint8Array.from(s, (c) => c.charCodeAt(0))]), new DecompressionStream('gzip')))) as Load;
    if (x?.mobility !== 'games' || !Array.isArray(x.games)) throw 0;
    x.games.forEach((g) => checkState(g?.state));
    return x;
  } catch {
    throw new Error('nogames');
  }
}
/** All games as text, made before the click: a browser only lets a page copy straight after one. */
export const gamesAsText = async () => toText(await pack());
export async function gamesFromText(text: string): Promise<{ n: number; lang: string | null }> {
  const x = await fromText(text);
  return { n: await unpack(x), lang: x.lang };
}

/** At the old address: resolves with the number of games that arrived. */
export async function sendGames(): Promise<number> {
  // opened at once, because browsers only allow a new tab straight after a click
  const w = window.open(`${NEW_ADDRESS}/?move=${ADDRESSES.indexOf(location.origin)}`, '_blank');
  if (!w) throw new Error('move');
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(late);
      removeEventListener('message', hear);
    };
    const fail = () => {
      stop();
      reject(new Error('move'));
    };
    const late = setTimeout(fail, 45_000);
    const hear = async (e: MessageEvent<Message>) => {
      if (e.origin !== NEW_ADDRESS || e.source !== w) return;
      if (e.data?.mobility === 'done') {
        stop();
        resolve(e.data.n);
      } else if (e.data?.mobility === 'ready') {
        try {
          w.postMessage((await pack()) satisfies Message, NEW_ADDRESS);
        } catch {
          fail();
        }
      }
    };
    addEventListener('message', hear);
  });
}

/** At a later address, when an earlier one opened it. Calls back with the number of new games and the language used before. */
export function receiveGames(done: (n: number, lang: string | null) => void) {
  const from = window.opener as Window | null;
  const which = new URLSearchParams(location.search).get('move');
  if (which === null) return;
  history.replaceState(null, '', location.pathname);
  // only from an address the game had before this one
  const sender = ADDRESSES.slice(0, Math.max(0, ADDRESSES.indexOf(location.origin)))[Number(which)];
  if (!from || !sender) return;
  const hear = async (e: MessageEvent<Message>) => {
    if (e.origin !== sender || e.source !== from || e.data?.mobility !== 'games' || !Array.isArray(e.data.games)) return;
    removeEventListener('message', hear);
    const n = await unpack(e.data);
    from.postMessage({ mobility: 'done', n: e.data.games.length } satisfies Message, sender);
    done(n, e.data.lang);
  };
  addEventListener('message', hear);
  from.postMessage({ mobility: 'ready' } satisfies Message, sender);
}
