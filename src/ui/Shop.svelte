<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { country, money, num, pct, t } from '../core/i18n.svelte.ts';
  import { leaseDay, leaseDeposit } from '../sim/economy';
  import { MODES } from '../core/types';
  import Icon from './Icon.svelte';
  import Photo from './Photo.svelte';
  import Vehicle from './Vehicle.svelte';

  let cc = $state('');
  let sel = $state<string | null>(null);
  let n = $state(1);
  const all = $derived(game.data.vehicles.filter((v) => v.kind === game.shopMode));
  const ccs = $derived([...new Set(all.map((v) => v.cc).filter(Boolean))]);
  const list = $derived(all.filter((v) => !cc || v.cc === cc).sort((a, b) => a.price - b.price));
  async function get(id: string, lease: boolean) {
    if (await game.do('buy', id, n, lease)) game.toast(t('shop.bought'), 'good');
  }
</script>

<h2>{t('nav.shop')}</h2>
<div class="bar2">
  <div class="seg">{#each MODES as m}<button class:on={game.shopMode === m} onclick={() => { game.shopMode = m; cc = ''; sel = null; }}><span class="ic"><Icon name={m} size={18} /></span>{t(`mode.${m}`)}</button>{/each}</div>
  {#if ccs.length > 1}<select bind:value={cc} aria-label={t('shop.all')}><option value="">{t('shop.all')}</option>{#each ccs as c}<option value={c}>{country(c)}</option>{/each}</select>{/if}
</div>
<div class="grid">
  {#each list as v (v.id)}
    <article class:on={sel === v.id}>
      <button class="face" onclick={() => { sel = sel === v.id ? null : v.id; n = 1; }}><Photo type={v} /><div class="body"><div class="row"><h3 class="grow">{v.name}</h3><b class="n">{money(v.price)}</b></div><p class="small soft">{v.op}{v.op ? ', ' : ''}{t('shop.since', { x: v.year })}</p>{#if v.imgs && v.photo}<div class="strip"><Vehicle type={v} width={270} /></div>{/if}</div></button>
      <div class="body specs">
        <div class="kv small"><span class="soft">{t('shop.places')}</span><span>{num(v.cap)}</span><span class="soft">{t('shop.speed')}</span><span>{v.vmax} km/h</span><span class="soft">{t('shop.power')}</span><span>{t(`power.${v.power}`)}{v.volts.length ? `, ${v.volts.map((x) => num(x, 1)).join(' / ')} kV` : ''}</span>
          {#if v.kind === 'train' && v.gauge !== 1435}<span class="soft"></span><span>{t(v.gauge ? 'shop.wide' : 'shop.any')}</span>{/if}
          {#if v.range}<span class="soft">{t('shop.range')}</span><span>{num(v.range)} km</span><span class="soft">{t('shop.runway')}</span><span>{num(v.runway ?? 0)} m</span>{/if}
          <span class="soft">{t('shop.comfort')}</span><span aria-label="{v.comfort} / 5">{'●'.repeat(v.comfort)}<span class="dim">{'●'.repeat(5 - v.comfort)}</span></span>
          {#if sel === v.id}<span class="soft">{t('shop.reliable')}</span><span>{pct(v.rel)}</span><span class="soft">{t('shop.daily')}</span><span>{money(v.maint)}</span><span class="soft">{t('shop.perkm')}</span><span>{money(v.km)}</span>{/if}
        </div>
        {#if sel === v.id}
          <div class="row count"><button class="btn sm" aria-label="−" onclick={() => (n = Math.max(1, n - 1))}><Icon name="minus" size={16} /></button><b class="n">{n}</b><button class="btn sm" aria-label="+" onclick={() => (n = Math.min(50, n + 1))}><Icon name="plus" size={16} /></button></div>
          <button class="btn go full" onclick={() => get(v.id, false)}>{t('shop.buy', { n, x: money(v.price * n) })}</button>
          <button class="btn full" title={money(leaseDeposit(v) * n)} onclick={() => get(v.id, true)}>{t('shop.lease', { n, x: money(leaseDay(v) * n) })}</button>
        {/if}
      </div>
    </article>
  {/each}
</div>

<style>
  .bar2 { display: flex; gap: 10px; margin: 14px 0 18px; flex-wrap: wrap; } .bar2 .seg { flex: 1 1 420px; } .bar2 .seg button { display: flex; align-items: center; justify-content: center; gap: 7px; } .bar2 select { width: 180px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px; align-items: start; }
  article { border-radius: 12px; overflow: hidden; background: var(--raise); } article.on { box-shadow: 0 0 0 2px var(--go); }
  .face { display: block; width: 100%; } .body { padding: 11px 14px 0; } .specs { padding: 9px 14px 14px; display: flex; flex-direction: column; gap: 10px; }
  .strip { margin-top: 9px; } .count { justify-content: center; gap: 14px; } .count b { font-size: 1.2rem; min-width: 28px; text-align: center; }
  @media (max-width: 820px) { .ic { display: none; } .bar2 .seg { flex-basis: 100%; } .bar2 .seg button { padding: 7px 4px; font-size: 0.9rem; } }
</style>
