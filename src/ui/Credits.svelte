<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { t } from '../core/i18n.svelte.ts';
  const A: [string, [string, string, string][]][] = [
    ['cr.map', [['OpenStreetMap', 'https://www.openstreetmap.org/copyright', 'ODbL'], ['OpenFreeMap / OpenMapTiles', 'https://openfreemap.org', 'BSD / CC BY'], ['MapLibre GL', 'https://maplibre.org', 'BSD'], ['Natural Earth', 'https://www.naturalearthdata.com', 'public domain']]],
    ['cr.data', [['NMBS/SNCB 2025', 'https://www.belgiantrain.be', 'published counts'], ['SNCF Open Data', 'https://ressources.data.sncf.com', 'ODbL'], ['SBB Open Data', 'https://data.sbb.ch', 'open use'], ['Office of Rail and Road', 'https://dataportal.orr.gov.uk', 'OGL 3.0'], ['Eurostat', 'https://ec.europa.eu/eurostat', 'CC BY 4.0'], ['OpenHolidays API', 'https://www.openholidaysapi.org', 'ODbL'], ['GeoNames', 'https://www.geonames.org', 'CC BY 4.0'], ['OurAirports', 'https://ourairports.com/data', 'public domain']]],
    ['cr.feeds', [['iRail', 'https://irail.be', ''], ['OVapi', 'https://gtfs.ovapi.nl', ''], ['SNCF (transport.data.gouv.fr)', 'https://transport.data.gouv.fr', 'ODbL'], ['GIPOD Digitaal Vlaanderen', 'https://www.vlaanderen.be/digitaal-vlaanderen', ''], ['Brussels Mobility', 'https://data.mobility.brussels', ''], ['Autobahn GmbH', 'https://autobahn.de', ''], ['Open-Meteo', 'https://open-meteo.com', 'CC BY 4.0'], ['aviationweather.gov', 'https://aviationweather.gov', 'public domain'], ['Transport for London', 'https://tfl.gov.uk', 'OGL'], ['Bison Futé', 'https://www.bison-fute.gouv.fr', 'Licence Ouverte'], ['Ville de Paris', 'https://opendata.paris.fr', 'ODbL'], ['DGT', 'https://nap.dgt.es', ''], ['NDW', 'https://opendata.ndw.nu', 'CC0']]],
    ['cr.drawings', [['MLGTraffic', 'http://www.mlgtraffic.net', 'CC BY-NC-SA']]],
  ];
</script>

<h2>{t('set.credits')}</h2>
<p class="soft top">{t('cr.intro')}</p>
<p class="small dim top">{t('cr.est')}</p>
{#each A as [k, l]}<div class="sec top"><h3>{t(k)}</h3>{#each l as [n, u, lic]}<p class="row small"><a class="grow" href={u} target="_blank" rel="noopener">{n}</a><span class="dim">{lic}</span></p>{/each}</div>{/each}
{#if game.credits.length}
  <div class="sec"><h3>{t('cr.photos')}</h3><p class="small dim">{t('cr.photosText')}</p>
    {#each game.credits as c (c.id)}<p class="small"><b>{c.name}</b>: <a href={c.page} target="_blank" rel="noopener">{c.by}</a>, {#if c.licUrl}<a href={c.licUrl} target="_blank" rel="noopener">{c.lic}</a>{:else}{c.lic}{/if}</p>{/each}
  </div>
{/if}

<style>.top { margin-top: 12px; } a { color: var(--train); }</style>
