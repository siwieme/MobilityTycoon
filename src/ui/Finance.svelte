<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { money, t } from '../core/i18n.svelte.ts';
  import type { LedgerDay } from '../core/types';
  import { dayResult as res } from '../core/result';
  import Bars from './Bars.svelte';
  let co = $state.raw<{ value: number; credit: number } | null>(null);
  $effect(() => {
    void [game.s.loan, game.s.ledger.length, game.s.vehicles.length];
    void game.call('company').then((x) => (co = x), () => {});
  });
  let week = $state(true);
  const days = $derived(week ? game.s.ledger.slice(-7) : [game.s.today]);
  const sum = (k: keyof LedgerDay) => days.reduce((a, d) => a + (d[k] ?? 0), 0);
  const step = $derived(game.s.diff.cash >= 5e6 ? 5e6 : 1e6);
</script>

<h2>{t('nav.finance')}</h2>
<div class="stats"><div><b class="n" class:bad={game.s.cash < 0}>{game.s.rich ? t('hud.unlimited') : money(game.s.cash)}</b><span>{t('fin.balance')}</span></div><div><b class="n">{co ? money(co.value) : '–'}</b><span>{t('fin.value')}</span></div></div>
<div class="sec">
  <h3>{t('fin.chart')}</h3>
  {#if game.s.ledger.length}<Bars data={game.s.ledger.slice(-60).map((d) => ({ day: d.day, v: res(d) }))} height={96} />{:else}<p class="soft">{t('fin.noDays')}</p>{/if}
</div>
<div class="sec">
  <div class="seg"><button class:on={week} onclick={() => (week = true)}>{t('fin.week')}</button><button class:on={!week} onclick={() => (week = false)}>{t('fin.today')}</button></div>
  <div class="kv">
    {#each ['tickets', 'subsidy', 'shops'] as const as k}<span class="soft">{t(`fin.${k}`)}</span><span>{money(sum(k))}</span>{/each}
    {#if days.some((d) => d.charter)}<span class="soft">{t('fin.charter')}</span><span>{money(sum('charter'))}</span>{/if}
    {#each ['running', 'crew', 'access', 'upkeep', 'other'] as const as k}<span class="soft">{t(`fin.${k}`)}</span><span>{money(-sum(k))}</span>{/each}
    <span class="sum">{t('fin.result')}</span><span class="sum" class:good={days.reduce((a, d) => a + res(d), 0) > 0} class:bad={days.reduce((a, d) => a + res(d), 0) < 0}>{money(days.reduce((a, d) => a + res(d), 0))}</span>
    <span class="soft">{t('fin.invest')}</span><span>{money(-sum('invest'))}</span>
  </div>
</div>
{#if !game.s.rich}
  <div class="sec">
    <div class="row"><h3 class="grow">{t('fin.loan')}</h3><b class="n">{money(game.s.loan)}</b></div>
    {#if co}<p class="small soft">{t('fin.credit', { x: money(Math.max(0, co.credit)) })}, {(game.s.diff.loanRate * 100).toLocaleString()}%</p>{/if}
    <div class="row"><button class="btn sm grow" disabled={!co || co.credit - game.s.loan < step} onclick={() => game.do('loan', step)}>{t('fin.borrow', { x: money(step) })}</button><button class="btn sm grow" disabled={game.s.loan <= 0 || game.s.cash <= 0} onclick={() => game.do('loan', -Math.min(step, game.s.loan))}>{t('fin.repay', { x: money(Math.min(step, game.s.loan)) })}</button></div>
  </div>
{/if}

<style>
  .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 16px 0; } .stats b { display: block; font: 600 1.8rem/1.1 var(--head); } .stats span { color: var(--soft); font-size: 0.87rem; }
</style>
