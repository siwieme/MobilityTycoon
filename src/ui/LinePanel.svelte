<script lang="ts">
  import { untrack } from 'svelte';
  import { game } from '../core/game.svelte.ts';
  import { dur, money, monthName, num, pct, signed, t } from '../core/i18n.svelte.ts';
  import type { Expect } from '../core/protocol';
  import type { Plan, Response } from '../core/types';
  import type { Tip } from '../sim/advice';
  import Tips from './Tips.svelte';
  import Badge from './Badge.svelte';
  import Icon from './Icon.svelte';
  import Bars from './Bars.svelte';
  import Popular from './Popular.svelte';
  import Year from './Year.svelte';
  import { gameDate } from '../core/state';
  import Timetable from './Timetable.svelte';
  import Vehicle from './Vehicle.svelte';

  const l = $derived(game.line(game.lineId)!);
  const v = $derived(game.lineById.get(game.lineId ?? ''));
  const mine = $derived(game.s.vehicles.filter((x) => x.line === game.lineId));
  const h = $derived(l?.hist[l.hist.length - 1]);
  const groups = $derived(Object.entries(Object.groupBy(mine, (x) => x.type)));
  let exp = $state.raw<Expect | null>(null);
  let sure = $state(false);
  let tips = $state.raw<Tip[] | null>(null);
  let asking = $state(false);
  const recent = $derived((l?.hist ?? []).slice(-7).reduce((a, x) => a + x.rev - x.cost, 0));
  const leftBehind = $derived((h?.left ?? 0) / Math.max(1, (h?.pax ?? 0) + (h?.left ?? 0)));
  async function ask() {
    if (!game.lineId || asking) return;
    asking = true;
    try {
      tips = await game.call('improve', await game.call('draft', game.lineId));
    } catch {
      tips = null;
    } finally {
      asking = false;
    }
  }
  // a line that loses money gets advice without asking
  $effect(() => {
    if (h && untrack(() => recent < 0 && !tips)) void untrack(ask);
  });
  let adding = $state(false);
  const day = $derived(Math.floor(game.min / 1440));
  const month = $derived(gameDate(game.min).getUTCMonth());
  let season = $state.raw<Awaited<ReturnType<typeof game.call<'season'>>>>(null);
  $effect(() => {
    void [day, game.net.version, l?.plan, l?.fare];
    if (game.lineId) void game.call('season', game.lineId).then((x) => (season = x), () => {});
  });
  let graph = $state<'result' | 'pax'>('result');

  $effect(() => {
    void [game.net.version, l?.plan, l?.fare];
    if (game.lineId) void game.call('expect', game.lineId).then((x) => (exp = x), () => {});
  });
  const addable = $derived(l ? game.data.vehicles.filter((x) => x.kind === l.mode) : []);
  const busy = $derived(v?.legs.some((x) => x.busy > 1.08));
  const STAND: Record<string, Response[]> = { train: ['wait', 'detour', 'bus', 'turn', 'reduce', 'cancel'], tram: ['wait', 'bus', 'turn', 'reduce', 'cancel'], bus: ['wait', 'detour', 'turn', 'reduce', 'cancel'], coach: ['wait', 'detour', 'reduce', 'cancel'], plane: ['wait', 'deice', 'divert', 'reduce', 'cancel'] };
  async function add(type: string) {
    if (await game.do('buy', type, 1, false, l.id)) adding = false;
  }
</script>

