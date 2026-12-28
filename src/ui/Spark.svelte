<script lang="ts">
  /** A small trend without axes; the figures stand next to it. */
  let { data, color = 'var(--soft)', width = 58, height = 22 }: { data: number[]; color?: string; width?: number; height?: number } = $props();
  const max = $derived(Math.max(1e-9, ...data));
  const min = $derived(Math.min(0, ...data));
  const pts = $derived(data.map((v, i) => [2 + (i / Math.max(1, data.length - 1)) * (width - 6), height - 3 - ((v - min) / Math.max(1e-9, max - min)) * (height - 6)]));
</script>

{#if data.length > 1}
  <svg {width} {height} aria-hidden="true"><polyline points={pts.map((p) => p.map((x) => x.toFixed(1)).join()).join(' ')} fill="none" stroke={color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" /><circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.5" fill={color} /></svg>
{/if}

<style>svg { flex: none; display: block; }</style>
