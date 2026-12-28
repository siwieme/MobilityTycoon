<script lang="ts">
  import { pct, shortDate } from '../core/i18n.svelte.ts';
  /** Shares from 0 to 100% over time, one line per series, with a readout that follows the pointer. */
  let { days, series, height = 92 }: { days: number[]; series: { name: string; color: string; data: number[] }[]; height?: number } = $props();
  const W = 320;
  const x = (i: number) => (days.length > 1 ? (i / (days.length - 1)) * W : W);
  const y = (v: number) => height - 2 - v * (height - 4);
  let at = $state<number | null>(null);
  const show = $derived(at ?? days.length - 1);
  function move(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    at = Math.max(0, Math.min(days.length - 1, Math.round(((e.clientX - r.left) / r.width) * (days.length - 1))));
  }
</script>

<div class="trend">
  <div class="key small">{#each series as s}<span><i style:background={s.color}></i>{s.name} <b class="n">{pct(s.data[show] ?? 0)}</b></span>{/each}<span class="dim n when">{shortDate(days[show] * 1440)}</span></div>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="plot" onpointermove={move} onpointerdown={move} onpointerleave={() => (at = null)}>
    <svg viewBox="0 0 {W} {height}" preserveAspectRatio="none" {height} role="img" aria-label={series.map((s) => `${s.name}: ${pct(s.data[0] ?? 0)} – ${pct(s.data.at(-1) ?? 0)}`).join(', ')}>
      {#each [0, 0.5, 1] as g}<line x1="0" x2={W} y1={y(g)} y2={y(g)} stroke="var(--line)" vector-effect="non-scaling-stroke" />{/each}
      {#each series as s}<polyline points={s.data.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} fill="none" stroke={s.color} stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke" />{/each}
      {#if at !== null}<line x1={x(at)} x2={x(at)} y1="0" y2={height} stroke="var(--soft)" vector-effect="non-scaling-stroke" />{/if}
    </svg>
    <span class="top dim">100%</span>
  </div>
</div>

<style>
  .key { display: flex; flex-wrap: wrap; gap: 3px 14px; margin-bottom: 6px; } .key span { display: flex; align-items: center; gap: 6px; } .key i { width: 14px; height: 3px; border-radius: 2px; } .when { margin-left: auto; }
  .plot { position: relative; touch-action: pan-y; } svg { display: block; width: 100%; }
  .top { position: absolute; left: 0; top: 2px; font-size: 0.72rem; pointer-events: none; }
</style>
