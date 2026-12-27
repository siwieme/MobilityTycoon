# TrainTramBusPlaneTycoon

One network, every way to travel. Build a company that runs trains, trams, buses, coaches and planes in ten European countries, on the real railway, real streets and real airports.

Free hobby project. Not affiliated with any operator, manufacturer or other game.

## What it does

- **People travel from place to place, not along a line.** Every journey picks the best door-to-door combination of your lines, against the car and other companies.
- **Real demand.** Belgian stations use the NMBS 2025 counts, France, Switzerland and Britain their published counts per station, flights Eurostat's numbers per route. Other countries are estimated and scaled to national totals.
- **Any city.** Streets, buildings, stops and tram tracks come straight from the map.
- **Disruptions you solve yourself.** Simulated, or from live feeds: detour, replacement buses, turn back early, fewer services, cancel or wait.
- **Career and free play**, four difficulty levels and your own settings. English and Dutch.

## Run it

```bash
npm install
npm run dev
```

`npm test` runs the simulation and data checks, `npm run build` makes the installable web app in `dist/`.

## Layout

| Folder | What |
|---|---|
| `src/sim` | the simulation, runs in a Web Worker: network, journeys, vehicles, money, disruptions |
| `src/city` | streets, stops and districts from map tiles |
| `src/map`, `src/ui`, `src/core` | map layers, panels, state, saves and texts |
| `worker` | small proxy for live feeds that browsers cannot read directly |
| `tools` | builds `public/data` and `public/img` from open data |
| `tests` | checks on the real data: routes between cities, passenger flows |

## Data

`public/data` is committed, so you don't need the tools to play. To rebuild it, fetch the inputs into `tools/.cache` (see `tools/osm_fetch.py`, `tools/osm_extract.py` and `tools/fetch_stats.py`), then run `npm run data`.

Map data © OpenStreetMap contributors (ODbL). Vehicle photos come from Wikimedia Commons, each with its own licence; side-view drawings come from MLGTraffic (CC BY-NC-SA). All sources are listed in the game under Settings, and in `public/data/credits.json`.
