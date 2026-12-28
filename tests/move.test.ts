import { expect, it } from 'vitest';
import { fromText, placeFor, toText } from '../src/core/move';
import { game } from '../src/sim/fixture';
import { checkState, type SaveMeta } from '../src/core/save';

const m = (key: string, company = key, min = 1, savedAt = 1): SaveMeta => ({ key, company, color: '#fff', mode: 'career', min, cash: 0, lines: 1, savedAt });

it('gives moved games their own place, and never one that is taken', () => {
  expect(placeFor([], m('auto'))).toBe('auto');
  expect(placeFor([m('auto', 'Other')], m('auto', 'Mine'))).toBe('m1');
  expect(placeFor([m('auto', 'Other'), m('m1'), m('m2')], m('m1', 'Mine'))).toBe('m3');
  const full = ['auto', 'prev', 'm1', 'm2', 'm3', 'm4', 'm5', 'moved1'].map((k) => m(k));
  expect(placeFor(full, m('auto', 'Mine'))).toBe('moved2');
  expect(placeFor([], m('../odd', 'Mine'))).toBe('m1');
});
it('does not copy a game twice, but does take a newer version of it', () => {
  expect(placeFor([m('m3', 'Mine', 5, 9)], m('auto', 'Mine', 5, 7))).toBeNull();
  expect(placeFor([m('auto', 'Mine', 5, 9)], m('auto', 'Mine', 8, 12))).toBe('m1');
});
it('refuses things that are not a game', () => {
  for (const x of [null, 3, {}, { v: 1, lines: [], vehicles: [] }]) expect(() => checkState(x)).toThrow('badfile');
});
it('carries games as text, also when a chat app adds words or line breaks', async () => {
  const x = { mobility: 'games', games: [{ key: 'auto', savedAt: 5, state: { ...game(), company: { ...game().company, name: 'Café Ü 🚆' } } }], lang: 'nl', tut: '1' };
  const text = await toText(x);
  const back = JSON.parse(JSON.stringify(x));
  expect(await fromText(text)).toEqual(back);
  expect(await fromText(`My games: ${text.replace(/.{76}/g, '$&\n')}\n`)).toEqual(back);
});
it('says so when the clipboard holds something else', async () => {
  for (const t of ['', 'hello', 'MOBILITY1:', 'MOBILITY1:abc', await toText({ mobility: 'games', games: [{ state: {} }] }), (await toText({ a: 1 })).slice(0, -6)]) await expect(fromText(t)).rejects.toThrow('nogames');
});
it('carries a big game too', async () => {
  const g = game();
  const noise = Array.from({ length: 60_000 }, (_, i) => Math.sin(i) * 1e6);
  const x = { mobility: 'games', games: [{ key: 'm1', savedAt: 5, state: { ...g, noise } }], lang: null, tut: null };
  const text = await toText(x);
  expect(text.length).toBeGreaterThan(400_000);
  expect(await fromText(text)).toEqual(JSON.parse(JSON.stringify(x)));
});
