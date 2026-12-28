<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { num, signed, t } from '../core/i18n.svelte.ts';
  import { MODES, type Line, type Mode } from '../core/types';
  import { MODE_COLOR } from '../core/config';
  import Icon from './Icon.svelte';
  import Badge from './Badge.svelte';
  import Spark from './Spark.svelte';

  let picking = $state(false);
  let filter = $state<Mode | null>(null);
  let sort = $state<'byName' | 'byProfit' | 'byPax'>('byName');
  const last = (l: Line) => l.hist[l.hist.length - 1];
  const value = (l: Line) => (sort === 'byPax' ? last(l)?.pax ?? 0 : (last(l)?.rev ?? 0) - (last(l)?.cost ?? 0));
  const show = $derived(game.s.lines.filter((l) => !filter || l.mode === filter).sort((a, b) => (sort === 'byName' ? 0 : value(b) - value(a))));
  const used = $derived(MODES.filter((m) => game.s.lines.some((l) => l.mode === m)));
</script>

<h2>{t('nav.lines')}</h2>
<div class="stack top">
  {#if game.s.lines.length && !picking}<button class="btn go" onclick={() => (picking = true)}><Icon name="plus" size={18} />{t('lines.new')}</button>{/if}
  {#if !game.s.lines.length}<p class="soft">{t('lines.empty')}</p>{/if}
  {#if picking || !game.s.lines.length}
    <div class="modes">
      {#each ['bus', 'tram', 'train', 'coach', 'plane'] as const as m}<button onclick={() => game.newLine(m)} style:color={MODE_COLOR[m]}><Icon name={m} size={28} /><span>{t(`mode.${m}`)}</span></button>{/each}
    </div>
  {/if}
  {#if used.length > 1}
    <div class="seg">{#each used as m}<button class:on={filter === m} onclick={() => (filter = filter === m ? null : m)} aria-label={t(`mode.${m}`)}><Icon name={m} size={18} /></button>{/each}</div>
  {/if}
  {#if game.s.lines.length > 3}
    <div class="seg" role="group" aria-label={t('lines.sort')}>{#each ['byName', 'byProfit', 'byPax'] as const as k}<button class:on={sort === k} onclick={() => (sort = k)}>{t(`lines.${k}`)}</button>{/each}</div>
  {/if}
  {#each show as l (l.id)}
    {@const v = game.lineById.get(l.id)}
    {@const h = l.hist[l.hist.length - 1]}
    <button class="item" onclick={() => game.showLine(l.id)}>
      <Badge name={l.name || '?'} color={l.color} />
      <span class="grow">
        <span class="cut block">{game.name(l.stops[0])} – {game.name(l.stops[l.stops.length - 1])}</span>
        <span class="small" class:bad={(v && !v.ok) || (v && v.have < v.need)} class:soft={v?.ok && v.have >= v.need}>
          {#if l.paused}{t('line.paused')}{:else if v && !v.ok}{t(`err.${v.err}`, v.errArgs)}{:else if v && v.have < v.need}{t('line.needs', { have: v.have, need: v.need })}{:else}{t('lines.pax', { n: num(h ? Math.round(h.pax) : 0) })}{/if}
        </span>
      </span>
      <Spark data={l.hist.slice(-14).map((x) => x.pax)} />
      {#if h}<span class="n small money" class:good={h.rev > h.cost} class:bad={h.rev < h.cost}>{signed(h.rev - h.cost)}</span>{/if}
    </button>
  {/each}
</div>

<style>
  .top { margin-top: 16px; }
  .block { display: block; } .money { min-width: 3.6em; text-align: right; }
  .modes { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
  .modes button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 13px 2px 10px; border-radius: 10px; background: var(--raise); }
  .modes button:hover { background: var(--raise2); }
  .modes span { color: var(--text); font-size: 0.87rem; }
</style>
