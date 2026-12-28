import { readFileSync } from 'node:fs';
import { PbfWriter } from 'pbf';
import { describe, expect, it } from 'vitest';
import type { RailNode } from '../src/core/types';
import * as d from '../src/feeds/decode';
import { finder } from '../src/feeds/stations';
import { answer, remember } from '../worker/index';

const nodes = (JSON.parse(readFileSync(new URL('../public/data/rail.json', import.meta.url), 'utf8')) as { nodes: RailNode[] }).nodes;
const find = finder(nodes);
const name = (s: string) => nodes.find((n) => n.id === find(s))?.name;
const NOW = Date.parse('2026-12-27T10:00:00Z');
const sec = (h: number) => Math.round(NOW / 1000 + h * 3600);

describe('station names', () => {
  it.each([
    ['Brux.-Midi/Brus.-Zuid', 'Brussel-Zuid'], ['Brussels South', 'Brussel-Zuid'], ['Liège-Guillemins / Luik-Guillemins', 'Liège-Guillemins'], ['Verviers-Central / Verviers-Centraal', 'Verviers-Central'],
    ['The Hague Central St', 'Den Haag Centraal'], ['Amsterdam South', 'Amsterdam Zuid'], ['Alphen a/d Rijn', 'Alphen aan den Rijn'], ['Eindhoven Central St', 'Eindhoven Centraal'], ['8727100', 'Paris Nord'], ['Nivelles / Nijvel', 'Nivelles'],
  ])('%s', (a, b) => expect(name(a)).toBe(b));
  it('gives nothing for unknown places', () => expect(find('Atlantis')).toBeNull());
});

const alert = (w: PbfWriter, id: string, from: number, to: number, text: string) => w.writeMessage(2, (_, e) => {
  e.writeStringField(1, id);
  e.writeMessage(5, (_x, a) => {
    a.writeMessage(1, (_y, p) => { p.writeVarintField(1, from); p.writeVarintField(2, to); }, null);
    a.writeMessage(11, (_y, t) => t.writeMessage(1, (_z, u) => { u.writeStringField(1, text); u.writeStringField(2, 'en'); }, null), null);
  }, null);
}, null);

