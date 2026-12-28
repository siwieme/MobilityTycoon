<script lang="ts">
  import { money, num, shortDate } from '../core/i18n.svelte.ts';
  /** Daily result as bars around a zero line, or plain numbers such as passengers. */
  let { data, height = 74, count = false }: { data: { day: number; v: number }[]; height?: number; count?: boolean } = $props();
  const max = $derived(Math.max(1, ...data.map((d) => Math.abs(d.v))));
  const neg = $derived(data.some((d) => d.v < 0));
  const pos = $derived(data.some((d) => d.v > 0));
  const zero = $derived(neg && pos ? 0.62 : neg ? 0 : 1);
  const show = (v: number) => (count ? num(Math.round(v)) : money(v));
  let at = $state<number | null>(null);
  const w = $derived(Math.min(18, 320 / Math.max(1, data.length)));
</script>

<div class="wrap" role="img" aria-label={data.length ? show(data[data.length - 1].v) : ''} onpointerleave={() => (at = null)}>
  <svg viewBox="0 0 320 {height}" preserveAspectRatio="none" {height}>
    {#each data as d, i}
      {@const up = d.v >= 0}
      {@const h = Math.max(1, (Math.abs(d.v) / max) * height * (up ? zero : neg && pos ? 1 - zero : 1))}
      <rect x={320 - (data.length - i) * w} y="0" width={w} {height} fill="transparent" role="presentation" onpointerenter={() => (at = i)} />
      <rect x={320 - (data.length - i) * w + 1} y={up ? height * zero - h : height * zero} width={w - 2} height={h} rx="1.5" fill={count ? 'var(--soft)' : up ? 'var(--good)' : 'var(--bad)'} opacity={at === null || at === i ? 1 : 0.45} pointer-events="none" />
    {/each}
    <line x1="0" x2="320" y1={height * zero} y2={height * zero} stroke="var(--line)" />
  </svg>
  <p class="small soft n">{#if at !== null && data[at]}{shortDate(data[at].day * 1440)}: {show(data[at].v)}{:else}&nbsp;{/if}</p>
</div>

<style>
  svg { display: block; width: 100%; }
  p { min-height: 1.4em; text-align: right; }
</style>
