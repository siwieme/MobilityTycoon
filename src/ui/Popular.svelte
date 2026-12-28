<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { money, num, pct, shortDate, signed, t } from '../core/i18n.svelte.ts';
  import type { DealKind } from '../core/types';
  import Trend from './Trend.svelte';
  /** How well known and loved a line is, and what the player can do about it. */
  let { id }: { id: string } = $props();
  type Info = NonNullable<Awaited<ReturnType<typeof game.call<'popularity'>>>>;
  const l = $derived(game.line(id)!);
  const day = $derived(Math.floor(game.min / 1440));
  let p = $state.raw<Info | null>(null);
  let busy = $state(false);
  $effect(() => {
    void [day, l?.ad?.start, l?.deals?.join(), l?.free?.start, l?.fare, game.net.version];
    void game.call('popularity', id).then((x) => (p = x), () => {});
  });
  const hist = $derived(l.hist.map((h, i) => ({ day: day - l.hist.length + i, ...h })).filter((h) => h.known !== undefined));
  const why = $derived.by(() => {
    if (!p) return '';
    const m = p.mood;
    const worst = (['late', 'full', 'price', 'comfort'] as const).toSorted((a, b) => m[b] - m[a])[0];
    return m[worst] > 0.055 ? worst : 'good';
  });
  const goal = $derived(p?.mood.goal ?? l.regulars);
  const running = $derived(l.ad && !l.ad.done ? l.ad : null);
  async function act(f: () => Promise<boolean>) {
    if (busy) return;
    busy = true;
    await f();
    busy = false;
  }
  const deal = (k: DealKind) => !!l.deals?.includes(k);
</script>

<div class="sec">
  <h3>{t('pop.title')}</h3>
  {#if hist.length > 1}
    <Trend days={hist.map((h) => h.day)} series={[{ name: t('pop.known'), color: '#b88700', data: hist.map((h) => h.known ?? 0) }, { name: t('pop.regs'), color: '#4d97ea', data: hist.map((h) => h.regs ?? 0) }]} />
  {:else}
    <div class="kv"><span class="soft">{t('pop.known')}</span><span>{pct(l.fame)}</span><span class="soft">{t('pop.regs')}</span><span>{pct(l.regulars)}</span></div>
  {/if}
  {#if p}
    <p class="small"><b class:good={goal > l.regulars + 0.02} class:bad={goal < l.regulars - 0.02}>{t(goal > l.regulars + 0.02 ? 'pop.up' : goal < l.regulars - 0.02 ? 'pop.down' : 'pop.level', { x: pct(goal) })}</b><span class="soft">{'. '}{t(`pop.why.${why}`)}{#if l.regulars >= 0.02}{' '}{t('pop.regsText', { x: `+${pct(l.regulars * 0.5)}` })}{/if}</span></p>
  {/if}

  <h4>{t('ad.title')}</h4>
  {#if running}
    <div class="item col on"><b>{t(game.min < running.end ? 'ad.on' : 'ad.fades', { name: t(`ad.${running.kind}`), date: shortDate(running.end - 1) })}</b><span class="small soft">{t('ad.sofar', { n: num(Math.round(running.pax)), x: money(running.income), paid: money(running.paid) })}</span></div>
  {/if}
  {#if p && !(running && game.min < running.end)}
    {#if p.full}<p class="note warn">{t('ad.full')}</p>{:else if p.fresh < 0.95}<p class="note">{t('ad.tired')}</p>{/if}
    {#each p.ads as a (a.kind)}
      <button class="item ad" disabled={busy || l.paused} onclick={() => act(() => game.do('advertise', id, a.kind))}>
        <span class="grow"><b>{t(`ad.${a.kind}`)}</b><br /><span class="small" class:soft={a.income >= a.cost} class:poor={a.income < a.cost}>{t('ad.days', { n: a.days })}: {t('ad.brings', { n: num(Math.round(a.pax)), x: signed(a.income) })}{#if a.income < a.cost}. {t('ad.poor')}{/if}</span></span>
        <span class="n cost">{money(a.cost)}</span>
      </button>
    {/each}
    <p class="small dim">{t('ad.text')}</p>
  {/if}

  <h4>{t('deal.title')}</h4>
  {#each ['pass', 'day'] as const as k}
    <label class="deal"><input type="checkbox" checked={deal(k)} disabled={busy} onchange={(e) => { const on = e.currentTarget.checked; void act(() => game.do('deal', id, k, on)); }} /><span><b>{t(`deal.${k}`)}</b><br /><span class="small soft">{t(`deal.${k}Text`)}</span></span></label>
  {/each}
  {#if l.mode !== 'plane' && p}
    <div class="item col"><b>{t('deal.free')}</b>
      {#if l.free && game.min < l.free.end}<span class="small good">{game.min < l.free.start ? t('deal.freeOn', { date: shortDate(l.free.start) }) : t('deal.freeNow')}</span>
      {:else}
        <span class="small soft">{t('deal.freeText', { x: money(p.freeCost) })}</span>
        {#if p.freeFrom > game.min}<span class="small dim">{t('deal.freeLater', { date: shortDate(p.freeFrom) })}</span>{:else}<button class="btn sm" disabled={busy} onclick={() => act(() => game.do('freeWeekend', id))}>{t('deal.freeGo', { date: shortDate(p.weekend) })}</button>{/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  h4 { font-size: 1.05rem; margin-top: 6px; } .col { flex-direction: column; align-items: flex-start; gap: 6px; } .on { box-shadow: inset 3px 0 0 var(--go); }
  .ad { line-height: 1.35; } .cost { color: var(--go); font-weight: 600; white-space: nowrap; } .poor { color: var(--warn); }
  .deal { display: flex; gap: 11px; align-items: flex-start; line-height: 1.35; } .deal input { margin-top: 2px; }
</style>