describe('decoders', () => {
  it('reads Dutch rail reports, only those of now', () => {
    const w = new PbfWriter();
    alert(w, 'I+:1', sec(-1), sec(3), 'Due to a collision: between Amsterdam Central St. and Amsterdam Bijlmer ArenA far fewer trains are running.');
    alert(w, 'I+:2', sec(-1), sec(30), 'Due to engineering works: between Bodegraven and Alphen a/d Rijn buses are running.');
    alert(w, 'I+:3', sec(200), sec(230), 'Due to engineering works: between Helmond and Blerick buses are running.');
    alert(w, 'KV15:ARR:1', sec(-1), sec(3), 'Halte vervalt');
    const e = d.ovapi(w.finish(), NOW);
    expect(e.map((x) => [x.closed, x.hours, x.between![0].map(name)])).toEqual([[false, 3, ['Amsterdam Centraal', 'Amsterdam Bijlmer ArenA']], [true, 10, ['Bodegraven', 'Alphen aan den Rijn']]]);
  });
  it('keeps planned Belgian works to their own days', () => {
    const f = { disturbance: [{ id: '0', title: 'Tamines - Charleroi-Central', description: 'During the weekend of 6-7/02 Infrabel is working on the track. No trains between Tamines and Châtelet.', type: 'planned', timestamp: '1' }] };
    expect(d.irail(f, NOW)).toEqual([]);
    expect(d.irail(f, Date.parse('2027-02-06T10:00:00Z'))).toMatchObject([{ closed: true, between: [['Tamines', 'Châtelet']] }]);
  });
  it('turns cancelled French trains into closed stretches', () => {
    const w = new PbfWriter();
    for (let i = 0; i < 3; i++) w.writeMessage(2, (_, e) => {
      e.writeStringField(1, `t${i}`);
      e.writeMessage(3, (_x, t) => {
        t.writeMessage(1, (_y, r) => { r.writeStringField(1, `OCESN${i}F1`); r.writeVarintField(4, 3); }, null);
        for (const s of ['87271007', '87999999', '87286005']) t.writeMessage(2, (_y, u) => u.writeStringField(4, `StopPoint:OCETrain TER-${s}`), null);
      }, null);
    }, null);
    expect(d.sncf(w.finish(), null, (x) => !x.startsWith('8799'), NOW)).toMatchObject([{ closed: true, between: [['8727100', '8728600']] }]);
  });
  it('reads DATEX II of versions 2 and 3', () => {
    const rec = (ns: string, type: string, loc: string, end = '2027-01-01T00:00:00Z') => `<${ns}:situationRecord xsi:type="${ns}:RoadOrCarriagewayOrLaneManagement" id="a${type}" version="1"><${ns}:overallStartTime>2026-01-01T00:00:00Z</${ns}:overallStartTime><${ns}:overallEndTime>${end}</${ns}:overallEndTime>${loc}<${ns}:roadOrCarriagewayOrLaneManagementType>${type}</${ns}:roadOrCarriagewayOrLaneManagementType></${ns}:situationRecord>`;
    const point = '<ns2:latitude>44.9</ns2:latitude><ns2:longitude>5.5</ns2:longitude>';
    const xml = rec('ns2', 'roadClosed', point) + rec('sit', 'laneClosures', '<loc:posList>51.2 3.8 51.3 3.9</loc:posList>') + rec('ns2', 'narrowLanes', point, '2026-02-01T00:00:00Z') + rec('ns2', 'closedPermanentlyForTheWinter', point);
    expect(d.datex(xml, 'x', NOW).map((x) => [x.closed, x.at, x.hours])).toEqual([[true, [[44.9, 5.5]], 48], [false, [[51.2, 3.8], [51.3, 3.9]], 48]]);
  });
  it('prefers airport reports over the model', () => {
    const w = d.meteo({ current: { temperature_2m: 1, wind_speed_10m: 10, wind_gusts_10m: 20, snowfall: 0.2, visibility: 900, weather_code: 73 } }, ['BRU']);
    expect(w.BRU).toMatchObject({ vis: 0.9, snow: 0.8, storm: false });
    expect(d.metar([{ icaoId: 'EBBR', temp: 0, wspd: 20, wgst: 60, visib: '0.25', wxString: '+TSRA' }], w, new Map([['EBBR', 'BRU']])).BRU).toMatchObject({ storm: true, vis: 0.25 * 1.609, gust: 60 * 1.852 });
  });
  it('survives empty and odd answers', () => {
    expect([d.irail({}), d.gipod({}), d.brussels({}), d.paris({}), d.tfl([]), d.autobahn({}), d.datex('', 'x'), d.ovapi(new Uint8Array())].flat()).toEqual([]);
  });
});

describe('the helper', () => {
  const store = { match: async () => undefined, put: async () => {} };
  const ask = (p: string) => answer(new URL(`http://x/${p}`), store, { waitUntil: () => {} });
  it('refuses anything that is not on its list', async () => {
    for (const p of ['', 'constructor', 'toString', 'https://example.org']) expect((await ask(p)).status).toBe(404);
    expect((await ask('metar?ids=../../x')).status).toBe(400);
  });
  it('gives the same report again and again, also when the cache does nothing', async () => {
    const real = globalThis.fetch;
    let asked = 0;
    globalThis.fetch = (async () => (asked++, new Response('[{"icaoId":"EBBR"}]'))) as typeof fetch;
    try {
      const all: Promise<unknown>[] = [];
      const s = remember(store);
      for (let i = 0; i < 4; i++) {
        const r = await answer(new URL('http://x/metar?ids=EBBR'), s, { waitUntil: (p) => void all.push(p) });
        expect([r.status, await r.json()]).toEqual([200, [{ icaoId: 'EBBR' }]]);
        await Promise.all(all);
      }
    } finally {
      globalThis.fetch = real;
    }
    expect(asked).toBe(1);
  });
});
