<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { clock, country, date, money, num, short, signed, t } from '../core/i18n.svelte.ts';
  import { SPEEDS } from '../core/config';
  import type { LngLat } from '../core/types';
  import { dayResult } from '../core/result';
  import Icon from './Icon.svelte';

  let q = $state('');
  let open = $state(false);
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  type Hit = { kind: string; name: string; sub: string; at: LngLat; id?: string };
  const hits = $derived.by((): Hit[] => {
    const k = norm(q.trim());
    if (k.length < 2) return [];
    const f = (n: string) => norm(n).startsWith(k);
    return [
      ...game.data.airports.filter((a) => f(a.city) || f(a.name) || a.id.toLowerCase() === k).slice(0, 3).map((a) => ({ kind: 'plane', name: a.name, sub: a.id, at: [a.lon, a.lat] as LngLat, id: a.id })),
      ...game.data.cities.filter((c) => f(c[0])).slice(0, 4).map((c) => ({ kind: 'home', name: c[0], sub: `${country(c[1])}, ${short(c[4])}`, at: [c[3], c[2]] as LngLat })),
      ...game.data.rail.nodes.filter((n) => f(n.name) || (n.alt && f(n.alt))).slice(0, 4).map((n) => ({ kind: 'train', name: n.name, sub: country(n.cc), at: [n.lon, n.lat] as LngLat, id: n.id })),
    ];
  });
  function pick(h: Hit) {
    game.flyTo(h.at, h.id ? 12 : 12.6);
    if (h.id && !game.draft && !game.picking) game.showPlace(h.id);
    q = '';
    open = false;
  }
  const yest = $derived(game.s.ledger[game.s.ledger.length - 1]);
</script>

