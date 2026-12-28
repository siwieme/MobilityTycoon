<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { date, money, num, t } from '../core/i18n.svelte.ts';
  import type { TravelEvent } from '../core/types';
  import Charters from './Charters.svelte';
  import Seasons from './Seasons.svelte';
  type Info = NonNullable<Awaited<ReturnType<typeof game.call<'event'>>>>;
  let info = $state.raw<Record<string, Info>>({});
  const day = $derived(Math.floor(game.min / 1440));
  const list = $derived([...game.s.events].sort((a, b) => a.start - b.start));
  const asked = $derived(game.s.charters.filter((c) => c.state === 'offer').length);
  $effect(() => {
    void [day, game.net.version, game.s.events.map((e) => `${e.id}${e.promo}${e.room}`).join()];
    for (const e of game.s.events) void game.call('event', e.id).then((x) => { if (x) info = { ...info, [e.id]: x }; }, () => {});
  });
  function when(e: TravelEvent) {
    const n = Math.round((e.end - e.start) / 1440);
    if (e.start <= game.min) return t('event.now', { date: date(e.end - 1) });
    return n > 1 ? t('event.from', { a: date(e.start), n }) : date(e.start);
  }
</script>

<h2>{t('nav.events')}</h2>
<div class="seg top">{#each ['events', 'charters', 'seasons'] as const as k}<button class:on={game.panel === k} onclick={() => (game.panel = k)}>{t(k === 'events' ? 'nav.events' : k === 'charters' ? 'ch.tab' : 'season.tab')}{#if k === 'charters' && asked}<b class="n num">{asked}</b>{/if}</button>{/each}</div>
{#if game.panel === 'charters'}<Charters />{:else if game.panel === 'seasons'}<Seasons />{:else}
<p class="soft small top">{t('event.text')}</p>
<div class="stack top">
  {#each list as e (e.id)}
    {@const i = info[e.id]}
    <div class="item col" class:on={e.start <= game.min}>
      <button class="head" onclick={() => e.city && game.flyTo([e.lon, e.lat], 10)}><b>{game.eventName(e)}</b><br /><span class="small soft">{when(e)}</span></button>
      {#if i && i.pax >= 1}
        <p class="small">{t('event.expect', { n: num(Math.round(i.pax)), x: money(i.income) })}</p>
        {#if e.pax >= 1}<p class="small good">{t('event.sofar', { n: num(Math.round(e.pax)), x: money(e.income) })}</p>{/if}
        <div class="row wrap">
          {#if e.promo}<span class="small good">{t('event.promoOn')}</span>{:else}<button class="btn sm" title={t('event.promoText')} onclick={() => game.do('supportEvent', e.id, 'promo')}>{t('event.promo', { x: money(i.promo) })}</button>{/if}
          {#if e.room}<span class="small good">{t('event.roomOn')}</span>{:else}<button class="btn sm" title={t('event.roomText')} onclick={() => game.do('supportEvent', e.id, 'room')}>{t('event.room', { x: money(i.room) })}</button>{/if}
        </div>
        {#if !e.promo || !e.room}<p class="small dim">{t('event.help')}</p>{/if}
      {:else if i}<p class="small warn">{t('event.far', { n: num(Math.max(1, Math.round(i.near))) })}</p>{/if}
    </div>
  {:else}<p class="note">{t(game.s.lines.length ? 'event.none' : 'event.noLines')}</p>{/each}
</div>
{/if}

<style>
  .num { margin-left: 7px; padding: 0 6px; border-radius: 9px; background: #8b4bc0; color: #fff; font-size: 0.78rem; }
  .top { margin-top: 12px; } .col { flex-direction: column; align-items: flex-start; gap: 8px; border-left: 3px solid #4b2a66; } .on { border-left-color: #c86bff; } .head { width: 100%; } .warn { color: var(--warn); }
</style>
