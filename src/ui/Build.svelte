<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { country, money, num, shortDate, t } from '../core/i18n.svelte.ts';
  import { COUNTRIES } from '../core/config';
  import { DEPOT_COST, DEPOT_ROOM, LICENCE, LICENCE_REP, concessionCost, depotUpgrade } from '../sim/economy';
  import type { DepotKind, Project } from '../core/types';
  import Icon from './Icon.svelte';

  type Info = Awaited<ReturnType<typeof game.call<'company'>>>;
  type Q = Awaited<ReturnType<typeof game.call<'quoteProject'>>>;
  let co = $state.raw<Info | null>(null);
  let work = $state<Project['type'] | null>(null);
  let quote = $state.raw<Q | null>(null);
  $effect(() => {
    void [game.s.depots, game.s.vehicles.length];
    void game.call('company').then((x) => (co = x), () => {});
  });
  const KINDS: DepotKind[] = ['road', 'tram', 'rail', 'air'];
  const cities = $derived([...new Map(game.s.stops.map((x) => [`${x.cc}:${x.city}`, x])).values()].filter((x) => x.city));
  const picks = $derived(game.picking ?? []);
  $effect(() => {
    if (work && picks.length === 2) void game.call('quoteProject', work, picks[0], picks[1]).then((x) => (quote = x), () => {});
    else quote = null;
  });
  function choose(w: Project['type']) {
    work = work === w ? null : w;
    game.picking = work ? [] : null;
  }
  async function start() {
    if (work && picks.length === 2 && (await game.do('startProject', work, picks[0], picks[1]))) {
      work = null;
      game.picking = null;
    }
  }
  function place(k: DepotKind): string | null {
    const m = k === 'rail' ? ['train'] : k === 'air' ? ['plane'] : k === 'tram' ? ['tram'] : ['bus', 'coach'];
    return game.s.lines.find((l) => m.includes(l.mode))?.stops[0] ?? null;
  }
</script>

<h2>{t('nav.build')}</h2>
<div class="sec first">
  <h3>{t('build.concessions')}</h3>
  <p class="small soft">{t('build.concessionsText')}</p>
  {#each cities as c}
    {@const have = game.s.concessions.includes(`${c.cc}:${c.city}`)}
    <div class="item"><span class="grow">{c.city}</span>{#if have}<span class="good small">{t('build.owned')}</span>{:else}<button class="btn sm go" onclick={() => game.do('concession', c.cc, c.city)}>{t('build.sign', { x: money(concessionCost(c.cityPop)) })}</button>{/if}</div>
  {:else}<p class="small dim">{t('build.noCities')}</p>{/each}
</div>
<div class="sec">
  <h3>{t('build.track')}</h3>
  <p class="small soft">{t('build.trackText')}</p>
  {#each ['electrify', 'double', 'speed', 'link'] as const as w}
    <button class="item" class:on={work === w} onclick={() => choose(w)}><span class="grow"><b>{t(`build.${w}`)}</b><br /><span class="small soft">{t(`build.${w}Text`)}</span></span></button>
  {/each}
  {#if work}
    <div class="note">
      {#if !picks.length}{t('build.pick1')}{:else}{picks.map((x) => game.name(x)).join(' – ')}{#if picks.length === 1}<br />{t('build.pick2')}{/if}{/if}
      {#if quote}
        {#if quote.ok}<br />{t('build.quote', { km: num(quote.km, 1), days: quote.days })}<div class="row acts"><button class="btn go sm" onclick={start}>{t('build.start', { x: money(quote.cost) })}</button><button class="btn sm" onclick={() => (game.picking = [])}>{t('editor.cancel')}</button></div>
        {:else}<p class="bad">{t(`err.${quote.why}`, { a: game.name(picks[0]), b: game.name(picks[1]), cc: '' })}</p><button class="btn sm" onclick={() => (game.picking = [])}>{t('menu.back')}</button>{/if}
      {/if}
    </div>
  {/if}
  {#each game.s.projects as p (p.id)}
    <div class="item col"><div class="row full"><b class="grow">{t(`build.${p.type}`)}</b><span class="small soft">{t('build.ready', { date: shortDate(p.done) })}</span></div><div class="bar full"><i style:width="{Math.min(100, ((game.min - p.start) / (p.done - p.start)) * 100)}%"></i></div></div>
  {/each}
</div>
<div class="sec">
  <h3>{t('build.licences')}</h3>
  <p class="small soft">{t('build.licencesText')}</p>
  {#each COUNTRIES as cc}
    {@const have = game.s.mode === 'free' || game.s.licences.includes(cc)}
    {@const low = game.s.rep < (LICENCE_REP[cc] ?? 0)}
    <div class="item slim"><span class="grow">{country(cc)}</span>{#if have}<span class="good small">{t('build.owned')}</span>{:else}{#if low}<span class="small dim">{t('build.needRep', { x: LICENCE_REP[cc] })}</span>{/if}<button class="btn sm" disabled={low} onclick={() => game.do('licence', cc)}>{money(LICENCE[cc])}</button>{/if}</div>
  {/each}
</div>
<div class="sec">
  <h3>{t('build.depots')}</h3>
  <p class="small soft">{t('build.depotText')}</p>
  {#each KINDS as k}
    {@const ds = game.s.depots.filter((d) => d.kind === k)}
    {@const up = ds.find((d) => d.level < 3)}
    <div class="item"><Icon name={k === 'rail' ? 'train' : k === 'air' ? 'plane' : k === 'tram' ? 'tram' : 'bus'} /><span class="grow">{t(`depot.${k}`)}<br /><span class="small soft n">{t('build.used', { n: co?.parked[k] ?? 0, max: co?.room[k] ?? 0 })}</span></span>
      {#if up}<button class="btn sm" title={t('build.enlarge', { x: money(depotUpgrade(k, up.level)) })} onclick={() => game.do('upgradeDepot', up.id)}>+{DEPOT_ROOM[k][up.level + 1] - DEPOT_ROOM[k][up.level]}: {money(depotUpgrade(k, up.level))}</button>
      {:else if place(k)}<button class="btn sm" onclick={() => game.do('depot', k, place(k)!)}>+{DEPOT_ROOM[k][1]}: {money(DEPOT_COST[k])}</button>{/if}</div>
  {/each}
</div>

<style>
  .first { border: 0; margin-top: 4px; } .on { box-shadow: inset 0 0 0 2px var(--go); } .acts { margin-top: 10px; }
  .slim { padding: 6px 8px 6px 12px; min-height: 46px; } .col { flex-direction: column; align-items: stretch; } .full { width: 100%; }
</style>