<header>
  <button class="money" class:on={game.panel === 'day'} aria-label={t('day.open')} title={t('day.open')} onclick={() => game.open('day')}>
    <b class="n" class:bad={game.s.cash < 0 && !game.s.rich}>{game.s.rich ? t('hud.unlimited') : money(game.s.cash)}</b>
    {#if yest}<span class="n day" class:good={dayResult(yest) > 0} class:bad={dayResult(yest) < 0}>{signed(dayResult(yest))}</span>{/if}
    <span class="pax" title={t('hud.pax')}><Icon name="people" size={16} /><span class="n">{num(Math.round(yest?.pax ?? game.s.today.pax))}</span></span>
    <span title={t('hud.rep')}><Icon name="star" size={16} /><span class="n">{num(game.s.rep, 0)}</span></span>
  </button>
  <div class="time">
    <div class="now"><b class="n">{clock(game.min)}</b><span>{date(game.min)}</span></div>
    <div class="speeds">
      <button class:on={game.speed === 0} aria-label={t('hud.pause')} title={t('hud.pause')} onclick={() => game.setSpeed(0)}><Icon name="pause" size={18} /></button>
      {#each SPEEDS as s, i}
        <button class="n" class:on={game.speed === s} class:first={i === 0} title={i === 0 ? t('hud.real') : t('hud.speed', { x: s })} onclick={() => game.setSpeed(s)}>{i === 0 ? '1:1' : i === 1 ? '▸' : `×${s}`}</button>
      {/each}
    </div>
  </div>
</header>

<div class="tools">
  <div class="search" class:open>
    <button aria-label={t('map.search')} title={t('map.search')} onclick={() => (open = !open)}><Icon name="search" /></button>
    {#if open}
      <!-- svelte-ignore a11y_autofocus -->
      <input type="search" placeholder={t('map.search')} bind:value={q} autofocus onkeydown={(e) => { if (e.key === 'Enter' && hits[0]) pick(hits[0]); if (e.key === 'Escape') open = false; }} />
    {/if}
    {#if open && hits.length}<div class="hits">{#each hits as h}<button onclick={() => pick(h)}><Icon name={h.kind} size={18} /><span class="grow cut">{h.name}</span><span class="soft small">{h.sub}</span></button>{/each}</div>{/if}
  </div>
  <button class="tool" class:on={game.networkOn} title={t('map.rail')} aria-label={t('map.rail')} onclick={() => (game.networkOn = !game.networkOn)}><Icon name="rail" /></button>
  <button class="tool" class:on={game.heat} title={t('map.heat')} aria-label={t('map.heat')} onclick={() => (game.heat = !game.heat)}><Icon name="heat" /></button>
  <button class="tool" title={t('map.home')} aria-label={t('map.home')} onclick={() => game.flyTo([game.s.company.lon, game.s.company.lat], 12.5)}><Icon name="home" /></button>
</div>

<style>
  header { position: fixed; top: 12px; right: 12px; z-index: 2; display: flex; gap: 8px; align-items: stretch; }
  .money, .time { display: flex; align-items: center; gap: 14px; padding: 7px 14px; border-radius: 12px; background: #0b1118eb; box-shadow: 0 0 0 1px var(--line); }
  .money:hover, .money.on { background: var(--raise); } .money.on { box-shadow: 0 0 0 1px var(--go); }
  .money b { font: 600 1.45rem/1 var(--head); } .money .day { color: inherit; } .money .day.good { color: var(--good); } .money .day.bad { color: var(--bad); }
  .money span { display: flex; align-items: center; gap: 5px; color: var(--soft); }
  .now { display: flex; flex-direction: column; line-height: 1.1; min-width: 104px; }
  .now b { font: 600 1.45rem/1 var(--head); color: var(--go); }
  .now span { font-size: 0.8rem; color: var(--soft); white-space: nowrap; }
  .speeds { display: flex; gap: 2px; }
  .speeds button { display: grid; place-items: center; min-width: 38px; height: 36px; padding: 0 6px; border-radius: 7px; color: var(--soft); font-weight: 600; }
  .speeds button:hover { background: var(--raise); color: var(--text); }
  .speeds button.on { background: var(--go); color: var(--go-ink); }
  .tools { position: fixed; top: 76px; right: 12px; z-index: 2; display: flex; flex-direction: column; gap: 7px; align-items: flex-end; }
  .tool, .search > button { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 10px; background: #0b1118eb; box-shadow: 0 0 0 1px var(--line); color: var(--soft); }
  .tool:hover, .search > button:hover { color: var(--text); }
  .tool.on { color: var(--go); }
  .search { position: relative; display: flex; gap: 6px; flex-direction: row-reverse; }
  .search input { width: 270px; background: #0b1118; }
  .hits { position: absolute; top: 48px; right: 0; width: 318px; max-width: calc(100vw - 24px); display: grid; border-radius: 10px; overflow: hidden; background: var(--panel); box-shadow: 0 10px 34px #000a, 0 0 0 1px var(--line); }
  .hits button { display: flex; gap: 10px; align-items: center; padding: 9px 12px; }
  .hits button:hover { background: var(--raise); }
  @media (max-width: 1240px) { .money, .time { padding: 7px 10px; gap: 9px; } .speeds { gap: 0; } .speeds button { min-width: 32px; padding: 0 4px; } .now { min-width: 98px; } }
  @media (max-width: 820px) {
    header { left: 8px; right: 8px; top: calc(8px + env(safe-area-inset-top)); justify-content: space-between; gap: 6px; }
    .money, .time { padding: 6px 9px; gap: 9px; }
    .money { flex-wrap: wrap; row-gap: 2px; flex: 1; align-content: center; }
    .money b { width: 100%; font-size: 1.25rem; }
    .money span { font-size: 0.85rem; } .money .day + .pax { display: none; }
    .now { min-width: 0; } .now b { font-size: 1.25rem; } .now span { font-size: 0.72rem; }
    .speeds button { min-width: 30px; padding: 0 3px; font-size: 0.86rem; }
    .speeds .first { display: none; }
    .tools { right: 8px; top: calc(74px + env(safe-area-inset-top)); }
  }
</style>
