<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { country, days, money, monthName, num, pct, signed, t } from '../core/i18n.svelte.ts';
  import { leaseDay } from '../sim/economy';
  import type { Suggestion } from '../sim/actions';
  import type { GameMap } from '../map/map';
  import type { Plan } from '../core/types';
  import { LINE_COLORS } from '../core/config';
  import { FAME0 } from '../core/state';
  import Tips from './Tips.svelte';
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
  /** a new line starts with the people who already know it */
  const start = $derived(f ? f.rev * FAME0[game.s.diff.id] - (f.rev - f.profit) : 0);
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

<div class="title"><Badge name={d.name || '?'} color={d.color} /><h2 class="cut">{d.stops.length > 1 ? `${game.name(d.stops[0])} – ${game.name(d.stops[d.stops.length - 1])}` : t(d.id ? 'editor.change' : 'editor.new')}</h2></div>
<div class="stack top">
  {#if d.stops.length < 2 && !game.proposals}<p class="soft">{t(d.stops.length ? 'editor.next' : `editor.${d.mode}`)}</p>{/if}
  {#if (d.mode === 'bus' || d.mode === 'tram') && !d.id && (d.stops.length < 2 || d.newStops?.length === d.stops.length)}
    <button class="btn" class:go={!d.stops.length} disabled={game.busy > 0} title={t('editor.suggestText')} onclick={() => game.suggestLine(map && map.map.getZoom() > 10 ? map.center() : undefined)}>{game.busy ? '…' : t('editor.suggest')}</button>
  {:else if d.mode === 'train' && !d.stops.length && !game.proposals}
    <button class="btn go" disabled={game.busy > 0} title={t('editor.proposeText')} onclick={() => game.proposeTrains()}>{game.busy ? t('editor.searching') : t('editor.propose')}</button>
  {/if}
  {#if game.proposals}
    <p class="soft small">{t(game.proposals.length ? 'editor.proposals' : 'editor.noProposals')}</p>
    {#each game.proposals as p}
      <button class="item" onclick={() => game.takeProposal(p)}>
        <span class="grow"><b>{game.name(p.stops[0])} – {game.name(p.stops[p.stops.length - 1])}</b><br /><span class="small soft">{t('editor.proposal', { n: p.stops.length, x: money(p.cost) })}</span></span>
        <span class="right small n"><span class="good">{signed(p.profit)}</span><br /><span class="soft">{days(p.payback)}</span></span>
      </button>
    {/each}
  {/if}
  {#if d.stops.length === 1 && game.partners.length}
    <p class="small soft">{t('editor.partners', { name: game.name(d.stops[0]) })}</p>
    <div class="row wrap chips">{#each game.partners.slice(0, game.details ? 6 : 4) as p}<button class="btn sm" onclick={() => { void game.addStop(p.id); const at = [d.stops[0], p.id].map((x) => game.pos(x)); game.reveal(at.filter((x) => !!x)); }}>{p.name} <span class="soft n">{num(Math.round(p.pax))}</span></button>{/each}</div>
  {/if}

  {#if d.stops.length > 1}
    {#if f && !f.ok}<p class="note bad">{t(`err.${f.err}`, f.errArgs)}</p>{/if}
    {#if f?.ok}
      <div class="big" class:wait={game.busy > 0}><div><b class="n">{num(Math.round(f.pax))}</b><span>{t('editor.pax')}</span></div><div><b class="n" class:good={f.profit > 0} class:bad={f.profit < 0}>{signed(f.profit)}</b><span>{t('editor.aday')}</span></div><div><b class="n" class:bad={q?.problems.some((x) => x.key === 'money')}>{money(q?.total ?? 0)}</b><span>{t('editor.cost')}</span></div></div>
      {#if f.profit < 0 && !game.busy}<p class="small warn">{t(f.market < 1500 ? 'editor.why.few' : f.pax < f.market * 0.15 ? 'editor.why.share' : 'editor.why.cost', { n: num(Math.round(f.market)), pct: pct(f.pax / Math.max(1, f.market)) })}</p>{/if}
    {/if}
    {#if game.tips?.length}<Tips tips={game.details ? game.tips : game.tips.slice(0, 1)} />{:else if game.tipsBusy}<p class="small dim">{t('tip.busy')}</p>{/if}
    {#if !game.details}{#each q?.problems ?? [] as p}<p class="note bad">{t(`err.${p.key}`, { ...p.args, cc: country(String(p.args?.cc ?? 'BE')) })}</p>{/each}{/if}
  {/if}
  {#if d.stops.length}
    <div class="row">
      <button class="btn sm ghost grow" aria-expanded={game.details} onclick={() => (game.details = !game.details)}><Icon name={game.details ? 'up' : 'down'} size={16} />{t(game.details ? 'editor.less' : 'editor.more')}</button>
      {#if !d.id || d.stops.length > 2}<button class="btn sm ghost" onclick={() => game.removeStop(d.stops.length - 1)}>{t('editor.undo')}</button>{/if}
    </div>
  {/if}

  {#if game.details && d.stops.length}
    <div class="row"><button aria-label={t('menu.color')} onclick={() => (colors = !colors)}><Badge name={d.name || '?'} color={d.color} /></button><input type="text" aria-label={t('editor.name')} bind:value={d.name} maxlength="8" /></div>
    {#if colors}<div class="row wrap">{#each LINE_COLORS as c}<button class="sw" style:background={c} aria-label={c} onclick={() => { d.color = c; colors = false; }}></button>{/each}</div>{/if}
    <ol style:--c={d.color}>
      {#each d.stops as id, i (id)}
        {@const st = d.newStops?.find((x) => x.id === id) ?? game.s.stops.find((x) => x.id === id)}
        <li><span class="grow"><span class="cut block">{game.name(id)}</span>{#if st && street}<span class="dim small n">{t('editor.people', { pop: num(st.pop), jobs: num(st.jobs) })}</span>{:else if game.nodes.get(id)}<span class="dim small n">{num(game.nodes.get(id)!.pax)} / {game.nodes.get(id)!.cc}</span>{/if}</span>
          <button class="del" aria-label={t('editor.remove', { name: game.name(id) })} onclick={() => game.removeStop(i)}><Icon name="close" size={16} /></button></li>
      {/each}
    </ol>
    {#if d.mode === 'train' && d.stops.length > 1}<button class="btn sm ghost" onclick={() => game.fillStops()}>{t('editor.between')}</button>{/if}
  {/if}

  {#if game.details && d.stops.length > 1}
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
        <div class="kv small"><span>{t('editor.payback')}</span><b>{days(f.profit > 0 ? (q?.total ?? vehCost) / f.profit : Infinity)}</b><span class="soft">{t('editor.market')}</span><span>{num(Math.round(f.market))}</span>{#if !d.id}<span class="soft">{t('editor.firstDays')}</span><span class={start > 0 ? 'good' : 'bad'}>{signed(start)}</span>{/if}</div>
        <div class="kv small soft">
          <span>{t('line.revenue')}</span><span>{money(f.rev)}</span>{#if f.support > 0.5}<span class="in">{t('editor.support')}</span><span>{money(f.support)}</span>{/if}<span>{t('fin.running')}</span><span>{money(-f.running)}</span><span>{t('fin.crew')}</span><span>{money(-f.crew)}</span><span>{t('fin.access')}</span><span>{money(-f.access)}</span><span>{t('fin.upkeep')}</span><span>{money(-f.upkeep)}</span>
          <span>{t('editor.peak')}</span><span class:bad={f.peak > 1.05}>{pct(f.peak)}</span>
          <span>{t('line.vehicles')}</span><span class:bad={f.have < f.need}>{f.have} / {f.need}</span>
          {#if Math.abs(f.others) > 5}<span>{t('editor.others')}</span><span class={f.others > 0 ? 'good' : 'bad'}>{f.others > 0 ? '+' : ''}{num(Math.round(f.others))}</span>{/if}
        </div>
        {#if f.peak > 1.15}<p class="note warn">{t('editor.full')}</p>{/if}
        {#if f && Math.abs(f.now - 1) > 0.1}<p class="small dim">{t(f.now > 1 ? 'editor.busy' : 'editor.quiet', { p: pct(Math.abs(f.now - 1)), month: monthName(f.year.indexOf(Math.max(...f.year))) })}</p>{/if}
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
  {#if d.stops.length > 1}<div class="row foot"><button class="btn ghost" onclick={() => game.closeEditor()}>{t('editor.cancel')}</button><button class="btn go grow" disabled={!ready} onclick={() => game.commit()}>{game.busy ? '…' : t(d.id ? 'editor.save' : 'editor.open')}</button></div>{:else}<div class="pad"></div>{/if}
</div>

<style>
  .top { margin-top: 10px; gap: 10px; } .title { display: flex; align-items: center; gap: 9px; min-height: 30px; } .title h2 { font-size: 1.35rem; } .warn { color: var(--warn); } .chips { gap: 6px; } .in { padding-left: 10px; }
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
  .big b { display: block; font: 600 1.45rem/1.1 var(--head); } .big span { font-size: 0.85rem; color: var(--soft); }
  .pad { height: 6px; }
  .wait { opacity: 0.55; } .lic { margin-top: 8px; }
  .foot { position: sticky; bottom: 0; margin: 0 -16px; padding: 11px 16px 14px; background: var(--panel); border-top: 1px solid var(--line); z-index: 2; }
</style>
