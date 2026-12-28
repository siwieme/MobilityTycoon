import * as maplibregl from 'maplibre-gl';
import type { ExpressionSpecification, GeoJSONSource, MapMouseEvent, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// The production build needs the MapLibre worker as a file of its own.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { bearing, decodeLine, greatCircle, pointAt, polylineKm } from '../core/geo';
import type { LegView, LineView } from '../core/protocol';
import type { LngLat, Mode } from '../core/types';
import { game } from '../core/game.svelte.ts';
import { num } from '../core/i18n.svelte.ts';
import { vehicleIcon } from './icons';

maplibregl.setWorkerUrl(workerUrl);
type FC = GeoJSON.FeatureCollection;
type Feature = GeoJSON.Feature;
const fc = (features: Feature[] = []): FC => ({ type: 'FeatureCollection', features });
const point = (p: LngLat, properties: object): Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: properties as Record<string, unknown> });
const path = (c: LngLat[], properties: object): Feature => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: properties as Record<string, unknown> });

const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const REG = ['Noto Sans Regular'];
const BOLD = ['Noto Sans Bold'];
const ACCENT = '#ffd23f';

async function baseStyle(): Promise<StyleSpecification> {
  try {
    const r = await fetch('https://tiles.openfreemap.org/styles/dark', { signal: AbortSignal.timeout(6000) });
    if (r.ok) return tune((await r.json()) as StyleSpecification);
  } catch {
    /* offline: plain background, our own layers still work */
  }
  return { version: 8, glyphs: GLYPHS, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0c141d' } }] };
}
/** The stock dark style is nearly black; shift it to a deep blue night so that lines stand out. */
function tune(s: StyleSpecification): StyleSpecification {
  for (const l of s.layers) {
    const p = (l.paint ?? {}) as Record<string, unknown>;
    if (l.type === 'background') p['background-color'] = '#0e1620';
    if (l.type === 'fill' && /water/.test(l.id)) p['fill-color'] = '#0a2233';
    if (l.type === 'fill' && /(wood|park|landcover|grass)/.test(l.id)) {
      p['fill-color'] = '#10201f';
      p['fill-opacity'] = 0.7;
    }
    if (l.type === 'fill' && /building/.test(l.id)) p['fill-color'] = '#17222f';
    if (l.type === 'line' && /water/.test(l.id)) p['line-color'] = '#0f3047';
    if (l.type === 'line' && /(road|highway|bridge|tunnel|street|motorway)/.test(l.id) && !/rail/.test(l.id)) p['line-color'] = /motorway|major|trunk|primary/.test(l.id) ? '#2b3b4c' : '#1f2c3a';
    if (l.type === 'symbol') {
      p['text-color'] = /place|city|town|country|state/.test(l.id) ? '#a9bccd' : '#64788a';
      p['text-halo-color'] = '#0b121a';
    }
    l.paint = p as never;
  }
  // our own railway layer replaces the one in the style
  s.layers = s.layers.filter((l) => !/rail/.test(l.id));
  return s;
}

interface Leg {
  pts: LngLat[];
  cum: number[];
}

/** The map: background network, the player's lines, and every vehicle moving on them. */
export class GameMap {
  map!: maplibregl.Map;
  private legs = new Map<string, Leg[]>();
  private trips = new Map<string, Leg>();
  private hadTrips = false;
  private ready = false;
  private raf = 0;
  private lastFrame = 0;
  private spotBox = '';
  private icons = new Set<string>();
  private pop: maplibregl.Popup | null = null;
  follow: string | null = null;

  constructor(private el: HTMLElement) {}

  async init(center: LngLat, zoom: number) {
    const style = await baseStyle();
    const map = (this.map = new maplibregl.Map({ container: this.el, style, center, zoom, minZoom: 3, maxZoom: 17.5, maxPitch: 70, attributionControl: { compact: true }, canvasContextAttributes: { antialias: true } }));
    await new Promise<void>((ok) => (map.isStyleLoaded() ? ok() : map.once('load', () => ok())));
    try {
      map.setProjection({ type: 'globe' });
    } catch {
      /* flat map is fine too */
    }
    this.layers();
    this.ready = true;
    this.events();
    // wait until panels that open at the same moment are in place
    const soon = (f: () => void) => requestAnimationFrame(f);
    game.flyTo = (at, z) => soon(() => map.flyTo({ center: at, zoom: z ?? Math.max(map.getZoom(), 12), duration: 1400, offset: this.offset() }));
    game.fit = (pts) => soon(() => this.fit(pts));
    game.reveal = (pts) => soon(() => this.reveal(pts));
    game.survey = (mode) => {
      const at = this.center();
      soon(() => this.survey(mode, at));
    };
    game.center = () => this.center();
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      // fewer updates when there is a lot to move
      const gap = game.tick.veh.length > 500 ? 90 : game.tick.veh.length > 200 ? 55 : 33;
      if (now - this.lastFrame < gap) return;
      this.lastFrame = now;
      this.vehicles(now);
    };
    this.raf = requestAnimationFrame(frame);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.map?.remove();
  }
  private padding() {
    const box = document.querySelector('aside')?.getBoundingClientRect();
    if (innerWidth > 820) return { left: Math.min(innerWidth * 0.6, (box?.right ?? 82) + 40), right: 70, top: 80, bottom: 40 };
    return { left: 34, right: 60, top: 90, bottom: Math.round(Math.min(innerHeight * 0.6, box ? innerHeight - box.top + 24 : 84)) };
  }
  /** centre of the part of the map that panels leave free */
  private offset(): [number, number] {
    const p = this.padding();
    return [(p.left - p.right) / 2, (p.top - p.bottom) / 2];
  }
  private reveal(pts: LngLat[]) {
    const pad = this.padding();
    const c = this.map.getContainer();
    const xy = pts.map((p) => this.map.project(p));
    const inside = xy.every((p) => p.x > pad.left - 20 && p.x < c.clientWidth - pad.right + 20 && p.y > pad.top - 20 && p.y < c.clientHeight - pad.bottom + 20);
    const size = Math.max(Math.max(...xy.map((p) => p.x)) - Math.min(...xy.map((p) => p.x)), Math.max(...xy.map((p) => p.y)) - Math.min(...xy.map((p) => p.y)));
    if (!inside || size < 110) this.fit(pts);
  }
  /** Zoom so that there is something to choose from: a region for trains, a country or more for planes, a city for buses. */
  private survey(mode: Mode, at: LngLat) {
    const z = this.map.getZoom();
    const small = innerWidth < 821 ? 0.5 : 0;
    const go = (zoom: number, center = at) => this.map.flyTo({ center, zoom, duration: 1100, offset: this.offset() });
    if (mode === 'train' && (z > 9.4 || z < 6)) go(8.7 - small, z < 6 ? [game.s.company.lon, game.s.company.lat] : at);
    else if (mode === 'coach' && (z > 9.4 || z < 6)) go(7.8 - small, z < 6 ? [game.s.company.lon, game.s.company.lat] : at);
    else if (mode === 'plane' && z > 6) go(4.9 - small);
    else if ((mode === 'bus' || mode === 'tram') && z < 11) go(12.4, [game.s.company.lon, game.s.company.lat]);
  }
  fit(pts: LngLat[]) {
    if (!pts.length || !this.map) return;
    const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
    for (const p of pts) b.extend(p);
    this.map.fitBounds(b, { padding: this.padding(), maxZoom: 14.5, duration: 1200 });
  }
  /** the middle of what the player sees, next to or above the open panel */
  center(): LngLat {
    const el = this.map.getContainer();
    const [x, y] = this.offset();
    const c = this.map.unproject([el.clientWidth / 2 + x, el.clientHeight / 2 + y]);
    return [c.lng, c.lat];
  }

  private src(id: string) {
    return this.map.getSource(id) as GeoJSONSource | undefined;
  }
  private set(id: string, f: Feature[]) {
    this.src(id)?.setData(fc(f));
  }

  private layers() {
    const m = this.map;
    for (const id of ['rail', 'heat', 'lines', 'ghost', 'stations', 'airports', 'spots', 'stops', 'draft', 'veh', 'dis', 'works', 'pick', 'pull', 'event', 'charter', 'charter-veh'])
      m.addSource(id, { type: 'geojson', data: fc(), ...(id === 'rail' ? { tolerance: 0.6 } : {}) });
    const col: ExpressionSpecification = ['get', 'color'];
    const w = (a: number, b: number, c: number): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], 5, a, 10, b, 15, c];
    // our lines go above all roads and below the names (the style also has early symbols such as one-way arrows)
    const base = m.getStyle().layers;
    const lastDrawn = base.findLastIndex((l) => l.type !== 'symbol');
    const firstLabel = base[lastDrawn + 1]?.id;

    m.addLayer({ id: 'heat', type: 'circle', source: 'heat', layout: { visibility: 'none' }, paint: {
      'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 11, 2.2, 17, 90], 'circle-blur': 0.7, 'circle-opacity': ['interpolate', ['linear'], ['+', ['get', 'p'], ['get', 'j']], 0, 0.05, 150, 0.35, 700, 0.75],
      'circle-color': ['interpolate', ['linear'], ['/', ['get', 'j'], ['+', 1, ['get', 'p'], ['get', 'j']]], 0, '#3ddbc1', 0.5, '#ffb52e', 1, '#ff7d9c'] } }, firstLabel);
    m.addLayer({ id: 'rail', type: 'line', source: 'rail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {
      'line-color': ['match', ['get', 'v'], 0, '#7d6c56', '#4a6480'], 'line-width': ['interpolate', ['linear'], ['zoom'], 5, ['case', ['>', ['get', 's'], 220], 1.1, 0.5], 10, ['case', ['>', ['get', 't'], 1], 2, 1.2], 15, 3], 'line-opacity': 0.75 } }, firstLabel);
    m.addLayer({ id: 'works', type: 'line', source: 'works', minzoom: 11, paint: { 'line-color': '#ff8a4c', 'line-width': w(1, 2, 4), 'line-dasharray': [1.5, 1.2] } }, firstLabel);
    m.addLayer({ id: 'lines-case', type: 'line', source: 'lines', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#080d13', 'line-width': w(3.4, 6, 11), 'line-opacity': 0.85 } }, firstLabel);
    m.addLayer({ id: 'lines', type: 'line', source: 'lines', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': col, 'line-width': w(1.8, 3.4, 6.5), 'line-opacity': ['case', ['==', ['get', 'dim'], true], 0.3, 1] } }, firstLabel);
    m.addLayer({ id: 'lines-hit', type: 'line', source: 'lines', filter: ['==', ['get', 'hit'], true], paint: { 'line-color': '#ff4d4d', 'line-width': w(2.4, 4.4, 8), 'line-dasharray': [0.8, 1.4] } }, firstLabel);
    m.addLayer({ id: 'charter', type: 'line', source: 'charter', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#dfe8f0', 'line-width': w(1.6, 2.6, 4), 'line-dasharray': [0.6, 2.2], 'line-opacity': ['case', ['get', 'on'], 0.95, 0.5] } }, firstLabel);
    m.addLayer({ id: 'ghost', type: 'line', source: 'ghost', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['==', ['get', 'bad'], true], '#ff4d4d', ['==', ['get', 'fresh'], true], ACCENT, col], 'line-width': w(2.4, 4.4, 7), 'line-dasharray': [1.4, 1.1] } });

    m.addLayer({ id: 'spots', type: 'circle', source: 'spots', minzoom: 12.2, layout: { visibility: 'none' }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 1.8, 16, 6], 'circle-color': ['case', ['get', 'tram'], '#3ddbc1', '#8ea3b8'], 'circle-stroke-color': '#0a0f16', 'circle-stroke-width': 1, 'circle-opacity': 0.9 } });
    const paxR: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 5, ['interpolate', ['linear'], ['sqrt', ['get', 'pax']], 0, 0.8, 100, 1.6, 350, 4.5], 10, ['interpolate', ['linear'], ['sqrt', ['get', 'pax']], 0, 2.6, 100, 4.5, 350, 9], 15, 9];
    m.addLayer({ id: 'stations', type: 'circle', source: 'stations', filter: ['any', ['>', ['get', 'pax'], 9000], ['get', 'mine']], paint: { 'circle-radius': paxR, 'circle-color': ['case', ['get', 'mine'], '#f4f7fa', '#0e1620'], 'circle-stroke-color': ['case', ['get', 'mine'], '#0a0f16', '#7d97b0'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 11, 1.8] } });
    m.addLayer({ id: 'airports', type: 'circle', source: 'airports', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['interpolate', ['linear'], ['get', 'pax'], 0, 1.5, 60, 5], 11, 9], 'circle-color': ['case', ['get', 'mine'], '#ff7d9c', '#2a1922'], 'circle-stroke-color': '#ff7d9c', 'circle-stroke-width': 1.2 } });
    m.addLayer({ id: 'stops', type: 'circle', source: 'stops', minzoom: 10, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 14, 4.6, 17, 8], 'circle-color': '#f4f7fa', 'circle-stroke-color': '#0a0f16', 'circle-stroke-width': 1.6 } });
    m.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 5, 14, 8], 'circle-color': ACCENT, 'circle-stroke-color': '#0a0f16', 'circle-stroke-width': 2 } });
    // where people at the last stop want to go: the bigger, the more travellers
    m.addLayer({ id: 'pull', type: 'circle', source: 'pull', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'f'], 0, 12, 1, 26], 'circle-color': 'rgba(255,210,63,.16)', 'circle-stroke-color': ACCENT, 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: 'pull-n', type: 'symbol', source: 'pull', layout: { 'text-field': ['get', 'n'], 'text-font': BOLD, 'text-size': 11.5, 'text-offset': [0, -1.9], 'text-allow-overlap': true }, paint: { 'text-color': ACCENT, 'text-halo-color': '#0a0f16', 'text-halo-width': 1.6 } });
    m.addLayer({ id: 'event', type: 'circle', source: 'event', paint: { 'circle-radius': 10, 'circle-color': ['case', ['get', 'on'], '#c86bff', '#4b2a66'], 'circle-stroke-color': '#f0dcff', 'circle-stroke-width': 1.8, 'circle-translate': [0, -22] } });
    m.addLayer({ id: 'event-mark', type: 'symbol', source: 'event', layout: { 'text-field': '★', 'text-font': REG, 'text-size': 12, 'text-allow-overlap': true }, paint: { 'text-color': '#fff', 'text-translate': [0, -22] } });
    m.addLayer({ id: 'pick', type: 'circle', source: 'pick', paint: { 'circle-radius': 11, 'circle-color': 'rgba(255,210,63,.25)', 'circle-stroke-color': ACCENT, 'circle-stroke-width': 2.5 } });
    m.addLayer({ id: 'station-names', type: 'symbol', source: 'stations', minzoom: 7, filter: ['any', ['>', ['get', 'pax'], 9000], ['get', 'mine']], layout: { 'text-field': ['get', 'name'], 'text-font': ['case', ['get', 'mine'], ['literal', BOLD], ['literal', REG]], 'text-size': ['interpolate', ['linear'], ['zoom'], 7, 10, 13, 13], 'text-offset': [0, 1.05], 'text-anchor': 'top', 'text-optional': true, 'symbol-sort-key': ['-', 0, ['get', 'pax']] }, paint: { 'text-color': '#dfe8f0', 'text-halo-color': '#0a0f16', 'text-halo-width': 1.4 } });
    m.addLayer({ id: 'airport-names', type: 'symbol', source: 'airports', minzoom: 5.4, layout: { 'text-field': ['get', 'id'], 'text-font': BOLD, 'text-size': 11, 'text-offset': [0, 0.95], 'text-anchor': 'top', 'text-optional': true, 'symbol-sort-key': ['-', 0, ['get', 'pax']] }, paint: { 'text-color': '#ffb3c4', 'text-halo-color': '#0a0f16', 'text-halo-width': 1.4 } });
    m.addLayer({ id: 'stop-names', type: 'symbol', source: 'stops', minzoom: 13, layout: { 'text-field': ['get', 'name'], 'text-font': REG, 'text-size': 11, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': '#dfe8f0', 'text-halo-color': '#0a0f16', 'text-halo-width': 1.4 } });
    m.addLayer({ id: 'draft-names', type: 'symbol', source: 'draft', layout: { 'text-field': ['get', 'n'], 'text-font': BOLD, 'text-size': 11, 'text-allow-overlap': true }, paint: { 'text-color': '#0a0f16' } });
    m.addLayer({ id: 'veh', type: 'symbol', source: 'veh', layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 5, ['match', ['get', 'mode'], 'plane', 0.42, 'train', 0.32, 0.1], 10, ['match', ['get', 'mode'], ['plane', 'train'], 0.55, 0.34], 15, 0.85], 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    m.addLayer({ id: 'charter-veh', type: 'symbol', source: 'charter-veh', layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.42, 10, 0.55, 15, 0.85], 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    m.addLayer({ id: 'veh-full', type: 'circle', source: 'veh', minzoom: 9, filter: ['>=', ['get', 'load'], 0.95], paint: { 'circle-radius': 3, 'circle-color': '#ff4d4d', 'circle-stroke-color': '#0a0f16', 'circle-stroke-width': 1, 'circle-translate': [8, -8] } });
    m.addLayer({ id: 'dis', type: 'circle', source: 'dis', paint: { 'circle-radius': 9, 'circle-color': ['case', ['get', 'open'], '#ff4d4d', '#ff8a4c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    m.addLayer({ id: 'dis-mark', type: 'symbol', source: 'dis', layout: { 'text-field': '!', 'text-font': BOLD, 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    if (m.getSource('openmaptiles'))
      m.addLayer({ id: 'b3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14, paint: { 'fill-extrusion-color': '#1c2a39', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.75 } }, 'heat');
  }

  private events() {
    const m = this.map;
    const at = (e: MapMouseEvent, layers: string[], r: number) => {
      const p = e.point;
      const f = m.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers });
      // the nearest feature wins, bigger stations break ties
      let best: (typeof f)[number] | null = null;
      let bd = Infinity;
      for (const x of f) {
        if (x.geometry.type !== 'Point') {
          best ??= x;
          continue;
        }
        const q = m.project(x.geometry.coordinates as LngLat);
        if (x.layer.id === 'event') q.y -= 22;
        const d = Math.hypot(q.x - p.x, q.y - p.y) - Math.min(6, Math.sqrt(Number(x.properties.pax ?? 0)) / 40);
        if (d < bd) {
          bd = d;
          best = x;
        }
      }
      return best;
    };
    const touch = matchMedia('(pointer: coarse)').matches;
    // the style names a few icons that its own set lacks
    m.on('styleimagemissing', (e) => {
      if (!m.hasImage(e.id)) m.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    m.on('click', (e) => {
      const d = game.draft;
      const r = touch ? 18 : 10;
      if (game.picking) {
        const s = at(e, ['stations'], r);
        if (s && game.picking.length < 2 && !game.picking.includes(String(s.properties.id))) game.picking = [...game.picking, String(s.properties.id)];
        return;
      }
      if (d) {
        if (d.mode === 'train' || d.mode === 'plane') {
          const s = at(e, [d.mode === 'train' ? 'stations' : 'airports'], r + 4);
          if (s) void game.addStop(String(s.properties.id));
          return;
        }
        const near = m.getZoom() > 12 ? at(e, ['stops', 'spots'], r) : null;
        const [lon, lat] = near?.geometry.type === 'Point' ? (near.geometry.coordinates as LngLat) : [e.lngLat.lng, e.lngLat.lat];
        if (m.getZoom() < 10.5) return void m.flyTo({ center: e.lngLat, zoom: 13.2, offset: this.offset() });
        void game.addStreetStop(lat, lon);
        return;
      }
      const x = at(e, ['event', 'dis', 'charter-veh', 'veh', 'stops', 'stations', 'airports', 'lines', 'charter'], r - 2);
      if (!x) return;
      const id = String(x.properties.id);
      if (x.layer.id === 'event') game.panel = 'events';
      else if (x.layer.id === 'charter' || x.layer.id === 'charter-veh') game.panel = 'charters';
      else if (x.layer.id === 'dis') game.alert = id;
      else if (x.layer.id === 'veh') game.showVehicle(id);
      else if (x.layer.id === 'lines') game.showLine(id);
      else game.showPlace(id);
    });
    const names: Record<string, boolean> = { spots: true, stops: true, stations: true, airports: true, 'charter-veh': true, charter: true, veh: true, lines: true };
    if (!touch)
      m.on('mousemove', (e) => {
        const l = at(e, Object.keys(names).filter((k) => m.getLayer(k)), 6);
        m.getCanvas().style.cursor = l || game.draft ? 'pointer' : '';
        const label = l ? String(l.properties.name ?? '') : '';
        if (label && l!.geometry.type === 'Point' && (l!.layer.id !== 'stations' || m.getZoom() < 9)) {
          this.pop ??= new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: 'tip' });
          this.pop.setLngLat(l!.geometry.coordinates as LngLat).setText(label).addTo(m);
        } else this.pop?.remove();
      });
    m.on('moveend', () => void this.city());
    m.on('dragstart', () => (this.follow = null));
  }

  // ---------------------------------------------------------------- content

  /** All railways, coloured by electrification. */
  network() {
    if (!this.ready) return;
    const f: Feature[] = [];
    game.data.rail.edges.forEach(([, , , t, v, s], i) => {
      const g = game.geom.get(i);
      if (g) f.push(path(g, { t, v, s }));
    });
    this.set('rail', f);
  }
  places() {
    if (!this.ready || !game.s) return;
    const mine = new Set(game.s.lines.flatMap((l) => l.stops));
    this.set('stations', game.data.rail.nodes.map((n) => point([n.lon, n.lat], { id: n.id, name: n.name, pax: n.pax, mine: mine.has(n.id) })));
    this.set('airports', game.data.airports.map((a) => point([a.lon, a.lat], { id: a.id, name: a.name, pax: a.paxM, mine: mine.has(a.id) })));
    this.set('stops', game.s.stops.map((x) => point([x.lon, x.lat], { id: x.id, name: x.name })));
  }
  /** While drawing a line, everything that can be clicked is visible. */
  mode() {
    if (!this.ready) return;
    const m = this.map;
    const d = game.draft;
    const rail = d?.mode === 'train' || !!game.picking;
    const vis = (id: string, on: boolean) => m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    const f: ExpressionSpecification = ['any', ['get', 'mine'], ['>', ['get', 'pax'], ['interpolate', ['linear'], ['zoom'], 5, rail ? 6000 : 25000, 8, rail ? 200 : 4000, 9.5, rail ? 0 : 400, 11, 0]]];
    m.setFilter('stations', f as never);
    m.setFilter('station-names', f as never);
    const street = d && d.mode !== 'train' && d.mode !== 'plane';
    vis('spots', !!street);
    vis('rail', game.networkOn || rail);
    vis('airports', !d || d.mode === 'plane');
    vis('airport-names', !d || d.mode === 'plane');
    vis('heat', game.heat || !!street);
    m.setPaintProperty('lines', 'line-opacity', d ? 0.35 : ['case', ['==', ['get', 'dim'], true], 0.3, 1]);
    void this.city();
  }

  /** Stops, density and road works of the city in view, straight from the map tiles. */
  private async city() {
    if (!this.ready || game.phase !== 'play' || this.map.getZoom() < 12) return;
    const street = game.draft && game.draft.mode !== 'train' && game.draft.mode !== 'plane';
    if (!street && !game.heat) return;
    const b = this.map.getBounds();
    const u = 0.02;
    const box: [number, number, number, number] = [Math.floor(b.getWest() / u) * u, Math.floor(b.getSouth() / u) * u, Math.ceil(b.getEast() / u) * u, Math.ceil(b.getNorth() / u) * u];
    const k = box.join();
    if (k === this.spotBox) return;
    this.spotBox = k;
    try {
      const [s, h, w] = await Promise.all([game.call('spots', ...box), game.call('density', ...box), game.call('works', ...box)]);
      if (this.spotBox !== k) return;
      this.set('spots', s.map((x) => point([x.lon, x.lat], { name: x.name, tram: x.tram })));
      this.set('heat', h.map(([x, y, p, j]) => point([x, y], { p, j })));
      this.set('works', w.map((l) => path(l, {})));
    } catch {
      this.spotBox = '';
    }
  }

  private rail(r: NonNullable<LegView['rail']>): LngLat[] {
    const out: LngLat[] = [];
    for (const [raw, rev, a, b] of r) {
      let g = game.geom.get(raw) ?? [rev ? b : a, rev ? a : b];
      if (rev) g = g.slice().reverse();
      for (let i = out.length ? 1 : 0; i < g.length; i++) out.push(g[i]);
    }
    return out;
  }
  private leg(mode: Mode, l: LegView): Leg {
    const pts = l.detour ? this.rail(l.detour) : l.rail ? this.rail(l.rail) : l.road ? decodeLine(l.road) : mode === 'plane' ? greatCircle(l.from, l.to, 40) : [l.from, l.to];
    return { pts, cum: polylineKm(pts) };
  }

  lines() {
    if (!this.ready || !game.s) return;
    const f: Feature[] = [];
    this.legs.clear();
    const sel = game.panel === 'line' ? game.lineId : null;
    for (const v of game.net.lines) {
      const l = game.line(v.id);
      if (!l) continue;
      const legs = v.legs.map((x) => this.leg(v.mode, x));
      this.legs.set(v.id, legs);
      this.icon(v.mode, l.color);
      legs.forEach((g, i) => {
        if (g.pts.length > 1) f.push(path(g.pts, { id: v.id, name: l.name, color: l.color, hit: !!v.legs[i].hit && v.legs[i].hit!.answer !== 'detour', dim: (sel && sel !== v.id) || !!l.paused }));
      });
    }
    this.set('lines', f);
  }
  private icon(mode: Mode, color: string) {
    const id = `${mode}${color}`;
    if (this.icons.has(id)) return id;
    this.icons.add(id);
    this.map.addImage(id, vehicleIcon(mode, color), { pixelRatio: 2 });
    return id;
  }

  draft() {
    if (!this.ready) return;
    const d = game.draft;
    if (!d) {
      this.set('ghost', []);
      this.set('draft', []);
      return;
    }
    const pos = d.stops.map((id) => game.pos(id)).filter((p): p is LngLat => !!p);
    this.set('draft', pos.map((p, i) => point(p, { n: String(i + 1) })));
    const f: Feature[] = [];
    for (let i = 1; i < pos.length; i++) {
      if (d.mode === 'plane') f.push(path(greatCircle(pos[i - 1], pos[i], 40), { color: d.color }));
      else if (d.mode === 'train') {
        const g = game.ghosts[i - 1];
        f.push(path(g ? this.rail(g.rail) : [pos[i - 1], pos[i]], { color: d.color, bad: !g }));
      } else {
        const r = d.road?.[i - 1];
        f.push(path(r ? decodeLine(r.g) : [pos[i - 1], pos[i]], { color: d.color, fresh: (r?.newKm ?? 0) > 0.05 }));
      }
    }
    this.set('ghost', f);
  }
  pull() {
    if (!this.ready) return;
    const top = Math.max(1, ...game.partners.map((x) => x.pax));
    this.set('pull', game.partners.map((x) => point(game.pos(x.id)!, { f: x.pax / top, n: num(Math.round(x.pax)) })));
  }
  happenings() {
    if (this.ready && game.s) this.set('event', game.s.events.filter((e) => e.city).map((e) => point([e.lon, e.lat], { id: e.id, name: game.eventName(e), on: e.start <= game.s.min })));
  }
  /** Routes of private trips that are booked or on the road. */
  charters() {
    if (!this.ready || !game.s) return;
    this.trips.clear();
    const f: Feature[] = [];
    for (const c of game.s.charters) {
      if (c.state === 'offer') continue;
      const [a, b]: LngLat[] = [[c.from.lon, c.from.lat], [c.to.lon, c.to.lat]];
      const pts = c.rail ? this.rail(c.rail) : c.g ? decodeLine(c.g) : c.mode === 'plane' ? greatCircle(a, b, 40) : [a, b];
      if (pts.length < 2) continue;
      this.trips.set(c.id, { pts, cum: polylineKm(pts) });
      f.push(path(pts, { id: c.id, name: game.charterName(c), on: c.state === 'out' }));
    }
    this.set('charter', f);
  }
  /** Vehicles on private trips move by the clock: there, a stay, and back. */
  private tripVehicles(min: number) {
    const f: Feature[] = [];
    for (const c of game.s.charters) {
      const g = c.state === 'out' ? this.trips.get(c.id) : null;
      if (!g) continue;
      const mode = c.kind === 'shuttle' ? 'bus' : c.mode;
      const icon = this.icon(mode, game.s.company.color);
      const n = Math.min(6, c.own.length + c.hired);
      for (let i = 0; i < n; i++) {
        // the group follows each other closely; shuttles spread over the route
        const at = min - c.leave - (c.kind === 'shuttle' ? 0 : i * 1.5);
        let u: number;
        let back: boolean;
        if (c.kind === 'shuttle') {
          const q = (((at / (2 * c.min) + i / n) % 1) + 1) % 1;
          back = q > 0.5;
          u = back ? 2 - 2 * q : 2 * q;
        } else {
          const there = c.min + c.late;
          back = at > there + c.stay;
          u = back ? 1 - (at - there - c.stay) / c.min : at / there;
        }
        u = Math.max(0, Math.min(1, u));
        const [a, b] = [pointAt(g.pts, g.cum, Math.max(0, u - 0.01)), pointAt(g.pts, g.cum, Math.min(1, u + 0.01))];
        f.push(point(pointAt(g.pts, g.cum, u), { id: c.id, icon, rot: bearing(a, b) + (back ? 180 : 0), name: game.charterName(c) }));
      }
    }
    if (f.length || this.hadTrips) this.set('charter-veh', f);
    this.hadTrips = f.length > 0;
  }
  pick() {
    if (this.ready) this.set('pick', (game.picking ?? []).map((id) => point(game.pos(id)!, {})));
  }
  disruptions() {
    if (this.ready && game.s) this.set('dis', game.s.disruptions.filter((d) => d.hits.length).map((d) => point([d.lon, d.lat], { id: d.id, open: d.hits.some((h) => !d.answer[h.line]) })));
  }

  /** Where a vehicle is right now; between two reports from the worker its movement is predicted. */
  private vehicles(now: number) {
    if (!this.ready || !game.s) return;
    const tk = game.tick;
    const min = tk.min + (Math.min(250, now - game.tickAt) / 1000) * tk.speed;
    this.tripVehicles(min);
    const f: Feature[] = [];
    let at: LngLat | null = null;
    const views = new Map<string, LineView>(game.net.lines.map((l) => [l.id, l]));
    const b = this.map.getBounds();
    const z = this.map.getZoom();
    for (const [id, li, leg, dir, phase, t0, t1, load, stop] of tk.veh) {
      const lid = tk.lineIds[li];
      const v = views.get(lid);
      const legs = this.legs.get(lid);
      const line = game.line(lid);
      if (!v || !legs || !line) continue;
      // city vehicles are too small to see from far away
      if (z < 9 && v.mode !== 'train' && v.mode !== 'plane' && id !== this.follow) continue;
      let p: LngLat;
      let rot: number;
      const g = legs[leg] ?? legs[Math.max(0, Math.min(legs.length - 1, stop))];
      if (!g || !g.pts.length) continue;
      if (phase === 2 && legs[leg]) {
        let q = t1 > t0 ? Math.max(0, Math.min(1, (min - t0) / (t1 - t0))) : 1;
        // speed up and slow down near stops
        const e = Math.min(0.15, 1.2 / Math.max(1, t1 - t0));
        q = q < e ? (q * q) / (2 * e) / (1 - e) : q > 1 - e ? 1 - ((1 - q) * (1 - q)) / (2 * e) / (1 - e) : (q - e / 2) / (1 - e);
        const u = dir === 1 ? q : 1 - q;
        p = pointAt(g.pts, g.cum, u);
        const du = Math.min(0.02, 0.05 / Math.max(0.05, g.cum[g.cum.length - 1]));
        const [a, c] = [pointAt(g.pts, g.cum, Math.max(0, u - du)), pointAt(g.pts, g.cum, Math.min(1, u + du))];
        rot = bearing(a, c) + (dir === 1 ? 0 : 180);
      } else {
        const near = stop < v.legs.length ? stop : stop - 1;
        const h = legs[near];
        if (!h?.pts.length) continue;
        const start = stop < v.legs.length;
        p = start ? h.pts[0] : h.pts[h.pts.length - 1];
        const q = h.pts;
        rot = start ? bearing(q[0], q[Math.min(1, q.length - 1)]) : bearing(q[Math.max(0, q.length - 2)], q[q.length - 1]);
        if (dir === -1) rot += 180;
      }
      if (id === this.follow) at = p;
      if (p[0] < b.getWest() - 0.2 || p[0] > b.getEast() + 0.2 || p[1] < b.getSouth() - 0.2 || p[1] > b.getNorth() + 0.2) continue;
      const n = Math.round(load);
      f.push(point(p, { id, icon: `${v.mode}${line.color}`, rot, mode: v.mode, load: v.cap ? load / v.cap : 0, name: `${line.name} · ${n}` }));
    }
    this.set('veh', f);
    if (at && !this.map.isMoving()) this.map.easeTo({ center: at, duration: 200, easing: (x) => x, offset: this.offset() });
  }
}
