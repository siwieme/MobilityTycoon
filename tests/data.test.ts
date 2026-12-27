import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { GameData } from '../src/core/types';
import { World } from '../src/sim/world';
import { Demand } from '../src/sim/demand';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'));
const data: GameData = { rail: read('rail'), airports: read('airports'), airpairs: read('airpairs'), cities: read('cities'), vehicles: read('vehicles') };
const w = new World(data);
const d = new Demand(w);
const st = (name: string) => {
  const n = data.rail.nodes.find((x) => x.name === name);
  if (!n) throw new Error(`no station ${name}`);
  return n.id;
};
const crow = (a: string, b: string) => {
  const [p, q] = [w.place(st(a)), w.place(st(b))];
  return Math.hypot((p.lat - q.lat) * 111.2, (p.lon - q.lon) * 111.2 * Math.cos((p.lat * Math.PI) / 180));
};

describe('rail network', () => {
  const routes: [string, string][] = [
    ['Brussel-Zuid', "London King's Cross St Pancras"], ['Brussel-Zuid', 'Antwerpen-Centraal'], ['Paris Nord', 'Brussel-Zuid'], ['Amsterdam Centraal', 'Wien Hauptbahnhof'],
    ['Luxembourg', 'Zürich Hauptbahnhof'], ['London Euston', 'Glasgow Central'], ['Paris Gare de Lyon', 'Barcelona - Sants'], ['Madrid-Puerta de Atocha', 'Sevilla - Santa Justa'], ['Lisboa - Santa Apolónia', 'Porto - Campanhã'],
    ['Gent-Sint-Pieters', 'Brussel-Zuid'], ['Berlin Hauptbahnhof', 'München Hauptbahnhof'],
  ];
  it.each(routes)('%s – %s has a sensible route', (a, b) => {
    const p = w.path(st(a), st(b));
    expect(p).not.toBeNull();
    expect(p!.km / crow(a, b)).toBeGreaterThan(0.99);
    expect(p!.km / crow(a, b)).toBeLessThan(1.6);
  });
  it('reaches Vienna from Lisbon with a change of gauge on the way', () => {
    const p = w.path(st('Lisboa - Santa Apolónia'), st('Wien Hauptbahnhof'))!;
    const gauges = p.edges.map((e) => w.edges[e].gg);
    expect(gauges.some((g) => g === 1668)).toBe(true);
    expect(gauges.some((g) => g === 1435)).toBe(true);
    expect(w.path(st('Lisboa - Santa Apolónia'), st('Wien Hauptbahnhof'), { vmax: 200, volts: [], free: true, gauge: 1435 })).toBeNull();
  });
  it('has geometry for every piece of track', () => {
    const have = new Set<number>();
    for (const cc of ['BE', 'NL', 'LU', 'DE', 'FR', 'ES', 'PT', 'AT', 'CH', 'GB']) for (const [i] of read(`geom/${cc}`)) have.add(i);
    expect(data.rail.edges.filter((_, i) => !have.has(i))).toHaveLength(0);
  });
});

describe('passengers', () => {
  it('starts as many Belgian journeys as NMBS counted in 2025', () => {
    const sum = data.rail.nodes.filter((n) => n.cc === 'BE').reduce((a, n) => a + n.pax, 0);
    expect(Math.abs(sum - 740431)).toBeLessThan(740431 * 0.002);
  });
  // weekday journeys in one direction, from published yearly totals and operators' own figures
  const area = (lat: number, lon: number, km: number) => w.nodeGrid.near(lat, lon, km).map((x) => w.place(x.item.id));
  const C = {
    brussels: area(50.845, 4.355, 6), antwerp: area(51.217, 4.421, 5), ghent: area(51.04, 3.71, 4), paris: area(48.86, 2.34, 6), london: area(51.51, -0.12, 7),
    madrid: area(40.42, -3.69, 7), barcelona: area(41.385, 2.16, 5), lyon: area(45.755, 4.85, 5), berlin: area(52.52, 13.38, 8), munich: area(48.14, 11.56, 6), lisbon: area(38.73, -9.13, 6), porto: area(41.15, -8.6, 5),
  };
  const flows: [keyof typeof C, keyof typeof C, number][] = [
    ['brussels', 'antwerp', 12000], ['brussels', 'ghent', 9000], ['brussels', 'paris', 6500], ['london', 'paris', 7500], ['madrid', 'barcelona', 17000],
    ['paris', 'lyon', 14000], ['berlin', 'munich', 5500], ['lisbon', 'porto', 5500],
  ];
  it.each(flows)('%s – %s has a realistic number of rail passengers', (a, b, real) => {
    let n = 0;
    for (const p of C[a]) for (const q of C[b]) n += d.railToday(p, q);
    console.log(`${a} – ${b}: ${Math.round(n)}, really about ${real}`);
    expect(n / real).toBeGreaterThan(0.4);
    expect(n / real).toBeLessThan(2.5);
  });
  it('keeps the average trip realistic', () => {
    const km = (name: string) => {
      const a = w.place(st(name));
      let s = 0;
      let n = 0;
      for (const o of data.rail.nodes) {
        const b = w.place(o.id);
        const x = d.railToday(a, b);
        n += x;
        s += x * Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos((a.lat * Math.PI) / 180));
      }
      console.log(`${name}: ${(s / n).toFixed(0)} km on average, ${Math.round(n)} of ${a.node!.pax} journeys`);
      expect(n / a.node!.pax).toBeGreaterThan(0.75);
      expect(n / a.node!.pax).toBeLessThan(1.35);
      return s / n;
    };
    expect(km('Gent-Sint-Pieters')).toBeLessThan(75); // NMBS average is about 45 km
    expect(km('Aalst')).toBeLessThan(55);
    expect(km('Paris Montparnasse')).toBeGreaterThan(60);
  });
  it('gives realistic flights', () => {
    const y = (a: string, b: string) => Math.round(d.air(w.place(a), w.place(b)) * 730);
    console.log('Brussels–Madrid a year', y('BRU', 'MAD'), 'Heathrow–Edinburgh', y('LHR', 'EDI'));
    expect(y('BRU', 'MAD')).toBeGreaterThan(500_000);
    expect(y('BRU', 'MAD')).toBeLessThan(1_600_000);
    expect(y('LHR', 'EDI')).toBeGreaterThan(300_000);
    expect(y('LHR', 'EDI')).toBeLessThan(3_000_000);
  });
});
