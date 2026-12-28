# Mobility Tycoon

One network, every way to travel. Build a company that runs trains, trams, buses, coaches and planes in ten European countries, on the real railway, real streets and real airports.

**Play: https://mobility-tycoon.sibrenwieme.com**

Free hobby project. Not affiliated with any operator, manufacturer or other game.

## What it does

- **People travel from place to place, not along a line.** Every journey picks the best door-to-door combination of your lines, against the car and other companies.
- **Real demand.** Belgian stations use the NMBS 2025 counts, France, Switzerland and Britain their published counts per station, flights Eurostat's numbers per route. Other countries are estimated and scaled to national totals.
- **Any city.** Streets, buildings, stops and tram tracks come straight from the map.
- **Disruptions you solve yourself.** Simulated, or from live feeds: detour, replacement buses, turn back early, fewer services, cancel or wait.
- **Advice when you want it.** Suggested train and bus lines, where people want to go, and what would make a line earn more.
- **Travel events.** Festivals, matches and fairs bring extra travellers for a few days; advertise or hire vehicles to profit.
- **Seasons and school holidays.** The coast fills up in summer and the mountains in winter, commuter lines are quieter when schools are closed, and flights follow the real months of each airport. School holidays come from OpenHolidays (ODbL), airport months from Eurostat.
- **Lines that grow popular.** Punctual, roomy lines win regulars who come back. Campaigns, day tickets, season tickets and free weekends speed it up.
- **Private trips.** Football clubs, schools, ski groups and events ask for vehicles of their own.
- **Career and free play**, four difficulty levels and your own settings. English and Dutch.

## Run it

```bash
npm install
npm run dev
```

`npm test` runs the simulation and data checks, `npm run build` makes the installable web app in `dist/`.

| Command | What |
|---|---|
| `LIVE=1 npx vitest run tests/live.test.ts` | asks every live source for real and checks that it can be read |
| `LIVE=1 npx vitest run tests/suggest.test.ts` | reads the real map and checks that the suggested bus line earns money in every starting city |
| `BALANCE_OUT=folder npx vitest run tests/balance.test.ts` | also writes how fast first lines pay back |

### Live reports

Most sources can be read by the browser directly. NS, NDW, DGT, Bison Futé and airport reports (METAR) cannot, so they go through the small helper in `worker/`. The dev server has it built in. `npm run deploy` puts the game and the helper on one Cloudflare address, with the helper under `/feeds`. Without the helper, or when a source is down, the game simulates disruptions there instead.

The game's earlier addresses (`mobility-tycoon` and `train-tram-bus-plane-tycoon` on `workers.dev`) stay online with a button that moves saved games to the current one. An app on an iPhone's home screen has its own storage, so games can also be copied and pasted on the start screen. `npm run deploy` updates the first, `npm run deploy:old` the second.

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
