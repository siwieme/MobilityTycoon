import { expect, it } from 'vitest';
import { placeFor } from '../src/core/move';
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