{#if l}
  <div class="row head"><Badge name={l.name || '?'} color={l.color} /><h2 class="grow">{game.name(l.stops[0])} – {game.name(l.stops[l.stops.length - 1])}</h2></div>
  <div class="stack top">
    {#if v && !v.ok}<p class="note bad">{t(`err.${v.err}`, v.errArgs)}</p>{/if}
    {#if v?.ok && v.have < v.need}<p class="note warn">{t('line.needs', { have: v.have, need: v.need })}</p>{/if}
    {#if busy}<p class="note warn">{t('line.busy')}</p>{/if}
    <div class="stats">
      <div><b class="n">{num(Math.round(h?.pax ?? 0))}</b><span>{t('editor.pax')}, {t('line.yesterday').toLowerCase()}</span></div>
      <div><b class="n" class:good={h && h.rev > h.cost} class:bad={h && h.rev < h.cost}>{h ? signed(h.rev - h.cost) : '–'}</b><span>{t('line.profit')}</span></div>
      <div><b class="n">{pct(l.punct)}</b><span>{t('line.punct')}</span></div>
      <div><b class="n">{pct(l.fame)}</b><span>{t('line.fame')}</span></div>
    </div>
    {#if l.hist.length > 1}
      <div>
        <div class="seg graph">{#each ['result', 'pax'] as const as k}<button class:on={graph === k} onclick={() => (graph = k)}>{t(`trend.${k}`)}</button>{/each}</div>
        <Bars count={graph === 'pax'} data={l.hist.slice(-40).map((x, i, a) => ({ day: Math.floor(game.min / 1440) - a.length + i, v: graph === 'pax' ? x.pax : x.rev - x.cost }))} />
      </div>
    {/if}
    <div class="stack">
      {#if exp && exp.profit > 0 && h && h.rev < h.cost && l.fame < 0.9}<p class="note">{t('tip.wait', { pct: pct(l.fame), x: signed(exp.profit) })}</p>{/if}
      {#if leftBehind > 0.08}<p class="note warn">{t('tip.full', { n: num(Math.round(h?.left ?? 0)) })}</p>{/if}
      {#if tips?.length}<Tips {tips} line={l.id} />
      {:else if tips}<p class="note">{t(recent < 0 ? 'tip.none.bad' : 'tip.none')}</p>
      {:else}<button class="btn sm" disabled={asking} onclick={ask}><Icon name="idea" size={18} color="var(--go)" />{t(asking ? 'tip.busy' : 'tip.ask')}</button>{/if}
    </div>
    <div class="row wrap">
      <button class="btn sm" onclick={() => game.editLine(l.id)}>{t('line.edit')}</button>
      <button class="btn sm" onclick={() => game.do('setLine', l.id, { paused: !l.paused })}>{t(l.paused ? 'line.resume' : 'line.pause')}</button>
      <button class="btn sm" class:bad={sure} onclick={async () => { if (!sure) { sure = true; return; } game.panel = 'lines'; await game.do('closeLine', l.id); }}>{t(sure ? 'line.closeSure' : 'line.close')}</button>
    </div>

    <Popular id={l.id} />

    {#if season}
      {@const best = season.year.indexOf(Math.max(...season.year))}
      <div class="sec">
        <h3>{t('season.tab')}</h3>
        <Year year={season.year} now={month} />
        <p class="small soft">{t('season.today', { p: pct(season.now) })}</p>
        {#if season.peak > 1.05}<p class="note warn">{t('season.crowded', { month: monthName(best) })}</p>{/if}
      </div>
    {/if}

    <div class="sec">
      <h3>{t('line.vehicles')}</h3>
      {#if v}<p class="soft small">{t('line.enough', { have: v.have, need: v.need })}</p>{/if}
      {#each groups as [type, list]}
        {@const ty = game.types.get(type)}
        {#if ty && list}
          <div class="item col">
            <div class="row full"><span class="grow">{list.length} × {ty.name}</span><button class="btn sm" aria-label="−" onclick={() => game.do('assign', [list[list.length - 1].id], null)}><Icon name="minus" size={16} /></button><button class="btn sm" aria-label="+" title={money(ty.price)} onclick={() => add(ty.id)}><Icon name="plus" size={16} /></button></div>
            <Vehicle type={ty} width={296} />
            <div class="row wrap chips">{#each list as x}<button class="chip" onclick={() => game.showVehicle(x.id)}>{x.name.replace(ty.name, '').trim() || x.name}</button>{/each}</div>
          </div>
        {/if}
      {/each}
      {#if adding}
        {#each addable as ty}<button class="item" onclick={() => add(ty.id)}><span class="grow">{ty.name}<br /><span class="small soft">{num(ty.cap)} · {ty.vmax} km/h</span></span><span class="n">{money(ty.price)}</span></button>{/each}
      {:else}<button class="btn sm ghost" onclick={() => (adding = true)}>{t('line.add')}</button>{/if}
    </div>

    <div class="sec">
      <h3>{t('line.timetable')}</h3>
      <Timetable mode={l.mode} plan={l.plan} onchange={(p: Plan) => game.do('setPlan', l.id, p)} />
      <label class="field"><span>{t('line.fare')}: <b class="n">{Math.abs(l.fare - 1) < 0.01 ? t('line.fareNormal') : pct(l.fare)}</b></span><input type="range" min="0.6" max="1.8" step="0.05" value={l.fare} onchange={(e) => game.do('setLine', l.id, { fare: Number(e.currentTarget.value) })} /></label>
      {#if exp}
        <div class="kv small">
          <span>{t('line.expected')}</span><b class:good={exp.profit > 0} class:bad={exp.profit < 0}>{signed(exp.profit)}</b>
          <span class="soft">{t('editor.pax')}</span><span>{num(Math.round(exp.pax))}</span>
          <span class="soft">{t('editor.peak')}</span><span class:bad={exp.peak > 1.05}>{pct(exp.peak)}</span>
          <span class="soft">{t('line.left')}</span><span>{num(Math.round(exp.left))}</span>
        </div>
      {/if}
      {#if l.fame < 0.95}<p class="small dim">{t('line.new')}</p>{/if}
    </div>

    <div class="sec">
      <h3>{t('line.standing')}</h3>
      <p class="small soft">{t('line.standingText')}</p>
      <select value={l.standing} onchange={(e) => game.do('setLine', l.id, { standing: e.currentTarget.value as Response })}>{#each STAND[l.mode] as r}<option value={r}>{t(`res.${r}`)}</option>{/each}</select>
    </div>

    <div class="sec">
      <h3>{t('line.stops')}</h3>
      <ol style:--c={l.color}>
        {#each l.stops as id, i}<li><button onclick={() => { game.showPlace(id); const p = game.pos(id); if (p) game.flyTo(p); }}>{game.name(id)}</button>{#if v?.legs[i]}<span class="dim small n">{num(v.legs[i].km, v.legs[i].km < 10 ? 1 : 0)} km, {dur(v.legs[i].min)}</span>{/if}</li>{/each}
      </ol>
    </div>
  </div>
{/if}

<style>
  .head { align-items: flex-start; } .head h2 { font-size: 1.4rem; }
  .top { margin-top: 14px; gap: 14px; }
  .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; }
  .stats b { display: block; font: 600 1.6rem/1.1 var(--head); }
  .stats span { color: var(--soft); font-size: 0.87rem; }
  .graph { margin-bottom: 10px; }
  .col { flex-direction: column; align-items: flex-start; } .full { width: 100%; }
  .chips { gap: 5px; } .chip { padding: 2px 9px; border-radius: 6px; background: var(--ink); color: var(--soft); font-size: 0.87rem; } .chip:hover { color: var(--text); }
  ol { list-style: none; margin: 0; padding: 0; }
  li { position: relative; padding: 0 0 13px 22px; display: flex; justify-content: space-between; gap: 10px; }
  li::before { content: ''; position: absolute; left: 1px; top: 4px; width: 12px; height: 12px; border-radius: 50%; background: var(--panel); border: 3px solid var(--c); z-index: 1; }
  li::after { content: ''; position: absolute; left: 5.5px; top: 12px; bottom: -6px; width: 3px; background: var(--c); }
  li:last-child::after { display: none; }
  li button:hover { text-decoration: underline; }
</style>
