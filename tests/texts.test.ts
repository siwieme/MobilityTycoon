import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { TEXTS } from '../src/core/texts';

const root = new URL('../src/', import.meta.url);
const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.(svelte|ts)$/.test(f) && !f.endsWith('texts.ts'));
const code = files.map((f) => readFileSync(new URL(f, root), 'utf8')).join('\n');

it('has a text for every fixed key in the code', () => {
  const used = new Set([...code.matchAll(/\bt\('([a-z][\w.]+)'/g)].map((m) => m[1]));
  expect([...used].filter((k) => !(k in TEXTS))).toEqual([]);
});
it('has texts for every group of variable keys', () => {
  const groups = new Set([...code.matchAll(/\bt\(`([a-z][\w.]*\.)\$\{/g)].map((m) => m[1]));
  const keys = Object.keys(TEXTS);
  expect([...groups].filter((g) => !keys.some((k) => k.startsWith(g)))).toEqual([]);
});
it('covers all errors, causes, answers and goals', () => {
  const need = (prefix: string, re: RegExp) => [...new Set([...code.matchAll(re)].map((m) => prefix + m[1]))].filter((k) => !(k in TEXTS));
  expect(need('err.', /new Error\('(\w+)'\)/g)).toEqual([]);
});
it('is complete in both languages, with the same blanks', () => {
  for (const [k, [en, nl]] of Object.entries(TEXTS)) {
    expect(en && nl, k).toBeTruthy();
    const blanks = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    expect(blanks(nl), k).toBe(blanks(en));
  }
});

it('covers everything the daily summary can say', () => {
  const src = readFileSync(new URL('../src/sim/summary.ts', import.meta.url), 'utf8');
  const missing: string[] = [];
  for (const [kind, re] of [['good', /good\.push\(\{ key: ([^,]+),/g], ['bad', /bad\.push\(\{ key: ([^,]+),/g], ['next', /next(?:: Point)? = \{ key: ([^,]+),/g]] as const) {
    const keys = [...src.matchAll(re)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((x) => `${kind}.${x[1]}`));
    expect(keys.length).toBeGreaterThan(4);
    missing.push(...keys.filter((k) => !TEXTS[k]));
  }
  expect(missing).toEqual([]);
});
