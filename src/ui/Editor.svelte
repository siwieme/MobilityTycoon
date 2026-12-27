<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { country, days, money, num, pct, signed, t } from '../core/i18n.svelte.ts';
  import { leaseDay } from '../sim/economy';
  import type { Suggestion } from '../sim/actions';
  import type { GameMap } from '../map/map';
  import type { Plan } from '../core/types';
  import { LINE_COLORS } from '../core/config';
  import Badge from './Badge.svelte';
  import Icon from './Icon.svelte';
  import Timetable from './Timetable.svelte';
  import Vehicle from './Vehicle.svelte';

  let { map }: { map: GameMap | null } = $props();
  const d = $derived(game.draft!);
  const f = $derived(game.forecast);
  const q = $derived(game.quote);
  const ty = $derived(d.type ? game.types.get(d.type) : null);
  let list = $state.raw<Suggestion[] | null>(null);
  let colors = $state(false);
  const street = $derived(d.mode === 'bus' || d.mode === 'tram' || d.mode === 'coach');
  const vehCost = $derived(q?.items.filter((i) => i.key === 'vehicles' || i.key === 'deposit').reduce((a, i) => a + i.cost, 0) ?? 0);
  const ready = $derived(!!f?.ok && !!q && !q.problems.length && !game.busy);
  const later = (k: () => void) => {
    k();
    void game.refreshDraft();
  };
  async function compare() {
    list = list ? null : await game.call('recommend', d);
  }
  let timer = 0;
  function count(n: number) {
    game.autoCount = false;
    d.count = Math.max(d.id ? 0 : 1, Math.min(99, n));
    clearTimeout(timer);
    timer = window.setTimeout(() => void game.refreshDraft(), 200);
  }
</script>

