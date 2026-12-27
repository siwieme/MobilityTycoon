<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { country, money, num, t } from '../core/i18n.svelte.ts';
  import type { PlaceInfo } from '../core/protocol';
  import type { Mode } from '../core/types';
  import Badge from './Badge.svelte';
  const id = $derived(game.placeId!);
  const node = $derived(game.nodes.get(id));
  const air = $derived(game.airports.get(id));
  const stop = $derived(game.s.stops.find((x) => x.id === id));
  let info = $state.raw<PlaceInfo | null>(null);
  const hour = $derived(Math.floor(game.min / 30));
  $effect(() => {
    void [game.net.version, hour, game.s.presence[id]];
    void game.call('place', id).then((x) => (info = x), () => {});
  });
  const lv = $derived(game.s.presence[id] ?? 0);
  const wx = $derived(game.s.weather[id]);
  const max = $derived(Math.max(1, ...(info?.top.map((x) => x.pool) ?? [])));
  async function from(m: Mode) {
    game.newLine(m);
    await game.addStop(id);
  }
  const mode = $derived<Mode>(node ? 'train' : air ? 'plane' : (game.s.lines.find((l) => l.stops.includes(id))?.mode ?? 'bus'));
</script>

<h2>{game.name(id)}</h2>
<p class="soft">{t(node ? 'place.station' : air ? 'place.airport' : 'place.stop')}, {node ? country(node.cc) : air ? country(air.cc) : stop?.city}</p>
<div class="stack top">
  {#if node}<p>{t('place.weekday', { n: num(node.pax) })} <span class="small dim">({t(node.real ? 'place.real' : 'place.est')})</span></p>{/if}
  {#if air}<p>{t('place.year', { n: num(air.paxM, 1) })}<br /><span class="soft">{t('place.runway', { n: num(air.runway) })}</span></p>{/if}
  {#if stop}<p>{t('editor.people', { pop: num(stop.pop), jobs: num(stop.jobs) })}</p>{/if}
  {#if wx}<p class="note">{t('wx.text', { temp: num(wx.temp), wind: num(wx.wind), vis: num(wx.vis, 1) })}{#if wx.snow > 0.1}, {t('wx.snow')}{/if}{#if wx.storm}, {t('wx.storm')}{/if}{#if wx.live} <span class="good">{t('wx.live')}</span>{/if}</p>{/if}
  {#if !stop || mode !== 'coach'}<button class="btn go" onclick={() => from(mode)}>{t('place.newFrom')}</button>{/if}
  {#if info?.lines.length}
    <div class="sec"><h3>{t('place.lines')}</h3><p class="soft small n">{t('place.waiting')}: {num(Math.round(info.waiting))}</p>
      {#each info.lines as x (x.id)}{@const l = game.line(x.id)}{#if l}<button class="item" onclick={() => game.showLine(l.id)}><Badge name={l.name} color={l.color} /><span class="grow cut">{game.name(l.stops[l.stops.length - 1])}</span><span class="n small soft">{t('lines.pax', { n: num(Math.round(x.daily)) })}</span></button>{/if}{/each}
    </div>
  {/if}
  {#if !stop && lv > 0}
    <div class="sec"><div class="row"><span class="grow">{t(`place.level${lv}`)}</span>{#if lv < 3 && info}<button class="btn sm" onclick={() => game.do('upgradeStation', id)}>{t('place.upgrade', { x: money(info.stationCost) })}</button>{/if}</div>{#if air}<p class="soft small n">{t('place.gates')}: {game.s.gates[id] ?? 0}</p>{/if}</div>
  {/if}
  {#if info?.top.length}
    <div class="sec"><h3>{t('place.where')}</h3><p class="small dim">{t('place.whereText')}</p>
      {#each info.top as x (x.id)}<div class="dest"><div class="row"><button class="grow cut" onclick={() => { const p = game.pos(x.id); if (p) game.flyTo(p); game.showPlace(x.id); }}>{x.name}</button><span class="n small"><b class="good">{x.ours >= 1 ? num(Math.round(x.ours)) : ''}</b> <span class="soft">{num(Math.round(x.pool))}</span></span></div><div class="bar"><i class="all" style:width="{(x.pool / max) * 100}%"><i style:width="{Math.min(100, (x.ours / x.pool) * 100)}%"></i></i></div></div>{/each}
    </div>
  {/if}
</div>

<style>
  .top { margin-top: 14px; gap: 13px; } .dest { display: flex; flex-direction: column; gap: 4px; } .dest button:hover { text-decoration: underline; }
  .all { background: #38516e !important; } .all i { display: block; height: 100%; background: var(--good); }
</style>
