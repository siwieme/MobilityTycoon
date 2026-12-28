<script lang="ts">
  import { monthName, pct, t } from '../core/i18n.svelte.ts';
  /** How busy every month is: bars above or below the average, the current month in colour. */
  let { year, now, height = 64 }: { year: number[]; now: number; height?: number } = $props();
  // a line without real seasons should look flat, so the scale covers at least 15% either way
  const up = $derived(Math.max(0.15, ...year.map((v) => v - 1)));
  const down = $derived(Math.max(0.15, ...year.map((v) => 1 - v)));
  let at = $state<number | null>(null);
  const show = $derived(at ?? now);
  const k = $derived(height / (up + down));
  const zero = $derived(down * k);
</script>

<div class="year">
  <p class="small soft">{monthName(show)}: <b class="n">{t(Math.abs(year[show] - 1) < 0.035 ? 'season.same' : year[show] > 1 ? 'season.more' : 'season.less', { p: pct(Math.abs(year[show] - 1)) })}</b></p>
  <div class="bars" style:height="{height}px" role="img" aria-label={year.map((v, i) => `${monthName(i)} ${pct(v)}`).join(', ')} onpointerleave={() => (at = null)}>
    <i class="avg" style:bottom="{zero}px"></i>
    {#each year as v, i}<span role="presentation" onpointerenter={() => (at = i)} onpointerdown={() => (at = i)}><b class:now={i === now} class:low={v < 1} class:dim={at !== null && at !== i} style:height="{Math.max(2, Math.abs(v - 1) * k)}px" style:bottom="{v < 1 ? zero - Math.max(2, (1 - v) * k) : zero}px"></b></span>{/each}
  </div>
  <div class="names small dim" aria-hidden="true">{#each year as _, i}<span class:cur={i === now}>{monthName(i, 'narrow')}</span>{/each}</div>
</div>

<style>
  .year p { min-height: 1.4em; margin-bottom: 6px; } .year p::first-letter { text-transform: uppercase; } .year p b { color: var(--text); }
  .bars { position: relative; display: grid; grid-template-columns: repeat(12, 1fr); touch-action: pan-y; }
  .bars span { position: relative; height: 100%; } .bars b { position: absolute; left: 1.5px; right: 1.5px; border-radius: 3px 3px 0 0; background: #5b6770; } .bars b.now { background: var(--go); } .bars b.low { border-radius: 0 0 3px 3px; } .bars b.dim { opacity: 0.5; }
  .avg { position: absolute; left: 0; right: 0; border-top: 1px solid var(--soft); opacity: 0.5; pointer-events: none; }
  .names { display: grid; grid-template-columns: repeat(12, 1fr); text-align: center; margin-top: 3px; } .cur { color: var(--text); }
</style>