<h2>{t(d.id ? 'editor.change' : 'editor.new')}</h2>
<div class="stack top">
  <div class="row"><button aria-label={t('menu.color')} onclick={() => (colors = !colors)}><Badge name={d.name || '?'} color={d.color} /></button><input type="text" aria-label={t('editor.name')} bind:value={d.name} maxlength="8" /></div>
  {#if colors}<div class="row wrap">{#each LINE_COLORS as c}<button class="sw" style:background={c} aria-label={c} onclick={() => { d.color = c; colors = false; }}></button>{/each}</div>{/if}
  <p class="soft">{t(`editor.${d.mode}`)}</p>
  {#if (d.mode === 'bus' || d.mode === 'tram') && !d.id && (d.stops.length < 2 || d.newStops?.length === d.stops.length)}
    <button class="btn" class:go={!d.stops.length} disabled={game.busy > 0} title={t('editor.suggestText')} onclick={() => game.suggestLine(map && map.map.getZoom() > 10 ? map.center() : undefined)}>{game.busy ? '…' : t('editor.suggest')}</button>
  {/if}

  {#if d.stops.length}
    <ol style:--c={d.color}>
      {#each d.stops as id, i (id)}
        {@const st = d.newStops?.find((x) => x.id === id) ?? game.s.stops.find((x) => x.id === id)}
        <li><span class="grow"><span class="cut block">{game.name(id)}</span>{#if st && street}<span class="dim small n">{t('editor.people', { pop: num(st.pop), jobs: num(st.jobs) })}</span>{:else if game.nodes.get(id)}<span class="dim small n">{num(game.nodes.get(id)!.pax)} / {game.nodes.get(id)!.cc}</span>{/if}</span>
          <button class="del" aria-label={t('editor.remove', { name: game.name(id) })} onclick={() => game.removeStop(i)}><Icon name="close" size={16} /></button></li>
      {/each}
    </ol>
  {/if}

  {#if d.mode === 'train' && d.stops.length > 1}<button class="btn sm ghost" onclick={() => game.fillStops()}>{t('editor.between')}</button>{/if}
  {#if f && !f.ok}<p class="note bad">{t(`err.${f.err}`, f.errArgs)}</p>{/if}

  {#if d.stops.length > 1}
    <div class="sec">
      <h3>{t('editor.vehicle')}</h3>
      {#if ty}
        <div class="veh"><Vehicle type={ty} width={320} /><div class="row"><b class="grow">{ty.name}</b><span class="soft small n">{num(ty.cap)} · {ty.vmax} km/h · {money(ty.price)}</span></div></div>
      {/if}
      <div class="row">
        <button class="btn sm grow" onclick={compare}>{t('editor.choose')}</button>
        <div class="count"><button class="btn sm" aria-label="−" onclick={() => count(d.count - 1)}><Icon name="minus" size={16} /></button><b class="n">{d.count}</b><button class="btn sm" aria-label="+" onclick={() => count(d.count + 1)}><Icon name="plus" size={16} /></button></div>
      </div>
      {#if list}
        <div class="stack list">
          {#each list.filter((x) => x.ok) as s, i}
            {@const x = game.types.get(s.type)!}
            <button class="item" class:on={d.type === s.type} onclick={() => { list = null; game.autoCount = !d.id; game.picked = true; later(() => { d.type = s.type; }); }}>
              <span class="grow"><b>{x.name}</b>{#if i === 0 && s.afford}<span class="tag">{t('editor.recommended')}</span>{/if}<br /><span class="small soft">{s.need} × {num(x.cap)}, {money(s.cost)}</span></span>
              <span class="right small n"><span class:good={s.profit > 0} class:bad={s.profit < 0}>{signed(s.profit)}</span><br /><span class:bad={!s.afford} class="soft">{days(s.payback)}</span></span>
            </button>
          {:else}<p class="note bad">{t(`err.${list[0]?.err ?? 'none'}`, { a: game.name(d.stops[0]), b: game.name(d.stops[d.stops.length - 1]) })}</p>{/each}
        </div>
      {/if}
      <div class="seg"><button class:on={!d.lease} onclick={() => later(() => (d.lease = false))}>{t('editor.buy')}</button><button class:on={d.lease} onclick={() => later(() => (d.lease = true))}>{t('editor.lease')}</button></div>
      {#if d.lease && ty}<p class="small soft">{t('editor.leaseText', { x: money(leaseDay(ty)) })}</p>{/if}
    </div>

    <div class="sec">
      <h3>{t('line.timetable')}</h3>
      <Timetable mode={d.mode} plan={d.plan} onchange={(p: Plan) => { game.autoPlan = false; later(() => (d.plan = p)); }} />
      {#if game.autoPlan && !d.id}<p class="small dim">{t('editor.auto')}</p>{/if}
      <label class="field"><span>{t('line.fare')}: <b class="n">{Math.abs(d.fare - 1) < 0.01 ? t('line.fareNormal') : pct(d.fare)}</b></span><input type="range" min="0.6" max="1.8" step="0.05" value={d.fare} onchange={(e) => later(() => (d.fare = Number(e.currentTarget.value)))} /></label>
    </div>

    {#if f?.ok}
      <div class="sec" class:wait={game.busy > 0}>
        <h3>{t('editor.forecast')}</h3>
        <div class="big"><div><b class="n">{num(Math.round(f.pax))}</b><span>{t('editor.pax')}</span></div><div><b class="n" class:good={f.profit > 0} class:bad={f.profit < 0}>{signed(f.profit)}</b><span>{t('line.profit')}</span></div><div><b class="n">{days(f.profit > 0 ? vehCost / f.profit : Infinity)}</b><span>{t('editor.payback')}</span></div></div>
        <div class="kv small soft">
          <span>{t('line.revenue')}</span><span>{money(f.rev)}</span><span>{t('fin.running')}</span><span>{money(-f.running)}</span><span>{t('fin.crew')}</span><span>{money(-f.crew)}</span><span>{t('fin.access')}</span><span>{money(-f.access)}</span><span>{t('fin.upkeep')}</span><span>{money(-f.upkeep)}</span>
          <span>{t('editor.peak')}</span><span class:bad={f.peak > 1.05}>{pct(f.peak)}</span>
          <span>{t('line.vehicles')}</span><span class:bad={f.have < f.need}>{f.have} / {f.need}</span>
          {#if Math.abs(f.others) > 5}<span>{t('editor.others')}</span><span class={f.others > 0 ? 'good' : 'bad'}>{f.others > 0 ? '+' : ''}{num(Math.round(f.others))}</span>{/if}
        </div>
        {#if f.peak > 1.15}<p class="note warn">{t('editor.full')}</p>{/if}
        {#if !d.id}<p class="small dim">{t('editor.ramp')}</p>{/if}
      </div>
    {/if}
    {#if q}
      <div class="sec">
        <h3>{t('editor.cost')}</h3>
        <div class="kv">{#each q.items as i}<span class="soft">{t(`q.${i.key}`, { n: i.n })}</span><span>{money(i.cost)}</span>{/each}<span class="sum">{t('editor.cost')}</span><span class="sum">{money(q.total)}</span></div>
        {#each q.problems as p}<p class="note bad">{t(`err.${p.key}`, { ...p.args, cc: country(String(p.args?.cc ?? 'BE')) })}{#if p.key === 'licence'}<br /><button class="btn sm lic" onclick={async () => { if (await game.do('licence', String(p.args?.cc))) void game.refreshDraft(); }}>{t('build.licences')}: {country(String(p.args?.cc))}</button>{/if}</p>{/each}
      </div>
    {/if}
  {/if}
  <div class="row foot"><button class="btn ghost" onclick={() => game.closeEditor()}>{t('editor.cancel')}</button><button class="btn go grow" disabled={!ready} onclick={() => game.commit()}>{game.busy ? '…' : t(d.id ? 'editor.save' : 'editor.open')}</button></div>
</div>

<style>
  .top { margin-top: 14px; gap: 12px; }
  .sw { width: 28px; height: 28px; border-radius: 50%; }
  .block { display: block; }
  ol { list-style: none; margin: 4px 0 0; padding: 0; max-height: 280px; overflow-y: auto; scrollbar-width: thin; }
  li { position: relative; display: flex; gap: 8px; align-items: center; padding: 4px 0 4px 24px; min-height: 36px; }
  li::before { content: ''; position: absolute; left: 1px; top: 12px; width: 12px; height: 12px; border-radius: 50%; background: var(--panel); border: 3px solid var(--c); z-index: 1; }
  li::after { content: ''; position: absolute; left: 5.5px; top: 20px; bottom: -14px; width: 3px; background: var(--c); }
  li:last-child::after { display: none; }
  .del { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 7px; color: var(--dim); } .del:hover { background: var(--raise); color: var(--text); }
  .veh { display: flex; flex-direction: column; gap: 9px; padding: 14px 12px 10px; border-radius: var(--r); background: var(--raise); }
  .count { display: flex; align-items: center; gap: 6px; } .count b { min-width: 26px; text-align: center; font-size: 1.15rem; }
  .list { gap: 5px; max-height: 340px; overflow-y: auto; } .list .on { box-shadow: inset 0 0 0 2px var(--go); }
  .tag { margin-left: 7px; padding: 0 6px; border-radius: 5px; background: var(--go); color: var(--go-ink); font-size: 0.78rem; font-weight: 600; }
  .big { display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: 10px; }
  .big b { display: block; font: 600 1.55rem/1.1 var(--head); } .big span { font-size: 0.85rem; color: var(--soft); }
  .wait { opacity: 0.55; } .lic { margin-top: 8px; }
  .foot { position: sticky; bottom: -28px; margin: 0 -20px -28px; padding: 12px 20px 16px; background: var(--panel); border-top: 1px solid var(--line); z-index: 2; }
</style>
